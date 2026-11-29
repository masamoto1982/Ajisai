//! A step-limit refusal names the outermost walk it stopped
//! (LANG.MACHINE.LIMITS, `error::WalkAtLimit`), the same on every route.

use crate::interpreter::Interpreter;

async fn refusal(program: &str, limit: usize, fused: bool) -> String {
    let mut interp = Interpreter::new();
    interp.set_max_execution_steps(limit);
    interp.fused_block_enabled = fused;
    let err = interp
        .execute(program)
        .await
        .expect_err("the program must exceed the step limit");
    assert!(
        matches!(
            err,
            crate::error::AjisaiError::ExecutionLimitExceeded { .. }
        ),
        "{program}: {err}"
    );
    err.to_string()
}

#[tokio::test]
async fn a_walk_over_a_long_column_says_what_it_costs() {
    // `1 1000 RANGE` is two steps before `MAP`; the block is two Words.
    let program = "1 1000 RANGE [ 3 MUL 7 ADD ] MAP";
    for fused in [true, false] {
        assert_eq!(
            refusal(program, 1500, fused).await,
            "Execution step limit (1500) exceeded in MAP over 1000 elements, \
             which began after 2 steps; its block costs 2 steps per element, 2000 for the walk",
            "fused route {fused}"
        );
    }
}

#[tokio::test]
async fn the_second_walk_reports_the_steps_the_first_used() {
    let program = "1 1000 RANGE 'C' BIND C 0 [ ADD ] FOLD C 0 [ ADD ] FOLD";
    let message = refusal(program, 1800, true).await;
    assert!(
        message.contains("in FOLD over 1000 elements, which began after")
            && message.ends_with("its block costs 1 steps per element, 1000 for the walk"),
        "{message}"
    );
}

#[tokio::test]
async fn a_block_with_walks_inside_reports_no_one_cost() {
    let program = "1 50 RANGE [ 1 100 RANGE 0 [ ADD ] FOLD ADD ] MAP";
    let message = refusal(program, 2000, true).await;
    assert!(
        message.starts_with("Execution step limit (2000) exceeded in MAP over 50 elements")
            && !message.contains("per element"),
        "{message}"
    );
}

#[tokio::test]
async fn a_limit_outside_any_walk_says_only_the_limit() {
    assert_eq!(
        refusal(&format!("0 {}", "1 ADD ".repeat(20)), 10, true).await,
        "Execution step limit (10) exceeded"
    );
}

/// The refusal is still attributed to the Word that ran out of steps, inside
/// the walk, as before the walk was named.
#[tokio::test]
async fn the_refusal_keeps_its_attribution() {
    let mut interp = Interpreter::new();
    interp.set_max_execution_steps(1500);
    let err = interp
        .execute("1 1000 RANGE [ 3 MUL 7 ADD ] MAP")
        .await
        .expect_err("over the limit");
    assert!(
        err.to_string().contains("in MAP over 1000 elements"),
        "{err}"
    );
    let word = interp.failed_word_for(&err);
    assert!(matches!(word, Some("MUL" | "ADD")), "{word:?}");
}
