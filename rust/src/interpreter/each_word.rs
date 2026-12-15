//! `EACH` — `collection [ body ] EACH` runs the body once for each element,
//! in order, on the whole stack (LANG.COLLECTIONS.HIGHER, LANG.SOURCE.FRAME).
//!
//! Each element is pushed and the body runs where it stands, as `EXEC` runs
//! a block, so what one run leaves is what the next one finds: Forth's
//! `DO … LOOP` over a collection that already exists. The count of runs is
//! the collection's length, so the walk always ends. A Record walks its
//! values in key order, as `MAP` and `FOLD` walk one.

use crate::error::{AjisaiError, Result};
use crate::interpreter::higher_order::{execute_executable_code, extract_executable_code};
use crate::interpreter::Interpreter;
use crate::types::Value;

pub(crate) fn op_each(interp: &mut Interpreter) -> Result<()> {
    if interp.stack.len() < 2 {
        return Err(AjisaiError::stack_underflow());
    }
    let n = interp.stack.len();
    let target = &interp.stack[n - 2];
    if !(target.is_vector() || target.as_record().is_some()) {
        return Err(AjisaiError::declared(
            "nonVector",
            format!(
                "expected a Vector or a Record, got {}",
                target.domain_name()
            ),
        ));
    }
    let body = interp.stack[n - 1].clone();
    let executable = extract_executable_code(interp, &body)?;
    interp.stack.pop();
    let target = interp.stack.pop().expect("two operands were counted");
    // Every refusal above left both operands; from here the stack is the
    // body's, and what a failing run leaves is the state, as for `EXEC`.
    if let Some(record) = target.as_record() {
        for value in record.values() {
            interp.stack.push(value.clone());
            execute_executable_code(interp, &executable)?;
        }
        return Ok(());
    }
    let mut children = target.children_reader();
    for i in 0..target.len() {
        let element: Value = children
            .get(i)
            .unwrap_or_else(|| panic!("EACH: child index in 0..len must be valid"));
        interp.stack.push(element);
        execute_executable_code(interp, &executable)?;
    }
    Ok(())
}
