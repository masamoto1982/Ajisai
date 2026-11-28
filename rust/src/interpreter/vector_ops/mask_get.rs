//! `GET` with a truth mask (LANG.COLLECTIONS.ACCESS): a Vector of truths as
//! long as the Vector it reads keeps the elements whose truth is TRUE, in
//! order, as `FILTER` keeps the elements its predicate answers TRUE for.
//! `[ 10 20 30 ] [ TRUE FALSE TRUE ] GET` is `[ 10 30 ]`, and a table's rows
//! are kept the same way, column by column: `T [ M GET ] MAP`.

use crate::error::{AjisaiError, Result};
use crate::interpreter::Interpreter;
use crate::types::Value;

/// The mask a key is, when it is one: a Vector of truths and NILs holding at
/// least one truth. A Vector of NILs alone is not a mask, and lifts as before.
fn mask_of(key: &Value) -> Option<Vec<bool>> {
    if !key.is_vector() {
        return None;
    }
    let mut keep = Vec::with_capacity(key.len());
    let mut any_truth = false;
    for index in 0..key.len() {
        let lane = key.child(index)?;
        match lane.as_truth() {
            Some(truth) => {
                any_truth = true;
                keep.push(truth);
            }
            None if lane.is_nil() => keep.push(false),
            None => return None,
        }
    }
    any_truth.then_some(keep)
}

impl Interpreter {
    /// `GET` of a Vector by a truth mask, or `None` to leave `GET` to its
    /// usual route (an index, a key, a Record, anything else).
    pub(crate) fn get_by_mask(&mut self) -> Option<Result<()>> {
        let at = self.stack.len().checked_sub(2)?;
        let (target, key) = (&self.stack.as_slice()[at], &self.stack.as_slice()[at + 1]);
        if !target.is_vector() {
            return None;
        }
        let keep = mask_of(key)?;
        if keep.len() != target.len() {
            return Some(Err(AjisaiError::declared(
                "shapeMismatch",
                format!(
                    "expected a mask as long as the Vector it reads, got {} truths for {} elements",
                    keep.len(),
                    target.len()
                ),
            )));
        }
        let kept = keep.iter().filter(|k| **k).count();
        let target = target.clone();
        if let Err(e) = super::super::collection_meter::charge_copy_of(self, &target, kept) {
            return Some(Err(e));
        }
        let values: Vec<Value> = keep
            .iter()
            .enumerate()
            .filter(|(_, k)| **k)
            .map(|(index, _)| target.child(index).expect("index in 0..len"))
            .collect();
        self.stack.truncate(at);
        self.stack.push(Value::from_vector_promoted(values));
        Some(Ok(()))
    }
}
