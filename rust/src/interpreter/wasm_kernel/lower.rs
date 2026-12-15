//! A chain over fractions as a program over machine integers.
//!
//! Every element of the column is `lane / den`, `den` the column's common
//! denominator (1 for integers). Each register of the two programs then holds
//! some `V / den^k`, `k` fixed by the program alone: an element has `k = 1`,
//! an integer constant `k = 0`, `MUL` adds the two, and `ADD`, `SUB`, `MIN`,
//! `MAX` and `DIV FLOOR` first bring both operands to the larger `k` by
//! multiplying by a power of `den`. `FLOOR`, `ROUND` and `DIV FLOOR` answer
//! an integer (`k = 0`). So the chain becomes a program of integer
//! instructions (`Line`) that computes exactly the numerators the Words would
//! compute, which the analysis (`range`) bounds and the emitter (`emit`)
//! writes. Plain `DIV`, whose answer has no fixed denominator, is not
//! lowered.

use super::Chain;
use crate::interpreter::arithmetic::ExactArithmeticSchema;
use crate::interpreter::fused_block::{FusedBlock, Op, Prepared, Src};
use crate::types::small_rational::{overflowing_mul, Pair};

/// The largest power of the denominator a register may carry.
const MAX_POWER: u32 = 4;

/// An operand of a [`Line`]: a register or an integer constant.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Arg {
    Reg(usize),
    Const(i64),
}

/// An integer instruction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Step {
    Add,
    Sub,
    Mul,
    /// The left operand unless the right is strictly before it.
    Min,
    /// The left operand unless the right is strictly after it.
    Max,
    /// `floor(a / b)`.
    FloorDiv,
    /// `a / s` rounded half away from zero, `s` positive.
    Round(i64),
}

/// `register[inputs + index] = step(a, b)`; a one-operand step reads `a`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Line {
    pub(super) step: Step,
    pub(super) a: Arg,
    pub(super) b: Arg,
}

/// The chain as integer programs. The map program's register 0 is the
/// element's lane; the fold program's are the accumulator and the mapped
/// value. Every accumulator is a numerator over `den`.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Program {
    pub(super) map: Vec<Line>,
    pub(super) map_out: Arg,
    pub(super) fold: Vec<Line>,
    pub(super) fold_out: Arg,
    /// The seed as a numerator over `den`.
    pub(super) seed: i64,
    /// The accumulator's denominator.
    pub(super) den: i64,
    pub(super) scan: bool,
}

/// Lowering one program: its lines, and each register's operand and power.
struct Lowering {
    den: i64,
    lines: Vec<Line>,
    regs: Vec<(Arg, u32)>,
    inputs: usize,
}

impl Lowering {
    fn new(den: i64, inputs: &[u32]) -> Self {
        Lowering {
            den,
            lines: Vec::new(),
            regs: (0..inputs.len())
                .map(|r| (Arg::Reg(r), inputs[r]))
                .collect(),
            inputs: inputs.len(),
        }
    }

    fn push(&mut self, step: Step, a: Arg, b: Arg) -> Arg {
        self.lines.push(Line { step, a, b });
        Arg::Reg(self.inputs + self.lines.len() - 1)
    }

    /// `arg` at power `from` brought to power `to`.
    fn raise(&mut self, (arg, from): (Arg, u32), to: u32) -> Option<Arg> {
        let factor = self.den.checked_pow(to.checked_sub(from)?)?;
        Some(match arg {
            _ if factor == 1 => arg,
            Arg::Const(c) => Arg::Const(c.checked_mul(factor)?),
            reg => self.push(Step::Mul, reg, Arg::Const(factor)),
        })
    }

    fn operand(&self, src: Src, prepared: &Prepared) -> Option<(Arg, u32)> {
        match src {
            Src::Reg(r) => self.regs.get(r).copied(),
            Src::Const(c) => self.constant(*prepared.consts.get(c)?),
        }
    }

    /// `p / q` at the least power of the denominator that holds it.
    fn constant(&self, (p, q): Pair) -> Option<(Arg, u32)> {
        (0..=MAX_POWER).find_map(|k| {
            let scale = self.den.checked_pow(k)?;
            if q == 0 || scale % q != 0 {
                return None;
            }
            Some((Arg::Const(p.checked_mul(scale / q)?), k))
        })
    }

