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

/// A stack word run where the engine meets it, without the dispatch: one
/// step, the move, and the nesting check every Word ends with — what the
/// dispatch charges and checks, for Words that carry their operands as
/// elements and so have no NIL contract, lift or work to apply. `None`, having
/// touched nothing, for any other Word and for a call the dispatch must refuse
/// itself (too few values, or no step left). Which route ran is unobservable
/// (LANG.AUTHORITY.FREEDOM); `forth_route_tests` holds the two equal.
#[inline]
pub(crate) fn shuffle_in_place(
    interp: &mut Interpreter,
    word: &'static crate::kernel::generated::GeneratedWord,
) -> Option<Result<()>> {
    use crate::kernel::generated::WordId;
    let needed = match word.id {
        WordId::Dup | WordId::Drop => 1,
        WordId::Swap | WordId::Over => 2,
        WordId::Rot => 3,
        _ => return None,
    };
    if !interp.quickening_enabled
        || interp.stack.len() < needed
        || interp.execution_step_count >= interp.max_execution_steps
    {
        return None;
    }
    interp.execution_step_count += 1;
    let moved = match word.id {
        WordId::Dup => op_dup(interp),
        WordId::Drop => op_drop(interp),
        WordId::Swap => op_swap(interp),
        WordId::Over => op_over(interp),
        _ => op_rot(interp),
    };
    let checked = moved.and_then(|()| interp.check_fresh_nesting());
    if let Err(err) = &checked {
        interp.record_word_dispatch_failure(word.name, err);
    }
    #[cfg(test)]
    super::quickened::note_quickened();
    Some(checked)
}
