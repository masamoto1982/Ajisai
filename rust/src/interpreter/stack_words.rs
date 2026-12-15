//! The stack words `DUP` `DROP` `SWAP` `OVER` `ROT`, Forth's names and
//! meanings (LANG.STACK.CONSUMPTION, LANG.STACK.ORDER).
//!
//! None of them reads a value: each carries its operands as elements, so a NIL
//! moves like any other value and keeps its reason. A value is never changed in
//! place (LANG.VALUES.DENOTATION), so the two values `DUP` and `OVER` leave
//! are one value; a Vector shares its storage, and the copy costs a reference.
//! A refusal — too few values — leaves the stack as it was.

use crate::error::{AjisaiError, Result};
use crate::interpreter::Interpreter;

/// Refuse before touching the stack when it holds fewer than `needed` values.
fn require(interp: &Interpreter, needed: usize) -> Result<usize> {
    let len = interp.stack.len();
    if len < needed {
        return Err(AjisaiError::stack_underflow());
    }
    Ok(len)
}

/// Pop a value `require` has already shown is there.
fn pop(interp: &mut Interpreter) -> crate::types::Value {
    interp.stack.pop().expect("require counted the operands")
}

/// `DUP` — `a -> a a`.
pub(crate) fn op_dup(interp: &mut Interpreter) -> Result<()> {
    let len = require(interp, 1)?;
    let top = interp.stack.as_slice()[len - 1].clone();
    interp.stack.push(top);
    Ok(())
}

/// `DROP` — `a -> `.
pub(crate) fn op_drop(interp: &mut Interpreter) -> Result<()> {
    require(interp, 1)?;
    interp.stack.pop();
    Ok(())
}

/// `SWAP` — `a b -> b a`.
pub(crate) fn op_swap(interp: &mut Interpreter) -> Result<()> {
    require(interp, 2)?;
    let (b, a) = (pop(interp), pop(interp));
    interp.stack.push(b);
    interp.stack.push(a);
    Ok(())
}

/// `OVER` — `a b -> a b a`.
pub(crate) fn op_over(interp: &mut Interpreter) -> Result<()> {
    let len = require(interp, 2)?;
    let a = interp.stack.as_slice()[len - 2].clone();
    interp.stack.push(a);
    Ok(())
}

/// `ROT` — `a b c -> b c a`.
pub(crate) fn op_rot(interp: &mut Interpreter) -> Result<()> {
    require(interp, 3)?;
    let (c, b, a) = (pop(interp), pop(interp), pop(interp));
    interp.stack.push(b);
    interp.stack.push(c);
    interp.stack.push(a);
    Ok(())
}
