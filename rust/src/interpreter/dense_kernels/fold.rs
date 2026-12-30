//! The folds a column walk runs as one loop (`fused_block_columns`): one
//! arithmetic Word on the accumulator over a whole chunk of lanes.

use super::Lanes;
use crate::interpreter::arithmetic::ExactArithmeticSchema;
use crate::types::small_rational::{self, Pair};

/// [`fold_integers`] for the one arithmetic Word the block applies.
#[inline(always)]
pub(crate) fn fold_op(
    schema: ExactArithmeticSchema,
    flipped: bool,
    acc: i64,
    x: Lanes,
    n: usize,
    each: impl FnMut(i64),
) -> Option<i64> {
    match (schema, flipped) {
        (ExactArithmeticSchema::Add, _) => fold_integers(acc, x, n, each, i64::overflowing_add),
        (ExactArithmeticSchema::Mul, _) => {
            fold_integers(acc, x, n, each, small_rational::overflowing_mul)
        }
        (_, false) => fold_integers(acc, x, n, each, i64::overflowing_sub),
        (_, true) => fold_integers(acc, x, n, each, |a, x| x.overflowing_sub(a)),
    }
}

/// `[ ADD ]` — or `[ SUB ]` taking each lane from the accumulator — over
/// `n` lanes of fractions, summed as numerators over one common denominator
/// and reduced once at the end. The walk lane by lane reduces every partial
/// sum; nothing in between is observable, and the reduced end is the one value
/// both reach. That walk declines a partial sum whose reduced pair leaves a
/// machine word; a reduced partial sum's halves are at most the common
/// numerator and the common denominator, so while both stay in a machine
/// word that walk never declines, and this answers what it answers. Past
/// that, or on a lane over zero, this declines (`None`) and the walk lane
/// by lane runs, so the charges and the answer are its own.
pub(crate) fn fold_fractions(
    schema: ExactArithmeticSchema,
    flipped: bool,
    acc: Pair,
    x: Lanes,
    n: usize,
) -> Option<Pair> {
    let subtract = match (schema, flipped) {
        (ExactArithmeticSchema::Add, _) => false,
        (ExactArithmeticSchema::Sub, false) => true,
        _ => return None,
    };
    if acc.1 == 0 {
        return None;
    }
    // The last two denominators met are remembered: a column of halves and
    // wholes alternates between two.
    let mut common = acc.1;
    // The seed's denominator divides the common one already.
    let mut seen = [acc.1, acc.1];
    for i in 0..n {
        let d = x.at(i).1;
        if d == seen[0] || d == seen[1] {
            continue;
        }
        if d == 0 {
            return None;
        }
        if common % d != 0 {
            common = (common / small_rational::gcd64(common, d)).checked_mul(d)?;
        }
        seen = [d, seen[0]];
    }
    let bound = i128::from(i64::MAX);
    let mut sum = i128::from(acc.0) * i128::from(common / acc.1);
    let mut scales = [(acc.1, common / acc.1); 2];
    for i in 0..n {
        let (num, d) = x.at(i);
        let scale = if d == scales[0].0 {
            scales[0].1
        } else if d == scales[1].0 {
            scales[1].1
        } else {
            scales = [(d, common / d), scales[0]];
            scales[0].1
        };
        let term = i128::from(num) * i128::from(scale);
        sum = if subtract { sum - term } else { sum + term };
        if sum.abs() > bound {
            return None;
        }
    }
    let sum = i64::try_from(sum).ok()?;
    if sum == 0 {
        return Some((0, 1));
    }
    let g = small_rational::gcd64(sum, common);
    Some((sum / g, common / g))
}

/// `acc = op(acc, x)` over `n` integer lanes, in a loop with nothing else in
/// it; `None` on an overflow.
#[inline(always)]
fn fold_integers(
    mut acc: i64,
    x: Lanes,
    n: usize,
    mut each: impl FnMut(i64),
    op: impl Fn(i64, i64) -> (i64, bool),
) -> Option<i64> {
    let lanes = match x {
        Lanes::Columns { nums, .. } => &nums[..n],
        Lanes::Splat(x, _) => {
            for _ in 0..n {
                let (v, bad) = op(acc, x);
                if bad {
                    return None;
                }
                acc = v;
                each(v);
            }
            return Some(acc);
        }
    };
    for &x in lanes {
        let (v, bad) = op(acc, x);
        if bad {
            return None;
        }
        acc = v;
        each(v);
    }
    Some(acc)
}
