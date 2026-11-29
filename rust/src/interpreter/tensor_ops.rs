use crate::error::{AjisaiError, Result};
use crate::interpreter::tensor_lane_ops::apply_lane_wise_broadcast;
use crate::types::fraction::Fraction;
use crate::types::{Value, ValueData};
use std::sync::Arc;

pub(crate) fn compute_strides(shape: &[usize]) -> Vec<usize> {
    if shape.is_empty() {
        return Vec::new();
    }
    let mut strides = vec![1; shape.len()];
    for i in (0..shape.len() - 1).rev() {
        strides[i] = strides[i + 1] * shape[i + 1];
    }
    strides
}

pub(crate) fn unravel_index(mut linear: usize, shape: &[usize], strides: &[usize]) -> Vec<usize> {
    if shape.is_empty() {
        return Vec::new();
    }
    let mut out = vec![0; shape.len()];
    for i in 0..shape.len() {
        out[i] = linear / strides[i];
        linear %= strides[i];
    }
    out
}

pub(crate) fn ravel_index(index: &[usize], strides: &[usize]) -> usize {
    index.iter().zip(strides.iter()).map(|(i, s)| i * s).sum()
}

pub(crate) fn project_broadcast_index(
    output_index: &[usize],
    output_shape: &[usize],
    input_shape: &[usize],
) -> Vec<usize> {
    if input_shape.is_empty() {
        return Vec::new();
    }

    let mut projected = vec![0; input_shape.len()];
    let rank_diff = output_shape.len().saturating_sub(input_shape.len());

    for i in 0..input_shape.len() {
        let out_axis = i + rank_diff;
        let out_val = output_index[out_axis];
        projected[i] = if input_shape[i] == 1 { 0 } else { out_val };
    }

    projected
}

/// The length `shape` has on `axis` of a `rank`-axis broadcast: shapes are
/// right-aligned, NumPy-style, and an axis a shorter shape lacks is 1. An
/// axis past the rank reads as 1 too rather than panicking, since
/// `AjisaiError::shape_mismatch` reports through this whatever axis it is
/// handed.
pub(crate) fn aligned_dim(shape: &[usize], rank: usize, axis: usize) -> usize {
    (axis + shape.len())
        .checked_sub(rank)
        .and_then(|own| shape.get(own).copied())
        .unwrap_or(1)
}

pub(crate) fn broadcast_shape(a: &[usize], b: &[usize]) -> Result<Vec<usize>> {
    // Report the axis, not just the two shapes. It is an index into the
    // *aligned* rank (shapes are right-aligned, NumPy-style), which is the
    // axis a reader counts when they look at the value.
    broadcast_dims(a, b).map_err(|axis| AjisaiError::shape_mismatch(a, b, axis))
}

/// The shape two shapes broadcast to, or the aligned axis where they meet
/// with two lengths that differ and neither is 1.
fn broadcast_dims(a: &[usize], b: &[usize]) -> std::result::Result<Vec<usize>, usize> {
    let rank: usize = a.len().max(b.len());
    let mut out: Vec<usize> = vec![1; rank];

    for (i, slot) in out.iter_mut().enumerate() {
        let a_dim = aligned_dim(a, rank, i);
        let b_dim = aligned_dim(b, rank, i);
        if a_dim == b_dim || a_dim == 1 || b_dim == 1 {
            // A length-1 axis takes the *other* axis's length, which is not
            // its maximum when the other one is empty: `max` read
            // `[ ] 1 ADD` (shapes `[0]` and `[]`, the scalar broadcast to
            // `[1]`) as a one-lane result and then indexed lane 0 of a
            // zero-lane tensor — a panic, which is no outcome at all and so
            // outside LANG.FAILURE.TRICHOTOMY entirely. Stretching a
            // one-element axis over an empty one yields an empty axis.
            *slot = if a_dim == 1 { b_dim } else { a_dim };
        } else {
            return Err(i);
        }
    }

    Ok(out)
}

pub(crate) fn build_nested_value(data: &[Fraction], shape: &[usize]) -> Value {
    if shape.is_empty() {
        if data.len() == 1 {
            return Value::new(ValueData::Scalar(data[0].clone()), None);
        }
        let children: Vec<Value> = data
            .iter()
            .map(|f| Value::from_fraction(f.clone()))
            .collect();
        return Value::from_children(children);
    }

    if shape.len() == 1 {
        let children: Vec<Value> = data
            .iter()
            .map(|f| Value::from_fraction(f.clone()))
            .collect();
        return Value::new(ValueData::Vector(Arc::new(children)), None);
    }

    let outer_size: usize = shape[0];
    let inner_shape = &shape[1..];
    let inner_size: usize = inner_shape.iter().product();

    let children: Vec<Value> = (0..outer_size)
        .map(|i| {
            let start = i * inner_size;
            let end = start + inner_size;
            build_nested_value(&data[start..end], inner_shape)
        })
        .collect();

    Value::new(ValueData::Vector(Arc::new(children)), None)
}

