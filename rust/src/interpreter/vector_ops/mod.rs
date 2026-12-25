//! The Vector Words that address positions and counts: `GET`, `LENGTH`,
//! `SLICE`; `structure.rs` holds `CONCAT`, `RANGE`, `COLLECT`.

pub mod structure;

mod mask_get;
#[cfg(kani)]
mod slice_proofs;
#[cfg(test)]
mod tests;

pub use structure::{op_collect, op_concat, op_range};

use crate::error::{AjisaiError, NilReason, Result};
use crate::interpreter::value_extraction_helpers::{extract_position_from_value, normalize_index};
use crate::interpreter::Interpreter;
use crate::types::fraction::Fraction;
use crate::types::Value;

pub(crate) fn with_stacktop_vector_target_with_arg<R, F>(
    interp: &mut Interpreter,
    arg_to_restore: &Value,
    action: F,
) -> Result<R>
where
    F: FnOnce(&Value) -> Result<R>,
{
    let target_val = interp.stack.pop().ok_or_else(|| {
        interp.stack.push(arg_to_restore.clone());
        AjisaiError::stack_underflow()
    })?;

    if !target_val.is_vector() {
        let got = target_val.domain_name();
        interp.stack.push(target_val);
        interp.stack.push(arg_to_restore.clone());
        return Err(AjisaiError::declared(
            "nonVector",
            format!("expected a Vector, got {got}"),
        ));
    }

    match action(&target_val) {
        Ok(result) => Ok(result),
        Err(error) => {
            interp.stack.push(target_val);
            interp.stack.push(arg_to_restore.clone());
            Err(error)
        }
    }
}

/// `extract_position_from_value`, with a structurally malformed index operand
/// reclassified as the declared `invalidInteger` — GET's own condition for "not
/// itself a well-formed index (non-integer, wrong shape)", distinct from
/// `indexOutOfBounds` (a well-formed index outside bounds, which is a NIL
/// projection, not this ERROR). The message names an index, which is what
/// this caller of the shared helper knows the integer was for. A String
/// there was most likely meant as a Record's key (an empty Lua table crosses
/// as an empty Vector), so the message says the container is a Vector.
fn require_index_operand(value: &Value) -> Result<i64> {
    extract_position_from_value(value).map_err(|e| {
        let message = if e.got == "String" {
            "expected a well-formed index into a Vector, got String; only a Record is read by a String key".to_string()
        } else {
            format!("expected a well-formed index, got {}", e.got)
        };
        AjisaiError::declared("invalidInteger", message)
    })
}

/// `GET ( [ container ] [ key ] -> [ value ] )`: the element of a Vector at an
/// index, or the value of a Record under a key — one Word for reading a
/// container, as `PUT` is one Word for writing one.
///
/// The key is a `leaf`, so a Vector of indices or keys lifts at dispatch
/// (LANG.COLLECTIONS.LIFT) and this primitive only ever sees one. What names
/// nothing projects: an index outside the Vector is `indexOutOfBounds`, a key
/// the Record does not hold is `notFound`.
pub fn op_get(interp: &mut Interpreter) -> Result<()> {
    if interp.stack.len() < 2 {
        return Err(AjisaiError::stack_underflow());
    }
    let key = interp.stack.pop().expect("checked by len()");
    let target = interp.stack.pop().expect("checked by len()");
    let restore = |interp: &mut Interpreter, target: Value, key: Value| {
        interp.stack.push(target);
        interp.stack.push(key);
    };

    if let Some(record) = target.as_record() {
        let answer = match record.get(&key) {
            Some(value) => value.clone(),
            None => Value::nil_with_reason(NilReason::NotFound),
        };
        interp.stack.push(answer);
        return Ok(());
    }

    if !target.is_vector() {
        let got = target.domain_name();
        restore(interp, target, key);
        return Err(AjisaiError::declared(
            "nonContainer",
            format!("expected a Vector or a Record, got {got}"),
        ));
    }

    let index = match require_index_operand(&key) {
        Ok(index) => index,
        Err(e) => {
            restore(interp, target, key);
            return Err(e);
        }
    };

    // One element is selected, so one element is priced: `GET` is the one
    // Word in the family whose cost does not track the operand it is handed.
    if let Err(e) = crate::interpreter::collection_meter::charge_copy_of(interp, &target, 1) {
        restore(interp, target, key);
        return Err(e);
    }

    let len = target.len();
    let answer = if len == 0 {
        None
    } else {
        normalize_index(index, len)
    }
    .and_then(|position| target.child(position))
    .unwrap_or_else(|| Value::nil_with_reason(NilReason::IndexOutOfBounds));
    interp.stack.push(answer);
    Ok(())
}

/// What a `SLICE` bound Vector `[ start end ]` or `[ start end step ]`
/// says: each bound an integer or NIL (an open end, as an unbounded range
/// endpoint is in SQL), the step a non-zero integer, 1 when left out.
#[derive(Clone, Copy, Debug)]
pub(super) struct Bounds {
    start: Option<i64>,
    end: Option<i64>,
    step: i64,
}

