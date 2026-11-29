//! `Value::from_vector_promoted` (which tries `dense_columns` first) against
//! an independently written two-step route: every leaf read into a list of
//! lane values, then packed by `DenseTensor::from_fractions` with the NIL
//! lanes set aside, with the nested Vector as the answer when either step
//! declines, or when every element is a NIL. The two must agree on every value down to its columns, purity
//! flag, absent lanes, shape and nesting.

use std::sync::Arc;

use proptest::prelude::*;

use super::fraction::Fraction;
use super::tensor_storage::Absent;
use super::{DenseTensor, Value, ValueData};
use crate::error::NilReason;

/// The leaves of a rectangular Vector of numbers and NILs, and its shape.
fn leaves(values: &[Value], out: &mut Vec<Value>) -> Option<Vec<usize>> {
    let mut inner: Option<Vec<usize>> = None;
    for value in values {
        let shape = match &value.data {
            ValueData::Scalar(_) | ValueData::Boolean(_) | ValueData::Nil(_) => {
                out.push(value.clone());
                Vec::new()
            }
            ValueData::Vector(_) | ValueData::Tensor { .. } => {
                leaves(&value.as_vector_view()?, out)?
            }
            _ => return None,
        };
        if *inner.get_or_insert_with(|| shape.clone()) != shape {
            return None;
        }
    }
    let mut shape = vec![values.len()];
    shape.extend(inner?);
    Some(shape)
}

fn reference_promoted(values: Vec<Value>) -> Value {
    // A Vector of NILs alone stays as it is.
    if values.iter().all(Value::is_nil) {
        return Value::from_vector(values);
    }
    let mut lanes = Vec::new();
    if let Some(shape) = leaves(&values, &mut lanes) {
        let absent: Vec<(usize, Value)> = lanes
            .iter()
            .enumerate()
            .filter(|(_, lane)| lane.is_nil())
            .map(|(i, lane)| (i, lane.clone()))
            .collect();
        let truths = lanes
            .iter()
            .any(|lane| matches!(lane.data, ValueData::Boolean(_)));
        let numbers = lanes.iter().any(|lane| lane.as_scalar().is_some());
        if truths && numbers {
            return Value::from_vector(values);
        }
        if truths {
            let codes = lanes
                .iter()
                .map(|lane| u8::from(matches!(lane.data, ValueData::Boolean(true))))
                .collect();
            let tensor = DenseTensor::from_truth_codes(codes, shape.clone());
            return Value::new(
                ValueData::Tensor {
                    data: Arc::new(tensor.with_absent(Absent::new(absent))),
                    shape: Arc::new(shape),
                },
                None,
            );
        }
        let numbers = lanes
            .iter()
            .map(|lane| {
                lane.as_scalar()
                    .cloned()
                    .unwrap_or_else(|| Fraction::from(0))
            })
            .collect();
        if let Some(tensor) = DenseTensor::from_fractions(numbers, shape.clone()) {
            return Value::new(
                ValueData::Tensor {
                    data: Arc::new(tensor.with_absent(Absent::new(absent))),
                    shape: Arc::new(shape),
                },
                None,
            );
        }
    }
    Value::from_vector(values)
}

fn leaf() -> impl Strategy<Value = Value> {
    prop_oneof![
        8 => (-40i64..40, 1i64..5)
            .prop_map(|(n, d)| Value::from_fraction(super::fraction::Fraction::new(n.into(), d.into()))),
        1 => Just(Value::from_int(i64::MAX)),
        // Wider than a machine word.
        1 => Just(Value::from_fraction(super::fraction::Fraction::new(
            num_bigint::BigInt::from(i64::MAX) * 4,
            1.into(),
        ))),
        // The two points over zero, which are lanes like any other.
        1 => (-1i64..=1).prop_map(|sign| Value::from_fraction(
            super::fraction::Fraction::new(sign.into(), 0.into()),
        )),
        1 => prop_oneof![
            Just(NilReason::DomainMiss),
            Just(NilReason::IndexOutOfBounds),
            Just(NilReason::NotFound),
        ]
        .prop_map(Value::nil_with_reason),
        1 => Just(Value::nil()),
        1 => Just(Value::from_bool(true)),
        1 => Just(Value::from_string("s")),
    ]
}

/// A value as a `MAP` row might be: a leaf, a promoted row of leaves (often
/// a dense Tensor), or a Vector of those.
fn element() -> impl Strategy<Value = Value> {
    let row = || prop::collection::vec(leaf(), 0..4).prop_map(Value::from_vector_promoted);
    let nested = prop::collection::vec(row(), 0..3).prop_map(Value::from_vector);
    prop_oneof![4 => leaf(), 4 => row(), 1 => nested]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(4096))]

    #[test]
    fn promotion_agrees_with_the_two_step_route(
        values in prop::collection::vec(element(), 0..6),
        uniform in any::<bool>(),
    ) {
        // Rows of one shape are the case that densifies; a random list is
        // mostly ragged, so half the cases repeat one element.
        let values = if uniform && !values.is_empty() {
            vec![values[0].clone(); values.len()]
        } else {
            values
        };
        let promoted = Value::from_vector_promoted(values.clone());
        let reference = reference_promoted(values);
        prop_assert_eq!(format!("{promoted:?}"), format!("{reference:?}"));
        prop_assert_eq!(promoted.nesting(), reference.nesting());
    }
}
