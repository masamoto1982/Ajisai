//! `NOT`, `AND` and `SELECT` over flat columns, on their lanes.
//!
//! Each law of LANG.VALUES.TRUTH is a table over the three lane codes of a
//! column of truth values (`FALSE`, `TRUE`, and `UNKNOWN` at an absent lane),
//! so a column is answered a byte at a time with no `Value` built; an
//! UNKNOWN lane in the answer is the NIL the scalar law would answer there,
//! reason and all. A flat Vector of truth values is packed first and answered
//! the same way. `SELECT` between two numbers, or two number columns, writes
//! the chosen lanes straight into a number column. Anything the tables cannot
//! say — a lane that is not a truth value, a nested lane, extents that
//! disagree — is left to the lifted law in `logic`, which words the ERROR.

use std::borrow::Cow;
use std::sync::Arc;

use crate::interpreter::lane_lift::{common_extent, vector_extent};
use crate::interpreter::logic::compute_selection;
use crate::types::{Absent, DenseTensor, Value, ValueData, FALSE, TRUE, UNKNOWN};

/// A flat column of `value`: a one-dimensional Tensor.
fn flat_column(value: &Value) -> Option<&DenseTensor> {
    match &value.data {
        ValueData::Tensor { data, shape } if shape.len() == 1 => Some(data),
        _ => None,
    }
}

/// `lanes` as a column of truth values, when each is a Boolean or a NIL.
pub(crate) fn pack(lanes: &[Value]) -> Option<DenseTensor> {
    let mut absent = Vec::new();
    let codes = lanes
        .iter()
        .enumerate()
        .map(|(i, lane)| match &lane.data {
            ValueData::Boolean(truth) => Some(u8::from(*truth)),
            ValueData::Nil(_) => {
                absent.push((i, lane.clone()));
                Some(UNKNOWN)
            }
            _ => None,
        })
        .collect::<Option<Vec<u8>>>()?;
    Some(DenseTensor::from_truth_codes(codes, [lanes.len()]).with_absent(Absent::new(absent)))
}

