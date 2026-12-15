use crate::error::{AjisaiError, Result};
use crate::interpreter::Interpreter;
use crate::types::ValueData;

/// `EXEC` — evaluate a Vector's elements as instructions.
///
/// Every Vector is executable: code and data share one Vector domain, written
/// in `[ ]`, so `EXEC` runs any Vector (`[ 1 2 ADD ]`). The elements are
/// bridged back to tokens (`value_as_code.rs`) and run through the existing
/// token-based execution loop unchanged.
///
/// `as_vector_view` (not `as_vector`) matters here: a fully-numeric-
/// rectangular literal like `[ 1 2 ]` or `{ 1 2 }` silently promotes to
/// `ValueData::Tensor` (a storage optimization that predates this
/// unification), and `as_vector` alone excludes it.
///
/// `EXEC` used to render *any* value back to Ajisai source text and re-tokenize
/// it. That made a value's printed form decide its meaning, and the rendering
/// is not a right inverse of the reader: String is encoded as a Vector of
/// codepoints, which renders as those numbers, so `[ 1 2 ADD ] EXEC` pushed
/// `1 2 [ 65 68 68 ]` — the word `ADD` came back as its own codepoints instead
/// of being applied. Bridging the elements directly needs no such round-trip.
pub(crate) fn op_exec(interp: &mut Interpreter) -> Result<()> {
    exec_block(interp)
}

/// What `IF` would run, read without consuming anything: the stack index of
/// the chosen branch and its tokens. Every refusal is made here, before an
/// operand is popped, so a refused `IF` leaves the stack as it found it
/// (LANG.STACK.CONSUMPTION).
///
/// The truth is one value: TRUE runs the first block, FALSE the second, and
/// UNKNOWN — a NIL in truth position — the second, as SQL's `CASE WHEN` takes
/// ELSE (LANG.VALUES.TRUTH). Both branches must be blocks whichever is
/// chosen, so a mistake in the branch not taken is found the first time.
pub(crate) fn if_branch(
    interp: &mut Interpreter,
) -> Result<(
    usize,
    std::sync::Arc<crate::interpreter::higher_order::ExecutableCode>,
)> {
    let n = interp.stack.len();
    if n < 3 {
        return Err(AjisaiError::stack_underflow());
    }
    let (truth, then, otherwise) = (
        &interp.stack[n - 3],
        &interp.stack[n - 2],
        &interp.stack[n - 1],
    );
    let takes_then = match &truth.data {
        ValueData::Boolean(b) => *b,
        ValueData::Nil(_) => false,
        _ if truth.as_vector_view().is_some() => {
            return Err(AjisaiError::declared(
                "nonTruthValue",
                format!(
                    "expected one truth value, got {}; to choose lane by lane, use SELECT",
                    truth.domain_name()
                ),
            ))
        }
        _ => {
            return Err(AjisaiError::declared(
                "nonTruthValue",
                format!("expected a truth value, got {}", truth.domain_name()),
            ))
        }
    };
    for branch in [then, otherwise] {
        if branch.as_vector_view().is_none() {
            return Err(AjisaiError::declared(
                "notExecutable",
                format!(
                    "expected a Vector ([ ... ]) as each branch, got {}",
                    branch.domain_name()
                ),
            ));
        }
    }
    let index = if takes_then { n - 2 } else { n - 1 };
    // Compiled once and kept, as a higher-order Word's block is: a branch
    // inside a loop or a walk is met many times.
    let branch = interp.stack[index].clone();
    let code = crate::interpreter::higher_order::extract_executable_code(interp, &branch)?;
    Ok((index, code))
}

fn exec_block(interp: &mut Interpreter) -> Result<()> {
    let target = interp
        .stack
        .last()
        .cloned()
        .ok_or(AjisaiError::stack_underflow())?;
    // Every refusal before the block starts leaves the operand where it was
    // (the ERROR discipline of every Core Word, LANG.STACK.CONSUMPTION):
    // `extract_executable_code` refuses anything but a Vector, as
    // `notExecutable`. Once the block runs, the frame is the whole stack and
    // what it leaves is the state.
    //
    // The elements are values already built, not lexemes: the numeric-literal
    // ceiling (LANG.MACHINE.LIMITS) bounds what a lexeme may denote at the
    // entry points that read the numeric grammar, and this is not one of
    // them. A Scalar the program computed within its `bigintBits` used to be
    // refused here as a "literal" of too many digits, while the same block
    // applied by `MAP` ran it — the outcome depended on the route.
    //
    // The block is compiled once and kept, as a higher-order Word's is.
    let code = crate::interpreter::higher_order::extract_executable_code(interp, &target)?;
    interp.stack.pop();
    // The block `EXEC` runs is its own frame and is never the enclosing
    // word's tail position — see `Interpreter::run_block`.
    crate::interpreter::higher_order::execute_executable_code(interp, &code)
}

#[cfg(test)]
mod tests {
    //! Test suite for `crate::interpreter::control` (EXEC/EVAL).

    use crate::interpreter::Interpreter;
    #[tokio::test]
    async fn test_exec_empty_stack_error() {
        let mut interp = Interpreter::new();

        let result = interp.execute("EXEC").await;

        assert!(result.is_err(), "EXEC on empty stack should fail");
    }

    #[tokio::test]
    async fn test_eval_empty_stack_error() {
        let mut interp = Interpreter::new();

        let result = interp.execute("EVAL").await;

        assert!(result.is_err(), "EVAL on empty stack should fail");
    }
}
