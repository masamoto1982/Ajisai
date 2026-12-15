//! Behavioral probes for `IF` (`truth [ then ] [ else ] IF`): Forth's
//! conditional with both branches written as blocks, the chosen one run
//! where it stands and the other never run (LANG.SOURCE.CODE), UNKNOWN
//! taking the second (LANG.VALUES.TRUTH), and every refusal leaving the
//! three operands where they were.

use crate::interpreter::Interpreter;
use crate::test_support::{error_of, top};

#[tokio::test]
async fn the_truth_chooses_which_block_runs() {
    for (code, want) in [
        ("5 TRUE [ 10 ADD ] [ 10 SUB ] IF", "15/1"),
        ("5 FALSE [ 10 ADD ] [ 10 SUB ] IF", "-5/1"),
        (
            "3 0 LT [ 'negative' ] [ 'not negative' ] IF",
            "'not negative'",
        ),
        // UNKNOWN takes the second block, as SQL's CASE WHEN takes ELSE.
        ("5 NIL [ 10 ADD ] [ 10 SUB ] IF", "-5/1"),
        ("5 -1 SQRT 0 LT [ 10 ADD ] [ 10 SUB ] IF", "-5/1"),
        // A branch reads and writes the stack below the operands.
        ("1 2 TRUE [ ADD ] [ SUB ] IF", "3/1"),
        ("1 2 TRUE [ ] [ DROP ] IF", "1/1 2/1"),
        ("1 2 FALSE [ ] [ DROP ] IF", "1/1"),
        // Nested.
        (
            "0 0 LT [ 'neg' ] [ 0 0 EQ [ 'zero' ] [ 'pos' ] IF ] IF",
            "'zero'",
        ),
    ] {
        assert_eq!(top(code).await, want, "`{code}`");
    }
}

#[tokio::test]
async fn the_block_not_chosen_never_runs() {
    let mut interp = Interpreter::new();
    interp
        .execute("TRUE [ 'then' PRINT ] [ 'else' PRINT ] IF")
        .await
        .unwrap();
    let printed = interp.output_buffer.clone();
    assert!(printed.contains("then"), "{printed}");
    assert!(!printed.contains("else"), "{printed}");
    // An error in the branch not taken is never reached.
    assert_eq!(top("FALSE [ 1 0 FAIL ] [ 7 ] IF").await, "7/1");
}

#[tokio::test]
async fn a_refusal_leaves_the_three_operands() {
    for (code, condition, stack) in [
        ("1 [ 1 ] [ 2 ] IF", "nonTruthValue", "1/1 [ 1/1 ] [ 2/1 ]"),
        (
            "[ TRUE ] [ 1 ] [ 2 ] IF",
            "nonTruthValue",
            "[ TRUE ] [ 1/1 ] [ 2/1 ]",
        ),
        ("TRUE [ 1 ] 2 IF", "notExecutable", "TRUE [ 1/1 ] 2/1"),
        ("FALSE 1 [ 2 ] IF", "notExecutable", "FALSE 1/1 [ 2/1 ]"),
    ] {
        assert_eq!(error_of(code).await, condition, "`{code}`");
        let mut interp = Interpreter::new();
        assert!(interp.execute(code).await.is_err());
        let shown: Vec<String> = interp.stack.iter().map(|v| v.to_string()).collect();
        assert_eq!(shown.join(" "), stack, "`{code}`");
    }
    let mut interp = Interpreter::new();
    assert!(interp.execute("[ 1 ] [ 2 ] IF").await.is_err());
    assert_eq!(interp.stack.len(), 2, "an underflow pops nothing");
}

#[tokio::test]
async fn a_vector_of_truths_points_to_select() {
    let mut interp = Interpreter::new();
    let error = interp
        .execute("[ TRUE FALSE ] [ 1 ] [ 2 ] IF")
        .await
        .unwrap_err();
    assert!(error.to_string().contains("use SELECT"), "{error}");
}

/// The blocks `IF` runs are written in the code that runs it, so `IF` nests
/// inside a block built from data, which a block-choosing phrase built from
/// `SELECT EXEC` could not (LANG.SOURCE.CODE).
#[tokio::test]
async fn written_branches_nest_inside_a_block_built_from_data() {
    assert_eq!(
        top("[ [ 'X' BIND X 2 GT [ 'big' ] [ 'small' ] IF ] ] 0 GET 'B' BIND [ 1 3 ] B MAP").await,
        "[ 'small' 'big' ]"
    );
    let mut interp = Interpreter::new();
    interp
        .execute("[ 'N' BIND N 0 LT [ N -1 MUL ] [ N ] IF ] 'ABS2' DEF")
        .await
        .unwrap();
    interp.execute("[ -3 4 ] [ ABS2 ] MAP").await.unwrap();
    assert_eq!(interp.stack.last().unwrap().to_string(), "[ 3/1 4/1 ]");
}

/// A branch is code `CONTRACT` reads: a Word that can leave the exact field
/// (`DIV`, whose quotient by zero is a point over zero) in either branch makes
/// the body leaving, and a body whose branches stay in it is closed.
#[tokio::test]
async fn both_branches_are_read_for_the_field() {
    assert!(top("[ [ 1 ] [ 0 DIV ] IF ] 'P' DEF 'P' CONTRACT")
        .await
        .contains("'leaving'"));
    assert!(top("[ [ 0 DIV ] [ 1 ] IF ] 'P' DEF 'P' CONTRACT")
        .await
        .contains("'leaving'"));
    assert!(top("[ [ 1 ADD ] [ 1 SUB ] IF ] 'P' DEF 'P' CONTRACT")
        .await
        .contains("'closed'"));
}

/// Branches that leave the stack the same depth give the body a fixed stack
/// effect, as Forth asks of `IF … ELSE … THEN`; branches that differ leave it
/// variable, as `EXEC`'s is.
#[tokio::test]
async fn equal_branches_give_a_fixed_stack_effect() {
    for (body, want) in [
        (
            "[ 'N' BIND N 0 LT [ N -1 MUL ] [ N ] IF ]",
            "[ [ 'any' ] [ 'any' ] 'closed' ]",
        ),
        (
            "[ [ ADD ] [ DROP ] IF ]",
            "[ [ 'any' 'any' 'any' ] [ 'any' ] 'closed' ]",
        ),
        (
            "[ [ ] [ DROP 1 ] IF ]",
            "[ [ 'any' 'any' ] [ 'any' ] 'closed' ]",
        ),
        ("[ [ ADD ] [ 1 ] IF ]", "[ 'variable' 'variable' 'closed' ]"),
    ] {
        let shown = top(&format!("{body} 'P' DEF 'P' CONTRACT")).await;
        assert!(
            shown.ends_with(&format!("{want} RECORD")),
            "{body}: {shown}"
        );
    }
}
