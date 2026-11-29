//! The decimal types `decS` (LANG.CONTRACT.TYPES): a number with at most S
//! digits after the point, so money is `dec2`. Scales join to the larger
//! under ADD and add under MUL; DIV answers `rat`.

use crate::agent::api::{check, compute};
use serde_json::Value as Json;

fn contract_decls(source: &str) -> Json {
    check(source).to_json()["contractDecls"].clone()
}

async fn run(source: &str) -> Json {
    compute(source, Default::default()).await.to_json()
}

#[test]
fn decimal_arithmetic_keeps_its_scale() {
    for source in [
        "#:contract TOTAL [dec2] [int] -> dec2\n[ MUL 0 [ ADD ] FOLD ] 'TOTAL' DEF",
        "#:contract TAX dec2 -> dec3\n[ 1.1 MUL ] 'TAX' DEF",
        "#:contract FEE dec2 -> dec2\n[ 0.5 ADD ] 'FEE' DEF",
        "#:contract SPLIT dec2 -> rat\n[ 3 DIV ] 'SPLIT' DEF",
        "#:contract WHOLE dec2 -> int\n[ FLOOR ] 'WHOLE' DEF",
        "#:contract WIDE int -> dec2\n[ 0 ADD ] 'WIDE' DEF",
        "#:contract AS-RAT [dec2] -> [rat]\n[ 0 ADD ] 'AS-RAT' DEF",
        "#:contract PROD [dec2] -> rat\n[ 1 [ MUL ] FOLD ] 'PROD' DEF",
        "#:contract CHEAP [dec2] -> [dec2]\n[ [ 9.99 LT ] FILTER ] 'CHEAP' DEF",
        "#:contract BILL table{item:str price:dec2 qty:int} -> [dec2]\n\
         [ 'T' BIND T 'price' GET T 'qty' GET MUL ] 'BILL' DEF",
    ] {
        let decls = contract_decls(source);
        assert_eq!(decls["outcome"], "value", "{source}: {decls}");
    }
}

#[test]
fn a_scale_the_body_exceeds_is_found_before_running() {
    for (source, says) in [
        ("#:contract TAX dec2 -> dec2\n[ 1.1 MUL ] 'TAX' DEF", "dec3"),
        (
            "#:contract SPLIT dec2 -> dec2\n[ 3 DIV ] 'SPLIT' DEF",
            "rat",
        ),
        (
            "#:contract NARROW dec2 -> int\n[ 0 ADD ] 'NARROW' DEF",
            "dec2",
        ),
        (
            "#:contract PROD [dec2] -> dec2\n[ 1 [ MUL ] FOLD ] 'PROD' DEF",
            "rat",
        ),
        (
            "#:contract THIRD dec2 -> dec2\n[ 1/3 ADD ] 'THIRD' DEF",
            "rat",
        ),
    ] {
        let decls = contract_decls(source);
        assert_eq!(decls["outcome"], "error", "{source}: {decls}");
        assert!(decls.to_string().contains(says), "{source}: {decls}");
    }
}

#[test]
fn a_decimal_type_names_its_digits() {
    for bad in ["dec0", "dec19", "decx"] {
        let source = format!("#:contract F {bad} -> int\n[ FLOOR ] 'F' DEF");
        let decls = contract_decls(&source).to_string();
        assert!(decls.contains("dec1` to `dec18"), "{bad}: {decls}");
    }
}

#[tokio::test]
async fn the_boundary_holds_a_decimal_to_its_digits_and_range() {
    let word = "#:contract TAX dec2 -> dec3\n[ 1.1 MUL ] 'TAX' DEF\n";
    let ok = run(&format!("{word}19.99 TAX")).await;
    let want = run("19.99 1.1 MUL").await;
    assert_eq!(ok["status"], "ok", "{ok}");
    assert_eq!(ok["stack"], want["stack"]);
    for given in ["19.999", "1/3", "92233720368547758"] {
        let out = run(&format!("{word}{given} TAX")).await;
        assert_eq!(out["error"]["category"], "typeViolation", "{given}: {out}");
    }
    let column =
        run("#:contract SUM [dec2] -> dec2\n[ 0 [ ADD ] FOLD ] 'SUM' DEF\n[ 1.25 2 0.5 ] SUM")
            .await;
    assert_eq!(column["status"], "ok", "{column}");
    let out_of_digits =
        run("#:contract SUM [dec2] -> dec2\n[ 0 [ ADD ] FOLD ] 'SUM' DEF\n[ 1.25 2 0.125 ] SUM")
            .await;
    assert_eq!(out_of_digits["error"]["category"], "typeViolation");
    assert!(
        out_of_digits.to_string().contains("lane 2")
            || out_of_digits.to_string().contains("element 2"),
        "{out_of_digits}"
    );
}
