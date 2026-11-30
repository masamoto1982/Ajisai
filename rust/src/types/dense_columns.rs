//! Promoting a rectangular Vector of numbers, or of truth values, to a
//! column straight into its storage; a NIL among them is an absent lane.
//!
//! `Value::from_vector_promoted` used to read every lane into a
//! `Vec<Fraction>` and then split that
//! list into numerator and denominator columns again
//! (`DenseTensor::from_fractions_with_absences`). A `MAP` whose block
//! answers a Vector promotes its whole result that way, so each lane of
//! every row went through a `Fraction` it never needed. Here the lanes are
//! written into the columns directly, and a child Tensor's columns are
//! copied as they stand.
//!
//! The result is the tensor the two-step route builds, lane for lane: a
//! scalar's pair as it is held, a point over zero as its reduced pair like
//! any other, the shape from the same rectangular walk, and purity
//! recomputed over every lane. Whatever that route would not have stored
//! densely — a lane wider than a machine word, numbers beside truth values,
//! a String, an irrational, a Record, a ragged or empty Vector — answers
//! `None` here, and the caller keeps the nested form. `dense_columns_tests`
//! holds this equal to an independently written route.

use std::sync::Arc;

use super::tensor_storage::{Absent, Column, DenseTensor};
use super::{Value, ValueData};
use crate::types::fraction::{Fraction, FractionRepr};

/// A shape on the way up the walk; four dimensions fit without allocating.
type Shape = smallvec::SmallVec<[usize; 4]>;

/// Plain `Vec`s while the walk appends: a child Tensor's columns are copied
/// in by `extend_from_slice`, which a `Vec` does as one copy and a `SmallVec`
/// as an insertion; the finished columns move into the tensor uncopied.
struct Columns {
    nums: Vec<i64>,
    dens: Vec<i64>,
    /// The NIL lanes met, by lane.
    absent: Vec<(usize, Value)>,
    /// Whether the lanes are truth values, `nums` holding each one's byte;
    /// `None` until a lane other than a NIL says.
    truths: Option<bool>,
}

impl Columns {
    /// Take lanes of the kind `truths` names, or `None` for the other kind.
    fn kind(&mut self, truths: bool) -> Option<()> {
        (*self.truths.get_or_insert(truths) == truths).then_some(())
    }
}

/// The plain scalars a per-element walk answers, written into the two columns
/// as they arrive, so that a walk whose every answer is one never holds them as
/// `Value`s at all (`MAP`'s unfused loop).
///
/// A scalar is taken only when it is held as a machine-word pair and carries
/// no absence; anything else is declined, and the
/// caller turns what has been taken back into the `Value`s it came from
/// (`into_values`) and carries on with a list. `finish` is the Tensor
/// `Value::from_vector_promoted` builds from that list.
pub(crate) struct ScalarColumns {
    nums: Column,
    dens: Column,
}

impl ScalarColumns {
    pub(crate) fn with_capacity(lanes: usize) -> Self {
        Self {
            nums: Column::with_capacity(lanes),
            dens: Column::with_capacity(lanes),
        }
    }

    /// Take `value` as the next lane, or answer `false` having taken nothing.
    #[inline]
    pub(crate) fn push(&mut self, value: &Value) -> bool {
        match &value.data {
            ValueData::Scalar(Fraction {
                repr: FractionRepr::Small(n, d),
            }) => {
                self.nums.push(*n);
                self.dens.push(*d);
                true
            }
            _ => false,
        }
    }

    /// The values taken so far, as the walk held them.
    pub(crate) fn into_values(self, capacity: usize) -> Vec<Value> {
        let mut values = Vec::with_capacity(capacity.max(self.nums.len()));
        values.extend(
            self.nums.iter().zip(&self.dens).map(|(&n, &d)| {
                Value::from_fraction(Fraction::from_repr(FractionRepr::Small(n, d)))
            }),
        );
        values
    }

    /// The one-dimensional Tensor of the lanes taken, which is what promoting
    /// them as a list builds.
    pub(crate) fn finish(self) -> Value {
        let shape = vec![self.nums.len()];
        let is_pure_integer = self.dens.iter().all(|&d| d == 1);
        let tensor =
            DenseTensor::from_columns(self.nums, self.dens, shape.clone(), is_pure_integer);
        Value::new(
            ValueData::Tensor {
                data: Arc::new(tensor),
                shape: Arc::new(shape),
            },
            None,
        )
    }
}