/// The bounds `operand` spells, or the `invalidInteger` message.
fn read_bounds(operand: &Value) -> std::result::Result<Bounds, String> {
    let lanes = operand
        .as_vector_view()
        .filter(|lanes| matches!(lanes.len(), 2 | 3))
        .ok_or_else(|| {
            format!(
                "expected bounds [ start end ] or [ start end step ], got {}",
                operand.domain_name()
            )
        })?;
    let bound = |lane: &Value| -> std::result::Result<Option<i64>, String> {
        if lane.is_nil() {
            return Ok(None);
        }
        extract_position_from_value(lane)
            .map(Some)
            .map_err(|e| format!("expected an integer or NIL bound, got {}", e.got))
    };
    let step = match lanes.get(2) {
        None => 1,
        Some(lane) => bound(lane)?.unwrap_or(1),
    };
    if step == 0 {
        return Err("expected a non-zero step, got 0".to_string());
    }
    Ok(Bounds {
        start: bound(&lanes[0])?,
        end: bound(&lanes[1])?,
        step,
    })
}

/// The positions `bounds` names in a Vector of `len`, first answered first,
/// or `None` when a bound names a position the walk cannot start or stop
/// at: past either end, as `GET` past the end projects.
///
/// A negative bound counts from the end. Walking up, a bound may be any
/// position from 0 to `len` (the one just past the last element); walking
/// down, the start must name an element and an open end runs past the first.
/// The arithmetic is in `i128`, so no `i64` bound or step overflows it.
pub(super) fn slice_positions(len: usize, bounds: Bounds) -> Option<(i128, i128, i128)> {
    let len = len as i128;
    let at = |bound: i64| {
        let i = i128::from(bound);
        if i < 0 {
            i + len
        } else {
            i
        }
    };
    let step = i128::from(bounds.step);
    let (start, end) = if step > 0 {
        let start = bounds.start.map_or(0, at);
        let end = bounds.end.map_or(len, at);
        ((0..=len).contains(&start) && (0..=len).contains(&end)).then_some((start, end))?
    } else {
        let start = bounds.start.map_or(len - 1, at);
        let end = bounds.end.map_or(-1, at);
        let names = |i: i128| (0..len).contains(&i);
        let start_ok = bounds.start.is_none() || names(start);
        let end_ok = bounds.end.is_none() || names(end);
        (start_ok && end_ok).then_some((start, end))?
    };
    Some((start, end, step))
}

/// How many positions the walk `(start, end, step)` visits.
pub(super) fn slice_count((start, end, step): (i128, i128, i128)) -> usize {
    let span = if step > 0 { end - start } else { start - end };
    if span <= 0 {
        return 0;
    }
    // The span is at most the length and the stride at most 2^63, so both
    // fit u64, where the division is far cheaper to prove than in i128.
    let (span, stride) = (span as u64, step.unsigned_abs() as u64);
    usize::try_from((span - 1) / stride + 1).unwrap_or(usize::MAX)
}

/// `SLICE ( [ vec ] [ bounds ] -> [ part ] )`: the elements from `start`
/// up to but not including `end`, every `step`-th, as one Vector —
/// `[ 0 2 ]` the first two, `[ -2 NIL ]` the last two, `[ 2 NIL ]` all but
/// the first two, `[ NIL NIL -1 ]` the Vector reversed. A bound past either
/// end projects NIL(indexOutOfBounds) (LANG.FAILURE.PROJECT); malformed
/// bounds are `invalidInteger`. Priced on what the answer copies.
pub fn op_slice(interp: &mut Interpreter) -> Result<()> {
    let bounds_val = interp.stack.pop().ok_or(AjisaiError::stack_underflow())?;
    let bounds = match read_bounds(&bounds_val) {
        Ok(bounds) => bounds,
        Err(message) => {
            interp.stack.push(bounds_val);
            return Err(AjisaiError::declared("invalidInteger", message));
        }
    };
    let walk = match interp.stack.last() {
        Some(target) if target.is_vector() => slice_positions(target.len(), bounds),
        _ => None,
    };
    let copied = walk.map_or(0, slice_count);
    if let Err(e) = crate::interpreter::collection_meter::charge_stacktop_copy(interp, |_| copied) {
        interp.stack.push(bounds_val);
        return Err(e);
    }
    let result = with_stacktop_vector_target_with_arg(interp, &bounds_val, |vector_val| {
        Ok(match walk {
            None => Value::nil_with_reason(NilReason::IndexOutOfBounds),
            Some((start, _, 1)) => {
                vector_val.children_range(start as usize, start as usize + copied)
            }
            Some((start, _, step)) => vector_val.children_stepped(start, step, copied),
        })
    })?;
    interp.stack.push(result);
    Ok(())
}

pub fn op_length(interp: &mut Interpreter) -> Result<()> {
    // `LENGTH` is `[ vec ] -> [ count ]` and consumes what it reads: the
    // measured vector leaves the stack.
    let target_val = interp.stack.pop().ok_or(AjisaiError::stack_underflow())?;

    let len = {
        if target_val.is_nil() {
            0
        } else if target_val.is_vector() {
            // `Value::len()` reads the count. This used to call
            // `extract_vector_elements`, which deep-copies the whole element
            // vector out of the `Cow` and then asks the copy for its length —
            // 18 ms and 100,000 element clones to answer a question the header
            // already holds. Measured by
            // `examples/collection_word_calibration`; a Word documented O(1)
            // was the third most expensive linear Word in the family.
            target_val.len()
        } else if let Some(record) = target_val.as_record() {
            // A Record counts its keys, as it walks its values.
            record.len()
        } else {
            let got = target_val.domain_name();
            interp.stack.push(target_val);
            return Err(AjisaiError::declared(
                "nonVector",
                format!("expected a Vector, got {got}"),
            ));
        }
    };
    let len_frac = Fraction::from(len as i64);
    interp.stack.push(Value::from_fraction(len_frac));
    Ok(())
}
