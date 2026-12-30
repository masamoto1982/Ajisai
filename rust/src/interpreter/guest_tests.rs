//! Ajisai as Rikyu Builder's guest language: reading, evaluating and renaming
//! formulas, and the values that cross.

use std::collections::HashMap;

use crate::agent::block_on;
use crate::interpreter::guest::{rename_in_formula, FormulaRead, Library};
use crate::interpreter::guest_value::{from_guest, references_from, result_of, to_guest};
use crate::interpreter::Interpreter;
use crate::types::Value;
use serde_json::json;

fn session(source: &str) -> Interpreter {
    let mut interp = Interpreter::new();
    block_on(interp.execute(source)).unwrap();
    interp
}

fn evaluate(interp: &Interpreter, text: &str, values: &[(&str, Value)]) -> Result<Value, String> {
    let references: HashMap<String, Value> = values
        .iter()
        .map(|(name, value)| (name.to_uppercase(), value.clone()))
        .collect();
    let mut scratch = interp.scratch();
    Interpreter::evaluate_formula(&mut scratch, text, &references)
}

#[test]
fn a_formula_refers_to_the_names_no_word_defines() {
    let interp = session("[ 2 MUL ] 'DOUBLE' DEF");
    assert_eq!(
        interp.read_formula("price qty MUL DOUBLE Price").unwrap(),
        FormulaRead {
            names: vec!["price".to_string(), "qty".to_string()],
            bound: vec![],
            plain: false,
        }
    );
    assert_eq!(
        interp.read_formula("Sheet1.price 2 MUL").unwrap().names,
        vec!["Sheet1.price".to_string()]
    );
}

#[test]
fn a_name_the_formula_binds_is_its_own() {
    // V-01: `exact` bound in the formula is no reference, though a shape has the name.
    let interp = Interpreter::new();
    let read = interp
        .read_formula("5 'exact' BIND exact exact ADD")
        .unwrap();
    assert_eq!(read.names, Vec::<String>::new());
    assert_eq!(read.bound, vec!["exact".to_string()]);
    assert!(!read.plain);
    let read = interp
        .read_formula("linedata ENTRIES [ 'K' 'V' ] BIND V 0 [ ADD ] FOLD 'N' BIND 0 N RANGE n")
        .unwrap();
    // `n` is `N` written otherwise: names ignore case, so it is the formula's own too.
    assert_eq!(read.names, vec!["linedata".to_string()]);
    assert_eq!(
        read.bound,
        vec!["K".to_string(), "V".to_string(), "N".to_string()]
    );
    // Bound inside a block, the name is still the formula's own.
    let read = interp.read_formula("xs [ 'X' BIND X X MUL ] MAP").unwrap();
    assert_eq!(read.names, vec!["xs".to_string()]);
    // A name made by computation cannot be read, so it stays a reference.
    let read = interp.read_formula("5 'N' 'M' CONCAT BIND NM").unwrap();
    assert_eq!(read.names, vec!["NM".to_string()]);
}

#[test]
fn a_bound_name_takes_no_shape_value() {
    // The engine is not handed the shape's value; if it were, the binding still wins.
    let interp = Interpreter::new();
    assert_eq!(
        evaluate(
            &interp,
            "5 'exact' BIND exact exact ADD",
            &[("exact", Value::from_int(925))]
        )
        .unwrap(),
        Value::from_int(10)
    );
}

#[test]
fn words_that_name_nothing_are_plain() {
    let interp = Interpreter::new();
    assert!(interp.read_formula("Unit price").unwrap().plain);
    assert!(interp.read_formula("合計").unwrap().plain);
    assert!(!interp.read_formula("price 2 MUL").unwrap().plain);
    assert!(!interp.read_formula("'tea'").unwrap().plain);
    assert!(!interp.read_formula("").unwrap().plain);
}

