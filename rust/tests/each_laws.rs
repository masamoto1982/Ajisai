//! `EACH` as repeated `EXEC` over a collection (executable laws,
//! LANG.COLLECTIONS.HIGHER, LANG.SOURCE.FRAME).
//!
//! `v [ B ] EACH` is the program that pushes each element of `v` and runs
//! `B` after it, in order; so over `CONCAT` it is two walks one after the
//! other, over an empty collection it is nothing, and with a body that
//! takes an accumulator and an element and leaves one value it is `FOLD`.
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

/// Bodies that take an accumulator and an element and leave one value.
const FOLDING: &[&str] = &["ADD", "MUL", "SUB", "MAX", "SWAP DROP", "DROP", "2 MUL ADD"];

fn vector(items: &[i64]) -> String {
    let inner: Vec<String> = items.iter().map(i64::to_string).collect();
    format!("[ {} ]", inner.join(" "))
}

proptest! {
    #[test]
    fn each_is_exec_after_every_element(
        items in prop::collection::vec(-9i64..9, 0..6),
        body in prop::sample::select(FOLDING),
        seed in -9i64..9,
    ) {
        let unrolled: String = items.iter().map(|x| format!(" {x} [ {body} ] EXEC")).collect();
        prop_assert_eq!(
            eval(&format!("{seed} {} [ {body} ] EACH", vector(&items))),
            eval(&format!("{seed}{unrolled}"))
        );
    }

    #[test]
    fn a_folding_body_is_fold(
        items in prop::collection::vec(-9i64..9, 0..6),
        body in prop::sample::select(FOLDING),
        seed in -9i64..9,
    ) {
        let v = vector(&items);
        prop_assert_eq!(
            eval(&format!("{seed} {v} [ {body} ] EACH")),
            eval(&format!("{v} {seed} [ {body} ] FOLD"))
        );
    }

    #[test]
    fn each_over_concat_is_two_walks(
        a in prop::collection::vec(-9i64..9, 0..4),
        b in prop::collection::vec(-9i64..9, 0..4),
        body in prop::sample::select(FOLDING),
    ) {
        let (va, vb) = (vector(&a), vector(&b));
        prop_assert_eq!(
            eval(&format!("1 {va} {vb} CONCAT [ {body} ] EACH")),
            eval(&format!("1 {va} [ {body} ] EACH {vb} [ {body} ] EACH"))
        );
    }
}
