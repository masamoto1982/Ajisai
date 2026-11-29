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

/// A misfit says whether the number has too many digits after the point or
/// is too large for 64 bits, and gives the range the type holds.
#[tokio::test]
async fn a_misfit_says_whether_digits_or_range() {
    let word = "#:contract ID dec18 -> dec18\n[ 0 ADD ] 'ID' DEF\n";
    let message = |out: &Json| out["message"].as_str().unwrap_or("").to_string();
    let range = message(&run(&format!("{word}10 ID")).await);
    assert!(
        range.contains(
            "10/1 is not dec18; dec18 holds -9.223372036854775808 to 9.223372036854775807"
        ),
        "{range}"
    );
    let digits = message(&run(&format!("{word}1/3 ID")).await);
    assert!(
        digits.contains("1/3 is not dec18; it needs more than 18 digits after the point"),
        "{digits}"
    );
    let money = "#:contract M dec2 -> dec2\n[ 0 ADD ] 'M' DEF\n";
    let lane = message(&run(&format!("{money}[ 1.25 0.125 ] [ M ] MAP")).await);
    assert!(
        lane.contains("it needs more than 2 digits after the point"),
        "{lane}"
    );
    let whole = "#:contract W int -> int\n[ 0 ADD ] 'W' DEF\n";
    let half = message(&run(&format!("{whole}1/2 W")).await);
    assert!(
        half.contains("1/2 is not int; it has a fraction part"),
        "{half}"
    );
    let column = "#:contract S [dec2] -> dec2\n[ 0 [ ADD ] FOLD ] 'S' DEF\n";
    let lane = message(&run(&format!("{column}[ 1.25 92233720368547758.08 ] S")).await);
    assert!(
        lane.contains("lane 1:")
            && lane.contains("dec2 holds -92233720368547758.08 to 92233720368547758.07"),
        "{lane}"
    );
}
