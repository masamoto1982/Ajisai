//! The phase-one remediation of typed Ajisai (LANG.CONTRACT.TYPES): typed
//! `COLLECT` over a count written right there, the order and text Words'
//! rules, a typed body calling an untyped User Word, `SHAPE` of a Record, and
//! the name rule between bindings and Words (LANG.DICTIONARY.RESOLUTION).

use crate::agent::api::{check, compute};
use serde_json::Value as Json;

fn contract_decls(source: &str) -> Json {
    check(source).to_json()["contractDecls"].clone()
}

async fn run(source: &str) -> Json {
    compute(source, Default::default()).await.to_json()
}

#[test]
fn the_newly_typed_words_verify() {
    for source in [
        "#:contract ROW int str -> {p:int q:str}\n\
         [ 'P' BIND 'Q' BIND Q P 2 COLLECT 'X' BIND [ 'p' 'q' ] X RECORD ] 'ROW' DEF",
        "#:contract ROW2 int str -> {p:int q:str}\n\
         [ 'Q' BIND 'P' BIND [ 'p' 'q' ] P Q 2 COLLECT RECORD ] 'ROW2' DEF",
        "#:contract PAIR int int -> [int]\n[ 2 COLLECT ] 'PAIR' DEF",
        "#:contract RANKED [int] -> [int]\n[ 'V' BIND V V ORDER GET ] 'RANKED' DEF",
        "#:contract IDX [rat] -> [int]\n[ ORDER ] 'IDX' DEF",
        "#:contract SHOUT [str] -> [str]\n[ UPPER ] 'SHOUT' DEF",
        "#:contract LABEL [int] -> str\n[ STR ', ' 'X' BIND JOIN ] 'LABEL' DEF",
        "#:contract CELLS str -> [str]\n[ ',' TOKENIZE ] 'CELLS' DEF",
        "#:contract MONEY [rat] -> [str]\n[ 2 FORMAT ] 'MONEY' DEF",
        "#:contract AT str -> int\n[ 'x' SEARCH ] 'AT' DEF",
        "#:contract FLAT [[int]] -> [int] int\n[ 'V' BIND V FLATTEN V DEPTH ] 'FLAT' DEF",
        "#:contract GONE int -> bool\n[ NIL? ] 'GONE' DEF",
    ] {
        let decls = contract_decls(source);
        assert_eq!(decls["outcome"], "value", "{source}: {decls}");
    }
}

#[test]
fn collect_needs_its_count_written_right_there() {
    for (source, says) in [
        (
            "#:contract C int int int -> [int]\n[ COLLECT ] 'C' DEF",
            "count written right before",
        ),
        (
            "#:contract C int str -> [int]\n[ 2 COLLECT ] 'C' DEF",
            "do not join",
        ),
        (
            "#:contract C int -> [int]\n[ 2 COLLECT ] 'C' DEF",
            "too few values",
        ),
        (
            "#:contract C int str -> {p:str q:str}\n[ 2 COLLECT 'X' BIND [ 'p' 'q' ] X RECORD ] 'C' DEF",
            "declares {p:str q:str}",
        ),
    ] {
        let decls = contract_decls(source);
        assert_eq!(decls["outcome"], "error", "{source}: {decls}");
        assert!(decls.to_string().contains(says), "{source}: {decls}");
    }
}

#[test]
fn a_typed_word_walks_an_untyped_word_it_calls() {
    let fits = "[ 2 MUL ] 'TWICE' DEF\n\
                #:contract QUAD int -> int\n[ TWICE TWICE ] 'QUAD' DEF";
    assert_eq!(contract_decls(fits)["outcome"], "value");

    let through = "[ 'price' GET ] 'PRICE-OF' DEF\n\
                   #:contract P {price:[int]} -> [int]\n[ PRICE-OF ] 'P' DEF";
    assert_eq!(contract_decls(through)["outcome"], "value");

    let misfits = "[ 1/2 MUL ] 'HALF' DEF\n\
                   #:contract H int -> int\n[ HALF ] 'H' DEF";
    let decls = contract_decls(misfits);
    assert_eq!(decls["outcome"], "error", "{decls}");

    let untypable = "[ EXEC ] 'ASK' DEF\n\
                     #:contract A [int] -> int\n[ ASK ] 'A' DEF";
    let decls = contract_decls(untypable).to_string();
    assert!(decls.contains("ASK, walked with the types"), "{decls}");
}

#[tokio::test]
async fn a_typed_call_into_an_untyped_word_answers_as_untyped() {
    let body = "[ 2 MUL ] 'TWICE' DEF\n[ TWICE TWICE ] 'QUAD' DEF\n5 QUAD";
    let typed = run(&format!("#:contract QUAD int -> int\n{body}")).await;
    let untyped = run(body).await;
    assert_eq!(typed["status"], "ok", "{typed}");
    assert_eq!(typed["stack"], untyped["stack"]);
}

#[tokio::test]
async fn shape_of_a_record_is_a_record_of_shapes() {
    let out = run("[ 'a' 'b' ] [ [ 1 2 ] [ 3 ] ] RECORD SHAPE").await;
    let expected = run("[ 'a' 'b' ] [ [ 2 ] [ 1 ] ] RECORD").await;
    assert_eq!(out["status"], "ok", "{out}");
    assert_eq!(out["stack"], expected["stack"]);
}