#[test]
fn a_reference_is_its_value_wherever_it_is_written() {
    let interp = Interpreter::new();
    let values = [("price", Value::from_int(120)), ("qty", Value::from_int(3))];
    assert_eq!(
        evaluate(&interp, "price qty MUL", &values).unwrap(),
        Value::from_int(360)
    );
    assert_eq!(
        evaluate(&interp, "[ price qty ]", &values).unwrap(),
        Value::from_vector(vec![Value::from_int(120), Value::from_int(3)])
    );
    assert_eq!(
        evaluate(&interp, "[ 1 2 ] [ PRICE ADD ] MAP", &values).unwrap(),
        Value::from_vector(vec![Value::from_int(121), Value::from_int(122)])
    );
}

#[test]
fn a_formula_calls_the_sessions_words_and_leaves_the_session_alone() {
    let mut interp = session("[ 3 MUL ] 'TRIPLE' DEF 7");
    let usage = interp.resource_usage();
    assert_eq!(
        evaluate(&interp, "5 TRIPLE", &[]).unwrap(),
        Value::from_int(15)
    );
    assert_eq!(interp.get_stack().len(), 1);
    assert_eq!(interp.resource_usage(), usage);
    block_on(interp.execute("DROP")).ok();
}

#[test]
fn a_formula_holds_one_value() {
    let interp = Interpreter::new();
    assert_eq!(evaluate(&interp, "", &[]).unwrap(), Value::nil());
    assert_eq!(
        evaluate(&interp, "1 2", &[]).unwrap_err(),
        "A shape holds one value; this formula leaves 2"
    );
    assert_eq!(
        evaluate(&interp, "[ 1 ] 'X' DEF", &[]).unwrap_err(),
        "A formula cannot change the dictionary"
    );
    assert!(evaluate(&interp, "nothing", &[]).is_err());
}

#[test]
fn a_name_a_word_has_is_reserved() {
    let interp = session("[ 2 MUL ] 'DOUBLE' DEF");
    assert!(interp.is_reserved_name("MUL"));
    assert!(interp.is_reserved_name("double"));
    assert!(interp.is_reserved_name("true"));
    assert!(interp.is_reserved_name("two words"));
    assert!(interp.is_reserved_name("'quoted'"));
    assert!(!interp.is_reserved_name("price"));
}

fn renamed(text: &str, pairs: &[(&str, &str)]) -> String {
    let replacements: HashMap<String, String> = pairs
        .iter()
        .map(|(from, to)| (from.to_string(), to.to_string()))
        .collect();
    rename_in_formula(text, &replacements)
}

#[test]
fn renaming_rewrites_the_references_named_but_not_quoted_text() {
    assert_eq!(
        renamed("price qty MUL 'price'", &[("PRICE", "cost")]),
        "cost qty MUL 'price'"
    );
    // Only the reference named: Sheet1's price, not Sheet2's, nor the bare one.
    assert_eq!(
        renamed(
            "Sheet1.price  2\nMUL Sheet2.price price",
            &[("SHEET1.PRICE", "Sheet1.cost")]
        ),
        "Sheet1.cost  2\nMUL Sheet2.price price"
    );
    assert_eq!(
        renamed(
            "Sheet1.price SHEET1.qty",
            &[("sheet1.price", "Data.price"), ("SHEET1.QTY", "Data.qty")]
        ),
        "Data.price Data.qty"
    );
    assert_eq!(
        renamed("合計 価格 ADD", &[("価格", "値段")]),
        "合計 値段 ADD"
    );
    assert_eq!(renamed("'unclosed", &[("x", "y")]), "'unclosed");
}

#[test]
fn numbers_cross_as_numerator_and_denominator() {
    let third = session("1 3 DIV").get_stack()[0].clone();
    assert_eq!(to_guest(&third), json!({ "t": "num", "n": "1", "d": "3" }));
    let point = session("1 0 DIV").get_stack()[0].clone();
    assert_eq!(to_guest(&point), json!({ "t": "num", "n": "1", "d": "0" }));
}

