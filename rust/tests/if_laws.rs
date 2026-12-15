//! `IF` as the choice of a block followed by its run (executable laws,
//! LANG.SOURCE.CODE, LANG.VALUES.TRUTH).
//!
//! `truth [ P ] [ Q ] IF` runs exactly one of its branches where it stands:
//! with TRUE it is `[ P ] EXEC`, with FALSE or UNKNOWN `[ Q ] EXEC`, and so,
//! for a definite truth, `SELECT EXEC` of the same operands at top level,
//! where a chosen block may be built from data. The stack below the operands
//! is the branch's to read and write.
//!
//! Observation matches the conformance runner: whole-stack `Value::to_string`.

use ajisai_core::interpreter::Interpreter;
use proptest::prelude::*;

fn eval(src: &str) -> String {
    let rt = tokio::runtime::Builder::new_current_thread()
        .build()
        .expect("tokio current-thread runtime");
    rt.block_on(async {
        let mut interp = Interpreter::new();
        interp
            .execute(src)
            .await
            .unwrap_or_else(|e| panic!("program failed: {src:?}: {e}"));
        interp
            .get_stack()
            .iter()
            .map(|v| v.to_string())
            .collect::<Vec<_>>()
            .join(" ")
    })
}

/// Branch bodies that read up to two values below the operands and leave
/// any number: arithmetic, the stack words, literals and an empty branch.
const BRANCHES: &[&str] = &[
    "",
    "ADD",
    "SUB",
    "DROP",
    "DUP",
    "SWAP",
    "1 ADD",
    "'x'",
    "OVER MUL",
    "DROP DROP 7",
];

fn branch() -> impl Strategy<Value = &'static str> {
    prop::sample::select(BRANCHES)
}

proptest! {
    #[test]
    fn if_runs_the_branch_its_truth_chooses(
        a in -9i64..9, b in -9i64..9, p in branch(), q in branch(),
    ) {
        let below = format!("{a} {b}");
        prop_assert_eq!(
            eval(&format!("{below} TRUE [ {p} ] [ {q} ] IF")),
            eval(&format!("{below} [ {p} ] EXEC"))
        );
        prop_assert_eq!(
            eval(&format!("{below} FALSE [ {p} ] [ {q} ] IF")),
            eval(&format!("{below} [ {q} ] EXEC"))
        );
        // UNKNOWN takes the second branch, as FALSE does.
        prop_assert_eq!(
            eval(&format!("{below} NIL [ {p} ] [ {q} ] IF")),
            eval(&format!("{below} FALSE [ {p} ] [ {q} ] IF"))
        );
    }

    #[test]
    fn for_a_definite_truth_if_is_select_then_exec(
        a in -9i64..9, b in -9i64..9, t in any::<bool>(), p in branch(), q in branch(),
    ) {
        let truth = if t { "TRUE" } else { "FALSE" };
        prop_assert_eq!(
            eval(&format!("{a} {b} {truth} [ {p} ] [ {q} ] IF")),
            eval(&format!("{a} {b} {truth} [ {p} ] [ {q} ] SELECT EXEC"))
        );
    }
}
