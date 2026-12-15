//! Behavioral probes for `EACH` (`collection [ body ] EACH`): one run of the
//! body per element, in order, on the whole stack (LANG.SOURCE.FRAME), a
//! Record walked by its values in key order, and every refusal before the
//! first run leaving both operands.

use crate::interpreter::Interpreter;
use crate::test_support::{error_of, top};

#[tokio::test]
async fn the_body_runs_once_per_element_on_the_whole_stack() {
    for (code, want) in [
        ("0 [ 1 2 3 ] [ ADD ] EACH", "6/1"),
        ("[ 1 2 ] [ 10 MUL ] EACH", "10/1 20/1"),
        ("1 [ 2 3 4 ] [ MUL ] EACH", "24/1"),
        // Several values step together without being packed into one.
        (
            "0 0 [ 1 2 3 ] [ 'E' BIND E ADD SWAP 1 ADD SWAP ] EACH",
            "3/1 6/1",
        ),
        // Order: the first element runs first.
        ("'' [ 'a' 'b' 'c' ] [ 2 COLLECT JOIN ] EACH", "'abc'"),
        // An empty collection runs nothing; the stack is as it was.
        ("7 [ ] [ ADD ] EACH", "7/1"),
        // A Record walks its values in key order.
        ("0 [ 'a' 'b' ] [ 1 2 ] RECORD [ ADD ] EACH", "3/1"),
        // A NIL collection passes through.
        ("NIL [ ADD ] EACH NIL?", "TRUE"),
        // Nested.
        ("0 [ [ 1 2 ] [ 3 ] ] [ [ ADD ] EACH ] EACH", "6/1"),
    ] {
        assert_eq!(top(code).await, want, "`{code}`");
    }
}

#[tokio::test]
async fn a_refusal_before_the_first_run_leaves_both_operands() {
    for (code, condition, stack) in [
        ("5 [ ADD ] EACH", "nonVector", "5/1 [ ADD ]"),
        ("[ 1 2 ] 5 EACH", "notExecutable", "[ 1/1 2/1 ] 5/1"),
    ] {
        assert_eq!(error_of(code).await, condition, "`{code}`");
        let mut interp = Interpreter::new();
        assert!(interp.execute(code).await.is_err());
        let shown: Vec<String> = interp.stack.iter().map(|v| v.to_string()).collect();
        assert_eq!(shown.join(" "), stack, "`{code}`");
    }
}

/// A body written where `EACH` is called nests inside a block built from
/// data, as any written block does (LANG.SOURCE.CODE).
#[tokio::test]
async fn a_written_body_nests_inside_a_block_built_from_data() {
    assert_eq!(
        top("[ [ 0 SWAP [ ADD ] EACH ] ] 0 GET 'B' BIND [ [ 1 2 ] [ 3 4 ] ] B MAP").await,
        "[ 3/1 7/1 ]"
    );
}

/// A body that leaves the stack as deep as it found it, the element taken,
/// gives a fixed stack effect; any other leaves it variable.
#[tokio::test]
async fn a_balanced_body_gives_a_fixed_stack_effect() {
    for (body, want) in [
        ("[ [ ADD ] EACH ]", "[ [ 'any' 'any' ] [ 'any' ] 'closed' ]"),
        ("[ [ PRINT ] EACH ]", "[ [ 'any' ] [ ] 'closed' ]"),
        (
            "[ 0 SWAP [ ADD ] EACH ]",
            "[ [ 'any' ] [ 'any' ] 'closed' ]",
        ),
        ("[ [ 2 MUL ] EACH ]", "[ 'variable' 'variable' 'closed' ]"),
    ] {
        let shown = top(&format!("{body} 'P' DEF 'P' CONTRACT")).await;
        assert!(
            shown.ends_with(&format!("{want} RECORD")),
            "{body}: {shown}"
        );
    }
}