#[test]
fn an_irrational_crosses_with_its_leading_digits_cut() {
    let root = session("2 SQRT").get_stack()[0].clone();
    assert_eq!(
        to_guest(&root),
        json!({ "t": "real", "sign": "", "exponent": 0, "digits": "14142135623730950" })
    );
    let small = session("2 SQRT -1000 DIV").get_stack()[0].clone();
    assert_eq!(
        to_guest(&small),
        json!({ "t": "real", "sign": "-", "exponent": -3, "digits": "14142135623730950" })
    );
}

#[test]
fn a_value_ajisai_made_comes_back_whole() {
    let root = session("2 SQRT").get_stack()[0].clone();
    let crossed = result_of(&root);
    assert_eq!(crossed["exact"], json!(root.to_string()));
    assert_eq!(from_guest(&crossed).unwrap(), root);
}

#[test]
fn values_another_language_made_are_read_as_they_say() {
    let read = |json: serde_json::Value| from_guest(&json).unwrap();
    assert_eq!(
        read(json!({ "t": "float", "v": 0.5 })),
        session("1 2 DIV").get_stack()[0]
    );
    assert_eq!(
        read(json!({ "t": "float", "v": 0.1 })),
        session("3602879701896397 36028797018963968 DIV").get_stack()[0]
    );
    assert_eq!(
        read(json!({ "t": "str", "v": "tea" })),
        Value::from_string("tea")
    );
    assert_eq!(
        read(json!({ "t": "bool", "v": true })),
        Value::from_bool(true)
    );
    assert_eq!(read(json!({ "t": "nil" })), Value::nil());
    assert_eq!(
        read(json!({ "t": "list", "items": [{ "t": "num", "n": "1", "d": "1" }] })),
        Value::from_vector(vec![Value::from_int(1)])
    );
    let record = read(
        json!({ "t": "record", "entries": [[{ "t": "str", "v": "k" }, { "t": "num", "n": "3", "d": "1" }]] }),
    );
    assert_eq!(record, session("[ 'k' ] [ 3 ] RECORD").get_stack()[0]);
    assert!(from_guest(&json!({ "t": "real", "digits": "1" })).is_err());
}