/// The rectangular tensor shape of `value`, or `None` when the value cannot
/// be faithfully represented as a flat tensor.
///
/// A value is rectangular when every leaf is a numeric scalar (or NIL lane)
/// and all sibling sub-vectors share an identical shape. Ragged structures —
/// mixed scalar/vector siblings (e.g. `[ 10 [ 1 2 3 ] 10 ]`) or sub-vectors
/// of differing shape — return `None`. Such values must be broadcast
/// structurally (see [`apply_recursive_broadcast`]) rather than flattened,
/// because `shape()` collapses them to a top-level count that disagrees with
/// the recursively flattened element count.
pub(crate) fn rectangular_shape(value: &Value) -> Option<Vec<usize>> {
    // The logical Unknown (U — `Nil` carrying the `TruthValue` hint) has no
    // dedicated variant, so it is a rectangular nil lane here too, same as an
    // operational NIL.
    rectangular_shape_by(value, |leaf| {
        matches!(
            leaf.data,
            ValueData::Scalar(_) | ValueData::ExactScalar(_) | ValueData::Nil(_)
        )
    })
}

/// The shape of a rectangular nesting whose leaves `is_leaf` admits, or
/// `None` for a ragged one or a leaf it does not.
///
/// A leaf has the empty shape; an empty Vector has the shape `[0]`; a Vector
/// whose children all share one shape prefixes its own length to theirs; a
/// dense `Tensor` is rectangular by construction and already knows its
/// shape. The numeric broadcast admits numeric leaves only
/// ([`rectangular_shape`]); `SHAPE` admits every leaf
/// (`shape_words::rectangular_shape`). The walk is the same, and used to be
/// written twice.
pub(crate) fn rectangular_shape_by(
    value: &Value,
    is_leaf: impl Fn(&Value) -> bool + Copy,
) -> Option<Vec<usize>> {
    match &value.data {
        ValueData::Tensor { shape, .. } => Some((**shape).clone()),
        ValueData::Vector(items) => {
            if items.is_empty() {
                return Some(vec![0]);
            }
            let first: Vec<usize> = rectangular_shape_by(&items[0], is_leaf)?;
            for item in items.iter().skip(1) {
                if rectangular_shape_by(item, is_leaf)? != first {
                    return None;
                }
            }
            let mut shape = Vec::with_capacity(first.len() + 1);
            shape.push(items.len());
            shape.extend(first);
            Some(shape)
        }
        _ if is_leaf(value) => Some(Vec::new()),
        _ => None,
    }
}

/// One level of children for a value, or `None` for a leaf (scalar/NIL) or a
/// non-broadcastable value. Dense tensors are decomposed into their outermost
/// rows so that recursive broadcasting treats them like nested vectors.
pub(crate) fn broadcast_children(value: &Value) -> Option<Vec<Value>> {
    match &value.data {
        ValueData::Vector(items) => Some(items.as_ref().clone()),
        // One row per outermost index, through `Value::child` — the
        // reason-preserving materialization. Rebuilding the rows from
        // `to_fractions()` instead dropped every absent lane's reason here,
        // one level above the lane laws that were taught to keep it.
        ValueData::Tensor { shape, .. } => {
            let outer = *shape.first()?;
            Some((0..outer).filter_map(|row| value.child(row)).collect())
        }
        _ => None,
    }
}

/// The numeric leaf fraction of a value, or `None` when the value is not a
/// numeric leaf. A NIL is not one: the lane-wise lift settles absence while
/// the lane is still a `Value`.
pub(crate) fn broadcast_leaf(value: &Value) -> Option<Fraction> {
    match &value.data {
        ValueData::Scalar(f) => Some(f.clone()),
        _ => None,
    }
}

/// Element-wise binary operation over two values, lifted lane by lane
/// (`tensor_lane_ops::apply_lane_wise_broadcast`): a scalar paired with a
/// vector is broadcast across every element, two vectors pair by shape, and
/// each lane keeps the scalar law's NIL passthrough.
pub(crate) fn apply_binary_broadcast<F>(a: &Value, b: &Value, op: F) -> Result<Value>
where
    F: Fn(&Fraction, &Fraction) -> Result<Fraction> + Copy + Sync,
{
    apply_lane_wise_broadcast(a, b, |x, y| op(x, y).map(Value::from_fraction))
}

#[cfg(kani)]
#[path = "tensor_ops_proofs.rs"]
mod proofs;