#[tokio::test]
async fn a_word_may_not_take_a_name_another_word_binds() {
    for source in [
        "[ 'K' BIND K 1 ADD ] 'F' DEF\n[ 5 ] 'K' DEF",
        "[ 5 ] 'K' DEF\n[ 'K' BIND K 1 ADD ] 'F' DEF",
        "[ 5 ] 'K' DEF\n[ [ 'J' 'K' ] BIND J ] 'F' DEF",
    ] {
        let out = run(source).await;
        assert_eq!(out["error"]["category"], "nameConflict", "{source}: {out}");
    }
    let shared = run("[ 'K' BIND K ] 'F' DEF\n[ 'K' BIND K K ADD ] 'G' DEF\n3 G").await;
    assert_eq!(shared["status"], "ok", "{shared}");
    let a_value_not_a_name = run("[ 'hello' 'N' BIND N ] 'F' DEF\n[ 1 ] 'HELLO' DEF").await;
    assert_eq!(a_value_not_a_name["status"], "ok", "{a_value_not_a_name}");
}

#[test]
fn a_truth_mask_keeps_rows_in_a_typed_word() {
    let source = "#:contract PRICEY table{item:str price:int} -> table{item:str price:int}\n\
                  [ 'T' BIND T 'price' GET 100 GT 'M' BIND T [ M GET ] MAP ] 'PRICEY' DEF";
    let decls = contract_decls(source);
    assert_eq!(decls["outcome"], "value", "{decls}");
}

#[tokio::test]
async fn get_by_a_truth_mask_keeps_the_marked_elements() {
    for (source, expected) in [
        ("[ 10 20 30 ] [ TRUE FALSE TRUE ] GET", "[ 10 30 ]"),
        ("[ 10 20 30 ] [ TRUE NIL TRUE ] GET", "[ 10 30 ]"),
        ("[ 10 20 30 ] [ FALSE FALSE FALSE ] GET", "[ ]"),
        ("[ 10 20 30 ] [ NIL NIL NIL ] GET", "[ NIL NIL NIL ]"),
        ("[ TRUE FALSE ] [ 1 2 ] RECORD [ TRUE ] GET", "[ 1 ]"),
        (
            "[ 'p' 'q' ] [ [ 300 80 ] [ 4 1 ] ] RECORD 'T' BIND T 'p' GET 100 GT 'M' BIND T [ M GET ] MAP",
            "[ 'p' 'q' ] [ [ 300 ] [ 4 ] ] RECORD",
        ),
    ] {
        let out = run(source).await;
        let want = run(expected).await;
        assert_eq!(out["status"], "ok", "{source}: {out}");
        assert_eq!(out["stack"], want["stack"], "{source}");
    }
    let uneven = run("[ 10 20 ] [ TRUE FALSE TRUE ] GET").await;
    assert_eq!(uneven["error"]["category"], "shapeMismatch", "{uneven}");
}

/// Every Core Word of fixed arity can be written in a typed body
/// (LANG.CONTRACT.TYPES): a Word whose answer the data decides answers
/// `any`, and the numbers keep their types where the Word promises one.
#[test]
fn every_fixed_arity_word_has_a_type_rule() {
    for (source, verified) in [
        ("#:contract G int int -> int\n[ GCD ] 'G' DEF", true),
        ("#:contract P int int -> rat\n[ POW ] 'P' DEF", true),
        ("#:contract P int int -> int\n[ POW ] 'P' DEF", false),
        ("#:contract S int -> any\n[ SQRT ] 'S' DEF", true),
        ("#:contract S int -> rat\n[ SQRT ] 'S' DEF", false),
        ("#:contract R rat -> [int]\n[ RATIO ] 'R' DEF", true),
        ("#:contract N str -> rat\n[ NUM ] 'N' DEF", true),
        ("#:contract B [int] int -> int\n[ BSEARCH ] 'B' DEF", true),
        ("#:contract Z [[int]] -> [[int]]\n[ ZIP ] 'Z' DEF", true),
        ("#:contract H [int] -> [int]\n[ SHAPE ] 'H' DEF", true),
        ("#:contract E [int] -> str\n[ JSON-ENCODE ] 'E' DEF", true),
        ("#:contract D int -> str\n[ DIGEST ] 'D' DEF", true),
        ("#:contract C int int -> int\n[ RECONCILE ] 'C' DEF", true),
        ("#:contract T [str] -> any\n[ TALLY ] 'T' DEF", true),
        ("#:contract F [int] int -> any\n[ FILL ] 'F' DEF", true),
        ("#:contract O int ->\n[ PRINT ] 'O' DEF", true),
    ] {
        let decls = contract_decls(source);
        let expected = if verified { "value" } else { "error" };
        assert_eq!(decls["outcome"], expected, "{source}: {decls}");
    }
}

/// The stack words move types as they move values, so a typed body may
/// shuffle its operands (LANG.STACK.CONSUMPTION) and the check follows them.
#[test]
fn the_stack_words_carry_their_types() {
    for source in [
        "#:contract SQ int -> int\n[ DUP MUL ] 'SQ' DEF",
        "#:contract FLIP int str -> str int\n[ SWAP ] 'FLIP' DEF",
        "#:contract ONE str -> int\n[ DROP 1 ] 'ONE' DEF",
        "#:contract UNDER int str -> int str int\n[ OVER ] 'UNDER' DEF",
        "#:contract SPIN int str bool -> str bool int\n[ ROT ] 'SPIN' DEF",
        "#:contract SUMSQ [int] -> int\n[ [ DUP MUL ] MAP 0 [ ADD ] FOLD ] 'SUMSQ' DEF",
    ] {
        let decls = contract_decls(source);
        assert_eq!(decls["outcome"], "value", "{source}: {decls}");
    }
    for source in [
        "#:contract FLIP int str -> int str\n[ SWAP ] 'FLIP' DEF",
        "#:contract EMPTY -> int\n[ DUP ] 'EMPTY' DEF",
    ] {
        let decls = contract_decls(source);
        assert_ne!(decls["outcome"], "value", "{source}: {decls}");
    }
}
