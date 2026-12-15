//! The stack words as permutations of the stack (executable laws,
//! LANG.STACK.CONSUMPTION).
//!
//! `DUP` `DROP` `SWAP` `OVER` `ROT` read no value, so each is a fixed
//! rearrangement of the top of the stack, and the laws between them are the
//! laws of those rearrangements: `SWAP` and `DUP DROP` undo themselves, three
//! `ROT`s are none, and each word means what the same reading through `BIND`
//! means — the naming it replaces.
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

fn assert_law(name: &str, lhs: &str, rhs: &str) {
    let l = eval(lhs);
    let r = eval(rhs);
    assert_eq!(
        l, r,
        "law `{name}` broken:\n  {lhs:?} => {l}\n  {rhs:?} => {r}"
    );
}

/// Values of every domain a stack word may carry: numbers, the two points
/// over zero, an irrational, text, truth, a NIL with its reason, a Vector and
/// a Record.
fn operand() -> impl Strategy<Value = String> {
    prop_oneof![
        (-50i64..=50).prop_map(|n| n.to_string()),
        Just("1/3".to_string()),
        Just("1/0".to_string()),
        Just("0/0".to_string()),
        Just("2 SQRT".to_string()),
        Just("'a'".to_string()),
        Just("TRUE".to_string()),
        Just("-1 SQRT".to_string()),
        Just("[ 1 [ 2 ] ]".to_string()),
        Just("[ 'k' ] [ 7 ] RECORD".to_string()),
    ]
}

proptest! {
    #[test]
    fn each_word_is_its_bind_reading(a in operand(), b in operand(), c in operand()) {
        assert_law("DUP", &format!("{a} DUP"), &format!("{a} 'A' BIND A A"));
        assert_law("DROP", &format!("{a} {b} DROP"), &a.to_string());
        assert_law("SWAP", &format!("{a} {b} SWAP"), &format!("{a} {b} 'B' BIND 'A' BIND B A"));
        assert_law("OVER", &format!("{a} {b} OVER"), &format!("{a} {b} 'B' BIND 'A' BIND A B A"));
        assert_law(
            "ROT",
            &format!("{a} {b} {c} ROT"),
            &format!("{a} {b} {c} 'C' BIND 'B' BIND 'A' BIND B C A"),
        );
    }

    #[test]
    fn the_permutations_compose_as_permutations(a in operand(), b in operand(), c in operand()) {
        let abc = format!("{a} {b} {c}");
        assert_law("SWAP SWAP = id", &format!("{abc} SWAP SWAP"), &abc);
        assert_law("DUP DROP = id", &format!("{abc} DUP DROP"), &abc);
        assert_law("ROT ROT ROT = id", &format!("{abc} ROT ROT ROT"), &abc);
        assert_law("OVER DROP = id", &format!("{abc} OVER DROP"), &abc);
        assert_law("OVER = SWAP DUP ROT SWAP", &format!("{abc} OVER"), &format!("{abc} SWAP DUP ROT SWAP"));
    }
}