/// An operand's truth lanes: a column's, or one truth value for every lane.
enum Truths<'a> {
    Column(Cow<'a, DenseTensor>),
    Lane(u8, Option<&'a Value>),
}

impl<'a> Truths<'a> {
    fn of(value: &'a Value) -> Option<Self> {
        Some(match &value.data {
            ValueData::Tensor { .. } => {
                let column = flat_column(value).filter(|c| c.truths().is_some())?;
                Truths::Column(Cow::Borrowed(column))
            }
            ValueData::Vector(lanes) => Truths::Column(Cow::Owned(pack(lanes)?)),
            ValueData::Boolean(truth) => Truths::Lane(u8::from(*truth), None),
            ValueData::Nil(_) => Truths::Lane(UNKNOWN, Some(value)),
            _ => return None,
        })
    }

    fn extent(&self) -> Option<usize> {
        match self {
            Truths::Column(column) => vector_extent(column.len()),
            Truths::Lane(..) => None,
        }
    }

    fn at(column: &DenseTensor, index: usize) -> usize {
        if column.len() == 1 {
            0
        } else {
            index
        }
    }

    fn code(&self, index: usize) -> u8 {
        match self {
            Truths::Column(column) => column
                .truths()
                .map_or(UNKNOWN, |codes| codes[Self::at(column, index)]),
            Truths::Lane(code, _) => *code,
        }
    }

    /// The NIL an UNKNOWN lane is.
    fn nil(&self, index: usize) -> Value {
        match self {
            Truths::Column(column) => column.absent().get(Self::at(column, index)).cloned(),
            Truths::Lane(_, nil) => nil.cloned(),
        }
        .expect("an UNKNOWN lane has its NIL")
    }
}

/// `NOT` of a column of truth values, or of a flat Vector of them, in place:
/// TRUE and FALSE swap and an UNKNOWN lane stays, NIL and all. `false`, the
/// operand untouched, for anything else.
pub(crate) fn negate(value: &mut Value) -> bool {
    if let ValueData::Vector(lanes) = &value.data {
        let Some(column) = pack(lanes) else {
            return false;
        };
        let len = column.len();
        *value = Value::from_dense_tensor(column, vec![len]);
    }
    let ValueData::Tensor { data, shape } = &mut value.data else {
        return false;
    };
    if shape.len() != 1 || data.truths().is_none() {
        return false;
    }
    for code in Arc::make_mut(data).truths_mut().into_iter().flatten() {
        *code = negate_code(*code);
    }
    true
}

#[inline]
fn negate_code(code: u8) -> u8 {
    if code < UNKNOWN {
        code ^ 1
    } else {
        code
    }
}

/// Strong Kleene conjunction over the codes, `CONJUNCTION[3a + b]`.
const CONJUNCTION: [u8; 9] = [
    FALSE, FALSE, FALSE, // FALSE ∧ _
    FALSE, TRUE, UNKNOWN, // TRUE ∧ b = b
    FALSE, UNKNOWN, UNKNOWN, // UNKNOWN ∧ _
];

/// `AND` lane by lane when at least one operand is a column or a flat Vector
/// of truth values and the other is that or one truth value. An UNKNOWN
/// answer is the right operand's NIL when it is UNKNOWN, else the left's, as
/// the scalar law answers (`logic::compute_conjunction`).
pub(crate) fn conjoin(a: &Value, b: &Value) -> Option<Value> {
    let lanes = |v: &Value| matches!(v.data, ValueData::Vector(_) | ValueData::Tensor { .. });
    if !lanes(a) && !lanes(b) {
        return None;
    }
    let (x, y) = (Truths::of(a)?, Truths::of(b)?);
    let width = common_extent([x.extent(), y.extent()]).ok()?.unwrap_or(1);
    let mut absent = Vec::new();
    let codes = (0..width)
        .map(|i| {
            let (p, q) = (x.code(i), y.code(i));
            let code = CONJUNCTION[usize::from(3 * p + q)];
            if code == UNKNOWN {
                absent.push((i, if q == UNKNOWN { y.nil(i) } else { x.nil(i) }));
            }
            code
        })
        .collect();
    Some(Value::from_truth_codes(codes, Absent::new(absent)))
}

/// A candidate of `SELECT`: one value for every lane, or a flat Vector's or
/// a flat column's lanes.
enum Candidate<'a> {
    Leaf(&'a Value),
    Lanes(&'a [Value]),
    Column(&'a DenseTensor),
}

impl<'a> Candidate<'a> {
    fn of(value: &'a Value) -> Option<Self> {
        Some(match &value.data {
            ValueData::Tensor { .. } => Candidate::Column(flat_column(value)?),
            ValueData::Vector(lanes) if lanes.iter().all(|lane| !is_container(lane)) => {
                Candidate::Lanes(lanes)
            }
            _ if !is_container(value) => Candidate::Leaf(value),
            _ => return None,
        })
    }

    fn extent(&self) -> Option<usize> {
        match self {
            Candidate::Lanes(lanes) => vector_extent(lanes.len()),
            Candidate::Column(column) => vector_extent(column.len()),
            Candidate::Leaf(_) => None,
        }
    }

    fn lane(&self, index: usize) -> Cow<'a, Value> {
        match self {
            Candidate::Leaf(value) => Cow::Borrowed(value),
            Candidate::Lanes(lanes) => {
                Cow::Borrowed(&lanes[if lanes.len() == 1 { 0 } else { index }])
            }
            Candidate::Column(column) => Cow::Owned(column.lane_value(Truths::at(column, index))),
        }
    }

    /// The candidate's number at `index` as a pair, or the NIL it is there;
    /// `None` for a candidate that is not numbers.
    fn number(&self, index: usize) -> Option<Result<(i64, i64), Value>> {
        match self {
            Candidate::Leaf(value) => Some(Ok(value.as_scalar()?.extract_i64_pair()?)),
            Candidate::Column(column) => {
                let numbers = column.columns()?;
                let at = Truths::at(column, index);
                Some(match column.absent().get(at) {
                    Some(nil) => Err(nil.clone()),
                    None => Ok((numbers.numerators[at], numbers.denominators[at])),
                })
            }
            Candidate::Lanes(_) => None,
        }
    }
}

/// `SELECT` lane by lane when the truth operand is a column or a flat Vector
/// of truth values with at least two lanes, and each candidate is one value
/// or lanes of the same extent.
pub(crate) fn select(when_true: &Value, when_false: &Value, mask: &Value) -> Option<Value> {
    if !matches!(mask.data, ValueData::Tensor { .. } | ValueData::Vector(_)) {
        return None;
    }
    let mask = Truths::of(mask)?;
    let Truths::Column(column) = &mask else {
        return None;
    };
    let (t, f) = (Candidate::of(when_true)?, Candidate::of(when_false)?);
    let width = column.len();
    if width < 2 || common_extent([Some(width), t.extent(), f.extent()]).ok()? != Some(width) {
        return None;
    }
    if let Some(numbers) = select_numbers(&t, &f, &mask, width) {
        return Some(numbers);
    }
    let lanes = (0..width)
        .map(|i| match mask.code(i) {
            TRUE => t.lane(i).into_owned(),
            FALSE => f.lane(i).into_owned(),
            _ => compute_selection(&t.lane(i), &f.lane(i), &mask.nil(i))
                .expect("an UNKNOWN lane is a truth value"),
        })
        .collect();
    Some(Value::from_vector_promoted(lanes))
}

/// [`select`] between two candidates that are numbers — a scalar or a
/// number column each — written straight into a number column: the chosen
/// lane's pair, or its NIL, and the mask's NIL where it is UNKNOWN.
fn select_numbers(t: &Candidate, f: &Candidate, mask: &Truths, width: usize) -> Option<Value> {
    if t.number(0).is_none() || f.number(0).is_none() {
        return None;
    }
    let (mut nums, mut dens, mut absent) = (
        Vec::with_capacity(width),
        Vec::with_capacity(width),
        Vec::new(),
    );
    for i in 0..width {
        let chosen = match mask.code(i) {
            TRUE => t.number(i)?,
            FALSE => f.number(i)?,
            _ => Err(mask.nil(i)),
        };
        let (n, d) = chosen.unwrap_or_else(|nil| {
            absent.push((i, nil));
            (0, 1)
        });
        nums.push(n);
        dens.push(d);
    }
    let pure = dens.iter().all(|&d| d == 1);
    let data =
        DenseTensor::from_columns(nums, dens, [width], pure).with_absent(Absent::new(absent));
    Some(Value::from_dense_tensor(data, vec![width]))
}

fn is_container(value: &Value) -> bool {
    matches!(
        value.data,
        ValueData::Vector(_) | ValueData::Tensor { .. } | ValueData::Record(_)
    )
}

#[cfg(kani)]
#[path = "truth_ops_proofs.rs"]
mod proofs;