/// `values` promoted to a dense Tensor, or `None` for the two-step route.
pub(super) fn try_promote_columns(values: &[Value]) -> Option<Value> {
    // NILs alone are kept as they are: a column would store nothing but them.
    if values.iter().all(Value::is_nil) {
        return None;
    }
    promote_columns(values)
}

/// [`try_promote_columns`], NILs alone included.
pub(super) fn promote_columns(values: &[Value]) -> Option<Value> {
    let mut columns = Columns {
        nums: Vec::with_capacity(values.len()),
        dens: Vec::with_capacity(values.len()),
        absent: Vec::new(),
        truths: None,
    };
    let shape = append_values(values, &mut columns)?.into_vec();
    if shape.iter().product::<usize>() != columns.nums.len() {
        return None;
    }
    let tensor = if columns.truths == Some(true) {
        let codes = columns.nums.iter().map(|&code| code as u8).collect();
        DenseTensor::from_truth_codes(codes, shape.as_slice())
    } else {
        let is_pure_integer = columns.dens.iter().all(|&d| d == 1);
        DenseTensor::from_columns(
            Column::from_vec(columns.nums),
            Column::from_vec(columns.dens),
            shape.as_slice(),
            is_pure_integer,
        )
    }
    .with_absent(Absent::new(columns.absent));
    Some(Value::new(
        ValueData::Tensor {
            data: Arc::new(tensor),
            shape: Arc::new(shape),
        },
        None,
    ))
}

fn append_values(values: &[Value], columns: &mut Columns) -> Option<Shape> {
    if values.is_empty() {
        return None;
    }
    let mut inner_shape: Option<Shape> = None;
    for value in values {
        let child_shape = append_value(value, columns)?;
        match &inner_shape {
            None => inner_shape = Some(child_shape),
            Some(expected) if *expected == child_shape => {}
            Some(_) => return None,
        }
    }
    let mut shape = Shape::new();
    shape.push(values.len());
    shape.extend(inner_shape?);
    Some(shape)
}

fn append_value(value: &Value, columns: &mut Columns) -> Option<Shape> {
    match &value.data {
        ValueData::Boolean(truth) => {
            columns.kind(true)?;
            columns.nums.push(i64::from(*truth));
            columns.dens.push(1);
            Some(Shape::new())
        }
        ValueData::Scalar(fraction) => {
            columns.kind(false)?;
            let (n, d) = fraction.extract_i64_pair()?;
            columns.nums.push(n);
            columns.dens.push(d);
            Some(Shape::new())
        }
        ValueData::Tensor {
            data: tensor,
            shape,
        } => {
            let offset = columns.nums.len();
            match &tensor.truths {
                Some(codes) => {
                    columns.kind(true)?;
                    columns
                        .nums
                        .extend(codes.iter().map(|&code| i64::from(code)));
                    columns.dens.resize(columns.nums.len(), 1);
                }
                // Lanes that are all NIL say nothing of the kind.
                None if tensor.absent.lanes().len() == tensor.len() => {
                    columns.nums.resize(offset + tensor.len(), 0);
                    columns.dens.resize(offset + tensor.len(), 1);
                }
                None => {
                    columns.kind(false)?;
                    columns.nums.extend_from_slice(&tensor.numerators);
                    columns.dens.extend_from_slice(&tensor.denominators);
                }
            }
            let absent = tensor.absent.lanes().iter();
            columns
                .absent
                .extend(absent.map(|(i, nil)| (offset + i, nil.clone())));
            Some(Shape::from_slice(shape))
        }
        ValueData::Vector(children) => append_values(children, columns),
        // A NIL is an absent lane of either kind (`Absent`).
        ValueData::Nil(_) => {
            columns.absent.push((columns.nums.len(), value.clone()));
            columns.nums.push(0);
            columns.dens.push(1);
            Some(Shape::new())
        }
        ValueData::ExactScalar(_)
        | ValueData::Record(_)
        | ValueData::Text(_)
        | ValueData::Symbol(_) => None,
    }
}