#[test]
fn references_are_read_by_name_ignoring_case() {
    let references =
        references_from(r#"{ "price": { "t": "num", "n": "120", "d": "1" } }"#).unwrap();
    assert_eq!(
        references,
        vec![("PRICE".to_string(), Value::from_int(120))]
    );
    assert!(references_from("[]").is_err());
}

#[test]
fn an_unknown_word_is_named_as_the_formula_writes_it() {
    let interp = session("");
    let message = evaluate(&interp, "Sheet2.cost 2 MUL", &[]).unwrap_err();
    assert!(
        message.starts_with("Unknown word: Sheet2.cost"),
        "{message}"
    );
    let message = evaluate(&interp, "price qty MUL", &[("qty", Value::from_int(3))]).unwrap_err();
    assert!(message.starts_with("Unknown word: price"), "{message}");
}

fn library_evaluate(library: &Library, text: &str) -> Result<Value, String> {
    let mut scratch = library.words().scratch();
    Interpreter::evaluate_formula_in(&mut scratch, text, &HashMap::new(), Some(library))
}

#[test]
fn shared_code_defines_the_words_formulas_call() {
    let session = Interpreter::new();
    let library = Library::load(
        "",
        "[ 2 MUL ] 'TWICE' DEF\n[ [ 1 2 ] ] 'PAIR' DEF",
        &session,
    )
    .unwrap();
    assert_eq!(
        library_evaluate(&library, "21 TWICE").unwrap(),
        Value::from_int(42)
    );
    assert!(library.words().is_reserved_name("twice"));
    assert!(!library.words().is_reserved_name("price"));
    assert_eq!(
        library.words().read_formula("PAIR price").unwrap().names,
        vec!["price".to_string()]
    );
}

#[test]
fn a_formula_does_not_see_the_session_words() {
    let session = session("[ 3 MUL ] 'THRICE' DEF");
    let library = Library::load("", "", &session).unwrap();
    assert!(library_evaluate(&library, "2 THRICE")
        .unwrap_err()
        .contains("THRICE"));
}

#[test]
fn shared_code_that_fails_names_its_line() {
    let session = Interpreter::new();
    let error = Library::load("", "[ 2 MUL ] 'TWICE' DEF\n\n1 NOSUCH", &session)
        .err()
        .unwrap();
    assert!(error.starts_with("Shared code line 3:"), "{error}");
}

#[test]
fn shared_code_that_leaves_values_is_refused() {
    let session = Interpreter::new();
    let error = Library::load("", "1 2", &session).err().unwrap();
    assert_eq!(
        error,
        "Shared code defines Words and leaves nothing; it leaves 2 values"
    );
}

#[test]
fn a_failure_inside_a_shared_word_names_where_it_is_defined() {
    let session = Interpreter::new();
    let library = Library::load(
        "",
        "[ 2 MUL ] 'TWICE' DEF\n\n[ 'x' GET ]\n  'FIELD' DEF\n[ FIELD TWICE ] 'OUTER' DEF",
        &session,
    )
    .unwrap();
    let error = library_evaluate(&library, "[ 1 2 ] OUTER").unwrap_err();
    assert!(error.starts_with("Shared code line 3 (FIELD):"), "{error}");
}

#[test]
fn the_hosts_words_come_before_the_shared_code_and_are_reserved() {
    let host = "[ OVER NIL? ROT ROT SWAP SELECT ] 'COALESCE' DEF";
    let library = Library::load(host, "[ 2 MUL ] 'TWICE' DEF", &Interpreter::new()).unwrap();
    assert_eq!(
        library_evaluate(&library, "NIL 2 COALESCE TWICE").unwrap(),
        Value::from_int(4)
    );
    assert!(library.words().is_reserved_name("coalesce"));
    // Ajisai has no host's Words of its own.
    assert!(!Library::empty().words().is_reserved_name("coalesce"));
    // A failure inside a host's Word is not laid at the shared code's door.
    let error = library_evaluate(&library, "NIL COALESCE").unwrap_err();
    assert!(!error.starts_with("Shared code"), "{error}");
}

#[test]
fn host_words_that_fail_are_named_as_the_hosts() {
    let error = Library::load("1 NOSUCH", "", &Interpreter::new())
        .err()
        .unwrap();
    assert!(error.starts_with("The host's Words:"), "{error}");
    let error = Library::host("1", &Interpreter::new()).err().unwrap();
    assert_eq!(error, "The host's Words define Words and leave nothing");
}

/// S-01: a value crosses to another Shape as itself, whatever its lanes hold.
#[test]
fn a_list_of_truths_reaches_another_shape_as_written() {
    let interp = Interpreter::new();
    for text in [
        "[ TRUE FALSE ]",
        "[ TRUE ]",
        "[ ]",
        "[ [ TRUE FALSE ] [ FALSE TRUE ] ]",
        "[ TRUE NIL FALSE ]",
        "[ 1 NIL 2 ]",
    ] {
        let written = evaluate(&interp, text, &[]).unwrap();
        let crossed = from_guest(&result_of(&written)).unwrap();
        assert_eq!(crossed, written, "{text}");
        assert_eq!(crossed.to_string(), written.to_string(), "{text}");
    }
}

#[test]
fn another_shape_computes_on_a_list_of_truths() {
    let interp = Interpreter::new();
    let crossed =
        |text: &str| from_guest(&result_of(&evaluate(&interp, text, &[]).unwrap())).unwrap();
    for (written, formula) in [
        ("[ TRUE FALSE ]", "early LENGTH"),
        ("[ TRUE FALSE ]", "early 0 GET"),
        ("[ TRUE FALSE ]", "[ 'a' 'b' ] early GET"),
        ("[ TRUE FALSE ]", "early [ 1 2 ] [ 3 4 ] SELECT"),
        ("[ [ TRUE FALSE ] [ FALSE TRUE ] ]", "early 1 GET"),
        ("[ TRUE NIL FALSE ]", "early 1 GET NIL?"),
    ] {
        let read = evaluate(&interp, formula, &[("early", crossed(written))]).unwrap();
        let inline = evaluate(&interp, &formula.replace("early", written), &[]).unwrap();
        assert_eq!(read, inline, "{formula} over {written}");
    }
    let read = |formula: &str| {
        evaluate(&interp, formula, &[("early", crossed("[ TRUE FALSE ]"))])
            .unwrap()
            .to_string()
    };
    assert_eq!(read("early LENGTH"), "2/1");
    assert_eq!(read("early 0 GET"), "TRUE");
}

#[test]
fn a_value_that_cannot_cross_names_its_shape() {
    let error = crate::interpreter::guest_value::references_from(
        r#"{"early":{"t":"list","own":"[{\"t\":\"Tensor\",\"nums\":[],\"dens\":[],\"dshape\":[2],\"pure_int\":false,\"shape\":[2]}]"}}"#,
    )
    .unwrap_err();
    assert!(error.contains("early"), "{error}");
}

#[test]
fn a_value_kept_by_number_crosses_again_as_its_number() {
    // V-05: a large value is read from JSON once, then passed by the number it is kept by.
    use crate::interpreter::guest_value::{
        held_result_of, references_held, worth_holding, HeldValues,
    };
    let mut held = HeldValues::default();
    let sent = r#"{ "xs": { "t": "list", "items": [ { "t": "num", "n": "1", "d": "1" }, { "t": "num", "n": "2", "d": "1" } ], "keep": true }, "k": { "t": "num", "n": "3", "d": "1" } }"#;
    let (references, took) = references_held(sent, &mut held).unwrap();
    assert_eq!(references.len(), 2);
    assert_eq!(took.len(), 1);
    assert_eq!(took[0].0, "xs");
    assert_eq!(held.len(), 1);
    let id = took[0].1;
    let again = format!(r#"{{ "xs": {{ "held": {id} }} }}"#);
    let (references, took) = references_held(&again, &mut held).unwrap();
    assert!(took.is_empty());
    assert_eq!(references[0].0, "XS");
    assert_eq!(references[0].1, held.get(id).unwrap().clone());
    held.release(id);
    assert!(held.is_empty());
    assert!(references_held(&again, &mut held)
        .unwrap_err()
        .contains("no longer kept"));
    let list = held_result_of(&references[0].1, 9);
    assert_eq!(list["held"], 9);
    assert!(list.get("own").is_none());
    assert!(worth_holding(&references[0].1));
    assert!(!worth_holding(&Value::from_int(3)));
}

#[test]
fn a_rectangular_list_of_small_integers_crosses_as_its_shape_and_numbers() {
    // A-3: a board of integers crosses as shape and numbers; anything else as items.
    use crate::interpreter::guest_value::{from_guest, held_result_of, integer_grid};
    let num = |n: &str, d: &str| serde_json::json!({ "t": "num", "n": n, "d": d });
    let list = |items: Vec<serde_json::Value>| serde_json::json!({ "t": "list", "items": items });
    let value = |json: serde_json::Value| from_guest(&json).unwrap();
    let board = value(list(vec![
        list(vec![
            num("0", "1"),
            num("-7", "1"),
            num("9007199254740991", "1"),
        ]),
        list(vec![num("1", "1"), num("2", "1"), num("3", "1")]),
    ]));
    assert_eq!(
        integer_grid(&board),
        Some((vec![2, 3], vec![0, -7, 9_007_199_254_740_991, 1, 2, 3]))
    );
    let crossed = held_result_of(&board, 4);
    assert_eq!(crossed["t"], "list");
    assert_eq!(crossed["shape"], serde_json::json!([2, 3]));
    assert_eq!(crossed["ints"][1], -7);
    assert_eq!(crossed["held"], 4);
    assert!(crossed.get("items").is_none());
    let flat = value(list(vec![num("5", "1"), num("6", "1")]));
    assert_eq!(integer_grid(&flat), Some((vec![2], vec![5, 6])));
    // A fraction, 1/0 and 0/0 cross as numerators over denominators.
    for (fractions, nums, dens) in [
        (list(vec![num("1", "2"), num("-3", "4")]), [1, -3], [2, 4]),
        (list(vec![num("1", "0"), num("0", "0")]), [1, 0], [0, 0]),
    ] {
        let fractions = value(fractions);
        assert_eq!(integer_grid(&fractions), None, "{fractions}");
        let crossed = held_result_of(&fractions, 2);
        assert!(crossed.get("items").is_none(), "{fractions}");
        assert_eq!(crossed["shape"], serde_json::json!([2]));
        assert_eq!(crossed["nums"], serde_json::json!(nums));
        assert_eq!(crossed["dens"], serde_json::json!(dens));
    }
    // Each of these keeps its items: a number past 2^53 - 1, ragged rows, a
    // number beside a List, an empty List, and a Boolean.
    for other in [
        list(vec![num("9007199254740992", "1")]),
        list(vec![num("1", "9007199254740992")]),
        list(vec![
            list(vec![num("1", "1")]),
            list(vec![num("1", "1"), num("2", "1")]),
        ]),
        list(vec![num("1", "1"), list(vec![num("2", "1")])]),
        list(vec![list(vec![num("2", "1")]), num("1", "1")]),
        list(vec![]),
        list(vec![list(vec![])]),
        list(vec![serde_json::json!({ "t": "bool", "v": true })]),
    ] {
        let other = value(other);
        assert_eq!(integer_grid(&other), None, "{other}");
        assert!(held_result_of(&other, 1).get("items").is_some());
    }
}

#[test]
fn numbers_sent_from_another_language_are_read_into_a_dense_column() {
    // A List of numbers a Lua sheet made is read straight into columns, reduced
    // as `Fraction::new` reduces, with the same value as one built lane by lane.
    use crate::interpreter::guest_value::from_guest;
    use crate::types::ValueData;
    let num = |n: &str, d: &str| serde_json::json!({ "t": "num", "n": n, "d": d });
    let list = |items: Vec<serde_json::Value>| serde_json::json!({ "t": "list", "items": items });
    let sent = from_guest(&list(vec![
        num("2", "4"),
        num("-6", "-3"),
        num("5", "0"),
        num("0", "7"),
        num("123456789012345678901234567890", "1"),
    ]))
    .unwrap();
    assert_eq!(
        sent.to_string(),
        "[ 1/2 2/1 1/0 0/1 123456789012345678901234567890/1 ]"
    );
    let small = from_guest(&list(vec![num("2", "4"), num("-6", "-3"), num("5", "0")])).unwrap();
    assert!(matches!(small.data, ValueData::Tensor { .. }));
    assert_eq!(small.to_string(), "[ 1/2 2/1 1/0 ]");
    let rows = from_guest(&list(vec![
        list(vec![num("1", "1"), num("2", "1")]),
        list(vec![num("3", "1"), num("4", "1")]),
    ]))
    .unwrap();
    assert!(matches!(&rows.data, ValueData::Tensor { shape, .. } if shape.len() == 2));
}

#[test]
fn a_list_sent_packed_is_the_list_its_items_would_be() {
    // The Ajisai adapter sends a List of numbers as numerators over
    // denominators, and a List of Strings as the Strings: the same Lists.
    use crate::interpreter::guest_value::from_guest;
    let packed = |json: serde_json::Value| from_guest(&json).unwrap().to_string();
    assert_eq!(
        packed(
            serde_json::json!({ "t": "list", "nums": ["2", "-6", "5", "123456789012345678901234567890"], "dens": ["4", "-3", "0", "1"] })
        ),
        "[ 1/2 2/1 1/0 123456789012345678901234567890/1 ]"
    );
    assert_eq!(
        packed(serde_json::json!({ "t": "list", "nums": ["1", "2"], "dens": ["3", "1"] })),
        "[ 1/3 2/1 ]"
    );
    assert_eq!(
        packed(serde_json::json!({ "t": "list", "strs": ["a", "b c"] })),
        "[ 'a' 'b c' ]"
    );
    assert!(from_guest(&serde_json::json!({ "t": "list", "nums": ["1"], "dens": [] })).is_err());
}