    fn block(&mut self, block: &FusedBlock, prepared: &Prepared) -> Option<(Arg, u32)> {
        if !block.fixed_cost() {
            return None;
        }
        for instr in &block.instrs {
            let a = self.operand(instr.a, prepared)?;
            let b = match instr.op.arity() {
                1 => a,
                2 => self.operand(instr.b, prepared)?,
                _ => return None,
            };
            let both = |me: &mut Self, step| -> Option<(Arg, u32)> {
                let k = a.1.max(b.1);
                let (x, y) = (me.raise(a, k)?, me.raise(b, k)?);
                Some((me.push(step, x, y), k))
            };
            let answer = match instr.op {
                Op::Arith(ExactArithmeticSchema::Add) => both(self, Step::Add)?,
                Op::Arith(ExactArithmeticSchema::Sub) => both(self, Step::Sub)?,
                Op::Extremum { max: false } => both(self, Step::Min)?,
                Op::Extremum { max: true } => both(self, Step::Max)?,
                Op::FloorDiv => (both(self, Step::FloorDiv)?.0, 0),
                Op::Arith(ExactArithmeticSchema::Mul) => {
                    let k = a.1 + b.1;
                    self.den.checked_pow(k).filter(|_| k <= MAX_POWER)?;
                    (self.push(Step::Mul, a.0, b.0), k)
                }
                Op::Floor | Op::Round if a.1 == 0 || self.den == 1 => (a.0, 0),
                Op::Floor => {
                    let scale = Arg::Const(self.den.checked_pow(a.1)?);
                    (self.push(Step::FloorDiv, a.0, scale), 0)
                }
                Op::Round => {
                    // The function also forms `2 * scale`.
                    let scale = self.den.checked_pow(a.1)?;
                    scale.checked_mul(2)?;
                    (self.push(Step::Round(scale), a.0, a.0), 0)
                }
                _ => return None,
            };
            self.regs.push(answer);
        }
        self.operand(block.out, prepared)
    }
}

/// The chain over a column whose lanes are numerators over `column_den`,
/// from `seed`. The programs work over one denominator, the least multiple
/// of the column's, the constants' and the seed's: the map program first
/// brings the lane over it, the fold program keeps the accumulator at the
/// least power of it that its answer comes back at.
pub(super) fn program(chain: &Chain, column_den: i64, seed: Pair) -> Option<Program> {
    let Chain {
        map,
        mapped,
        fold,
        folded,
        scan,
    } = *chain;
    if map.inputs != 1 || fold.inputs != 2 || column_den < 1 {
        return None;
    }
    let dens = mapped.consts.iter().chain(&folded.consts).map(|c| c.1);
    let den = std::iter::once(seed.1)
        .chain(dens)
        .filter(|&d| d > 0)
        .try_fold(column_den, lcm)?;
    let mut lowering = Lowering::new(den, &[1]);
    let factor = den / column_den;
    if factor != 1 {
        let lane = lowering.push(Step::Mul, Arg::Reg(0), Arg::Const(factor));
        lowering.regs[0] = (lane, 1);
    }
    let (map_out, element) = lowering.block(map, mapped)?;
    let map_lines = lowering.lines;
    let (seed_arg, seed_power) = Lowering::new(den, &[]).constant(seed)?;
    (seed_power..=MAX_POWER).find_map(|power| {
        let mut lowering = Lowering::new(den, &[power, element]);
        let (fold_out, out) = lowering.block(fold, folded)?;
        let Arg::Const(seed) = Lowering::new(den, &[]).raise((seed_arg, seed_power), power)? else {
            return None;
        };
        if out != power {
            return None;
        }
        Some(Program {
            map: map_lines.clone(),
            map_out,
            fold: lowering.lines,
            fold_out,
            seed,
            den: den.checked_pow(power)?,
            scan,
        })
    })
}

/// The slot of a denominator in a table of those already met: a column of
/// decimals has a few denominators, met over and over, and the table spares
/// a division per lane.
fn slot(d: i64) -> usize {
    ((d as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 58) as usize
}

/// A column's common denominator, its elements as numerators over it and
/// the least and greatest of those, or `None` where an element is not a
/// number (a zero denominator), the column is empty, or the denominator or
/// a numerator leaves 64 bits. One pass: a denominator the common one does
/// not yet divide raises it, and the numerators made so far with it.
pub(crate) fn scaled(nums: &[i64], dens: &[i64]) -> Option<(i64, Vec<i64>, (i64, i64))> {
    let mut den = 1i64;
    // Each denominator met, and the factor that brings a lane over `den`.
    let mut factors = [(0i64, 0i64); 64];
    let mut overflow = false;
    let (mut lo, mut hi) = (i64::MAX, i64::MIN);
    let mut lanes = Vec::with_capacity(nums.len());
    for (&n, &d) in nums.iter().zip(dens) {
        if d < 1 {
            return None;
        }
        let s = slot(d);
        if factors[s].0 != d {
            if den % d != 0 {
                let raised = lcm(den, d)?;
                let up = raised / den;
                for lane in &mut lanes {
                    *lane = i64::checked_mul(*lane, up)?;
                }
                (lo, hi) = (lo.saturating_mul(up), hi.saturating_mul(up));
                den = raised;
                factors = [(0, 0); 64];
            }
            factors[s] = (d, den / d);
        }
        let (lane, over) = overflowing_mul(n, factors[s].1);
        overflow |= over;
        lo = lo.min(lane);
        hi = hi.max(lane);
        lanes.push(lane);
    }
    (!overflow && !lanes.is_empty()).then_some((den, lanes, (lo, hi)))
}

/// The least common multiple of two positive integers, if it fits.
fn lcm(a: i64, b: i64) -> Option<i64> {
    a.checked_mul(b / gcd(a, b))
}

fn gcd(mut a: i64, mut b: i64) -> i64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a.abs()
}

/// `n / d` in lowest terms, `d` positive.
pub(crate) fn reduced(n: i64, d: i64) -> Pair {
    if d == 1 {
        return (n, 1);
    }
    let g = gcd(n, d);
    (n / g, d / g)
}
