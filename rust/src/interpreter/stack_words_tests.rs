//! Behavioral probes for the stack words `DUP` `DROP` `SWAP` `OVER` `ROT`
//! (LANG.STACK.CONSUMPTION): Forth's meanings, every value carried rather
//! than read, and a refusal that leaves the stack as it was.

use crate::interpreter::Interpreter;
use crate::test_support::{error_of, top};

#[tokio::test]
async fn each_stack_word_has_forths_meaning() {
    for (code, want) in [
        ("3 DUP", "3/1 3/1"),
        ("3 DUP MUL", "9/1"),
        ("1 2 DROP", "1/1"),
        ("1 2 SWAP", "2/1 1/1"),
        ("1 2 SWAP SUB", "1/1"),
        ("1 2 OVER", "1/1 2/1 1/1"),
        ("1 2 3 ROT", "2/1 3/1 1/1"),
        ("1 2 3 ROT ROT ROT", "1/1 2/1 3/1"),
        ("[ 1 2 ] DUP CONCAT", "[ 1/1 2/1 1/1 2/1 ]"),
        ("'a' TRUE SWAP", "TRUE 'a'"),
    ] {
        assert_eq!(top(code).await, want, "`{code}`");
    }
}

/// A NIL is an element here, carried with its reason (LANG.FAILURE.PASSTHROUGH):
/// no stack word turns it into anything else or drops its reason.
#[tokio::test]
async fn a_nil_is_carried_with_its_reason() {
    for code in [
        "-1 SQRT DUP SWAP DROP NIL-REASON",
        "-1 SQRT 1 OVER NIL-REASON",
        "-1 SQRT 1 2 ROT NIL-REASON",
    ] {
        assert_eq!(
            top(code).await.rsplit(' ').next(),
            Some("'domainMiss'"),
            "`{code}`"
        );
    }
}

/// Too few values is a malformed program, and the stack is left untouched.
#[tokio::test]
async fn too_few_values_refuse_and_leave_the_stack() {
    for (code, depth) in [
        ("DUP", 0),
        ("DROP", 0),
        ("1 SWAP", 1),
        ("1 OVER", 1),
        ("1 2 ROT", 2),
    ] {
        assert_eq!(error_of(code).await, "stackUnderflow", "`{code}`");
        let mut interp = Interpreter::new();
        assert!(interp.execute(code).await.is_err());
        assert_eq!(interp.get_stack().len(), depth, "`{code}` left the stack");
    }
}

/// A stack word inside a walked block sees only that block's frame
/// (LANG.SOURCE.FRAME): `DUP` there copies the element, not anything beneath.
#[tokio::test]
async fn a_stack_word_in_a_walked_block_stays_in_its_frame() {
    for (code, want) in [
        ("[ 1 2 3 ] [ DUP MUL ] MAP", "[ 1/1 4/1 9/1 ]"),
        ("[ 1 2 3 ] 0 [ SWAP SUB ] FOLD", "2/1"),
        ("[ 1 2 3 ] [ 2 OVER GT SWAP DROP ] FILTER", "[ 1/1 ]"),
    ] {
        assert_eq!(top(code).await, want, "`{code}`");
    }
}
