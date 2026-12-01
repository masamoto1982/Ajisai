//! Walking a Record by its values (LANG.RECORDS.STRUCTURE): every Word that
//! walks a Vector walks a Record as the Vector of its values.

use super::{extract_predicate_boolean, map_values};
use crate::error::Result;
use crate::interpreter::Interpreter;
use crate::types::Value;

/// A Record walks as the Vector of its values (LANG.RECORDS.STRUCTURE), for
/// every Word that walks: the Record `above` operands below the top is put
/// in the place of its values, `walk` runs over them as over any Vector,
/// and the Record comes back with the walk's one answer. `None` when that
/// operand is not a Record; on a refusal the Record is put back where it was.
pub(crate) fn over_record_values(
    interp: &mut Interpreter,
    above: usize,
    walk: fn(&mut Interpreter) -> Result<()>,
) -> Result<Option<(crate::types::RecordData, Value)>> {
    let Some(at) = interp.stack.len().checked_sub(above + 1) else {
        return Ok(None);
    };
    if !is_record(&interp.stack[at]) {
        return Ok(None);
    }
    let record = interp.stack[at].as_record().cloned().expect("checked");
    let depth = interp.stack.len();
    interp.stack[at] = Value::from_vector(record.values().to_vec());
    if let Err(e) = walk(interp) {
        if interp.stack.len() == depth {
            interp.stack[at] = Value::from_record(record);
        }
        return Err(e);
    }
    let answer = interp.stack.pop().expect("a walk answers one value");
    Ok(Some((record, answer)))
}

/// Whether the operand `above` values below the top is a Record: the one
/// check a walk over a Vector pays.
#[inline]
pub(crate) fn record_below(interp: &Interpreter, above: usize) -> bool {
    interp
        .stack
        .len()
        .checked_sub(above + 1)
        .is_some_and(|at| is_record(&interp.stack[at]))
}

#[inline]
fn is_record(value: &Value) -> bool {
    value.as_record().is_some()
}

/// One answer per value, put back under the Record's keys.
pub(crate) fn rekeyed(record: &crate::types::RecordData, answers: &Value) -> Value {
    let values = (0..record.len())
        .map(|i| answers.child(i).expect("one answer per value"))
        .collect();
    Value::from_record(
        crate::types::RecordData::new(record.keys().to_vec(), values)
            .expect("the keys are the Record's own, so distinct and aligned"),
    )
}

/// `FILTER` over a Record keeps the keys whose value the predicate holds
/// for: the predicate runs as `MAP` runs it, and its truths pick the keys.
pub(super) fn filter_record(interp: &mut Interpreter) -> Result<bool> {
    if !record_below(interp, 1) {
        return Ok(false);
    }
    let code = interp.stack.last().cloned();
    let Some((record, truths)) = over_record_values(interp, 1, map_values)? else {
        return Ok(false);
    };
    let mut keys = Vec::new();
    let mut values = Vec::new();
    for (i, (key, value)) in record.keys().iter().zip(record.values()).enumerate() {
        let truth = truths.child(i).expect("one truth per value");
        match extract_predicate_boolean(truth) {
            Ok(true) => {
                keys.push(key.clone());
                values.push(value.clone());
            }
            Ok(false) => {}
            Err(e) => {
                interp.stack.push(Value::from_record(record));
                interp.stack.extend(code);
                return Err(e);
            }
        }
    }
    interp.stack.push(Value::from_record(
        crate::types::RecordData::new(keys, values).expect("a subset of the Record's own keys"),
    ));
    Ok(true)
}
