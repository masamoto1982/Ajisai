//! The interval analysis that licenses the unchecked function: every
//! register of both programs, and the accumulator over the whole walk, kept
//! as a closed interval of exact integers and held to 64 bits.

use super::Chain;
use crate::interpreter::arithmetic::ExactArithmeticSchema;
use crate::interpreter::fused_block::{FusedBlock, Instr, Op, Prepared, Src};

type Interval = (i128, i128);

fn fits((lo, hi): Interval) -> Option<Interval> {
    (lo >= i128::from(i64::MIN) && hi <= i128::from(i64::MAX)).then_some((lo, hi))
}

fn hull((a, b): Interval, (c, d): Interval) -> Interval {
    (a.min(c), b.max(d))
}

/// `floor(a / b)` of exact integers, `b` not zero.
fn floor_div(a: i128, b: i128) -> i128 {
    let q = a / b;
    if a % b != 0 && (a < 0) != (b < 0) {
        q - 1
    } else {
        q
    }
}

/// The interval of `op` over `a` and `b`, if the emitter knows `op`.
fn apply(op: Op, (al, ah): Interval, (bl, bh): Interval) -> Option<Interval> {
    let out = match op {
        // On integers FLOOR and ROUND answer their operand.
        Op::Floor | Op::Round => (al, ah),
        // `DIV FLOOR` by a divisor that cannot be zero: monotone in each
        // operand for a divisor of one sign, so the corners bound it.
        Op::FloorDiv if bl > 0 || bh < 0 => {
            let q = [
                floor_div(al, bl),
                floor_div(al, bh),
                floor_div(ah, bl),
                floor_div(ah, bh),
            ];
            (*q.iter().min()?, *q.iter().max()?)
        }
        Op::Arith(ExactArithmeticSchema::Add) => (al + bl, ah + bh),
        Op::Arith(ExactArithmeticSchema::Sub) => (al - bh, ah - bl),
        Op::Arith(ExactArithmeticSchema::Mul) => {
            let p = [al * bl, al * bh, ah * bl, ah * bh];
            (*p.iter().min()?, *p.iter().max()?)
        }
        Op::Extremum { max: false } => (al.min(bl), ah.min(bh)),
        Op::Extremum { max: true } => (al.max(bl), ah.max(bh)),
        _ => return None,
    };
    fits(out)
}

/// An integer constant of a preparation.
pub(super) fn constant(prepared: &Prepared, index: usize) -> Option<i64> {
    match prepared.consts.get(index)? {
        &(n, 1) => Some(n),
        _ => None,
    }
}

/// Each register's interval, the inputs given; `None` where an instruction
/// is unknown or leaves 64 bits.
fn registers(
    instrs: &[Instr],
    prepared: &Prepared,
    inputs: Vec<Interval>,
) -> Option<Vec<Interval>> {
    let mut regs = inputs;
    for instr in instrs {
        let a = interval(instr.a, &regs, prepared)?;
        let b = match instr.op.arity() {
            1 => a,
            2 => interval(instr.b, &regs, prepared)?,
            _ => return None,
        };
        regs.push(apply(instr.op, a, b)?);
    }
    Some(regs)
}

fn interval(src: Src, regs: &[Interval], prepared: &Prepared) -> Option<Interval> {
    match src {
        Src::Reg(r) => regs.get(r).copied(),
        Src::Const(c) => constant(prepared, c).map(|v| (i128::from(v), i128::from(v))),
    }
}

/// `Some` when no mapped value and no accumulator can leave 64 bits over a
/// column of `n` elements between `lo` and `hi` and this seed.
pub(super) fn proves_no_overflow(
    chain: &Chain,
    (lo, hi): (i64, i64),
    seed: i64,
    n: usize,
) -> Option<()> {
    let Chain {
        map,
        mapped,
        fold,
        folded,
        ..
    } = *chain;
    if map.inputs != 1 || fold.inputs != 2 {
        return None;
    }
    let map_regs = registers(&map.instrs, mapped, vec![(lo.into(), hi.into())])?;
    let element = interval(map.out, &map_regs, mapped)?;
    let seed_i = (i128::from(seed), i128::from(seed));
    let acc = accumulator_hull(fold, folded, element, seed_i, n)?;
    let fold_regs = registers(&fold.instrs, folded, vec![acc, element])?;
    fits(hull(interval(fold.out, &fold_regs, folded)?, acc)).map(|_| ())
}

/// An interval holding every accumulator the walk makes. Only a block whose
/// one instruction reading the accumulator is its answer, `acc op x` with
/// `x` free of the accumulator, is bounded: by `ADD`, by `SUB` from the
/// accumulator, by `MIN` or `MAX`.
fn accumulator_hull(
    fold: &FusedBlock,
    folded: &Prepared,
    element: Interval,
    seed: Interval,
    n: usize,
) -> Option<Interval> {
    let mut depends = vec![true, false];
    for instr in &fold.instrs {
        let reads = |s: Src| matches!(s, Src::Reg(r) if depends[r]);
        let d = reads(instr.a) || reads(instr.b) || reads(instr.c);
        depends.push(d);
    }
    let readers: Vec<usize> = (0..fold.instrs.len())
        .filter(|&k| depends[fold.inputs + k])
        .collect();
    let [only] = readers[..] else {
        return None;
    };
    if fold.out != Src::Reg(fold.inputs + only) {
        return None;
    }
    let instr = &fold.instrs[only];
    let (acc_left, other) = match (instr.a, instr.b) {
        (Src::Reg(0), other) => (true, other),
        (other, Src::Reg(0)) => (false, other),
        _ => return None,
    };
    if matches!(other, Src::Reg(r) if depends[r]) {
        return None;
    }
    // The registers free of the accumulator, with any interval in its place.
    let free = registers(&fold.instrs[..only], folded, vec![seed, element])?;
    let (xl, xh) = interval(other, &free, folded)?;
    let n = i128::try_from(n).ok()?;
    let (sl, sh) = seed;
    let bound = match instr.op {
        Op::Arith(ExactArithmeticSchema::Add) => (sl + n * xl.min(0), sh + n * xh.max(0)),
        Op::Arith(ExactArithmeticSchema::Sub) if acc_left => {
            (sl - n * xh.max(0), sh - n * xl.min(0))
        }
        Op::Extremum { .. } => hull(seed, (xl, xh)),
        _ => return None,
    };
    fits(bound)
}
