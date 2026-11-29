//! The interval analysis that licenses the unchecked function: every
//! register of both lowered programs (`lower`), and the accumulator over the
//! whole walk, kept as a closed interval of exact integers and held to 64
//! bits.

use super::lower::{Arg, Line, Program, Step};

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

/// `a / s` rounded half away from zero, `s` positive.
pub(super) fn round_div(a: i128, s: i128) -> i128 {
    let magnitude = (2 * a.abs() + s) / (2 * s);
    if a < 0 {
        -magnitude
    } else {
        magnitude
    }
}

/// The interval of `step` over `a` and `b`.
fn apply(step: Step, (al, ah): Interval, (bl, bh): Interval) -> Option<Interval> {
    let out = match step {
        // By a divisor that cannot be zero: monotone in each operand for a
        // divisor of one sign, so the corners bound it.
        Step::FloorDiv if bl > 0 || bh < 0 => {
            let q = [
                floor_div(al, bl),
                floor_div(al, bh),
                floor_div(ah, bl),
                floor_div(ah, bh),
            ];
            (*q.iter().min()?, *q.iter().max()?)
        }
        Step::FloorDiv => return None,
        // Monotone; the function also forms `2|a| + s`.
        Step::Round(s) => {
            let s = i128::from(s);
            fits((0, 2 * al.abs().max(ah.abs()) + s))?;
            (round_div(al, s), round_div(ah, s))
        }
        Step::Add => (al + bl, ah + bh),
        Step::Sub => (al - bh, ah - bl),
        Step::Mul => {
            let p = [al * bl, al * bh, ah * bl, ah * bh];
            (*p.iter().min()?, *p.iter().max()?)
        }
        Step::Min => (al.min(bl), ah.min(bh)),
        Step::Max => (al.max(bl), ah.max(bh)),
    };
    fits(out)
}

/// Each register's interval, the inputs given; `None` where one leaves 64
/// bits.
fn registers(lines: &[Line], inputs: Vec<Interval>) -> Option<Vec<Interval>> {
    let mut regs = inputs;
    for line in lines {
        let a = interval(line.a, &regs)?;
        let b = interval(line.b, &regs)?;
        regs.push(apply(line.step, a, b)?);
    }
    Some(regs)
}

fn interval(arg: Arg, regs: &[Interval]) -> Option<Interval> {
    match arg {
        Arg::Reg(r) => regs.get(r).copied(),
        Arg::Const(v) => Some((i128::from(v), i128::from(v))),
    }
}

/// `Some` when no mapped value and no accumulator can leave 64 bits over a
/// column of `n` lanes between `lo` and `hi`.
pub(super) fn proves_no_overflow(program: &Program, (lo, hi): (i64, i64), n: usize) -> Option<()> {
    let map_regs = registers(&program.map, vec![(lo.into(), hi.into())])?;
    let element = interval(program.map_out, &map_regs)?;
    let seed = (i128::from(program.seed), i128::from(program.seed));
    let acc = accumulator_hull(program, element, seed, n)?;
    let fold_regs = registers(&program.fold, vec![acc, element])?;
    fits(hull(interval(program.fold_out, &fold_regs)?, acc)).map(|_| ())
}

/// An interval holding every accumulator the walk makes. Only a program
/// whose one line reading the accumulator is its answer, `acc step x` with
/// `x` free of the accumulator, is bounded: by `ADD`, by `SUB` from the
/// accumulator, by `MIN` or `MAX`.
fn accumulator_hull(
    program: &Program,
    element: Interval,
    seed: Interval,
    n: usize,
) -> Option<Interval> {
    let fold = &program.fold;
    let mut depends = vec![true, false];
    for line in fold {
        let reads = |a: Arg| matches!(a, Arg::Reg(r) if depends[r]);
        let d = reads(line.a) || reads(line.b);
        depends.push(d);
    }
    let readers: Vec<usize> = (0..fold.len()).filter(|&k| depends[2 + k]).collect();
    let [only] = readers[..] else {
        return None;
    };
    if program.fold_out != Arg::Reg(2 + only) {
        return None;
    }
    let line = &fold[only];
    let (acc_left, other) = match (line.a, line.b) {
        (Arg::Reg(0), other) => (true, other),
        (other, Arg::Reg(0)) => (false, other),
        _ => return None,
    };
    if matches!(other, Arg::Reg(r) if depends[r]) {
        return None;
    }
    // The registers free of the accumulator, with any interval in its place.
    let free = registers(&fold[..only], vec![seed, element])?;
    let (xl, xh) = interval(other, &free)?;
    let n = i128::try_from(n).ok()?;
    let (sl, sh) = seed;
    let bound = match line.step {
        Step::Add => (sl + n * xl.min(0), sh + n * xh.max(0)),
        Step::Sub if acc_left => (sl - n * xh.max(0), sh - n * xl.min(0)),
        Step::Min | Step::Max => hull(seed, (xl, xh)),
        _ => return None,
    };
    fits(bound)
}
