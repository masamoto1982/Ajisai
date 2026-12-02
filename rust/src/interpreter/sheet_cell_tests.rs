//! The sheet view of the User dictionary: a cell's formula, effect and
//! value, read without disturbing the session.

use crate::agent::block_on;
use crate::interpreter::sheet_book::{BookCard, BookCell};
use crate::interpreter::sheet_cell::{CellValue, SheetTable};
use crate::interpreter::Interpreter;

fn session(source: &str) -> Interpreter {
    let mut interp = Interpreter::new();
    block_on(interp.execute(source)).unwrap();
    interp
}

/// What a cell of the Sheet that names `word` alone shows.
fn cell(interp: &Interpreter, word: &str) -> CellValue {
    let card = BookCard {
        name: "t".to_string(),
        rows: 1,
        columns: 1,
        cells: vec![BookCell {
            address: "A1".to_string(),
            text: word.to_string(),
        }],
    };
    interp
        .evaluate_book(&[card])
        .pop()
        .expect("the one filled cell")
        .value
}

#[test]
fn evaluating_a_cell_leaves_the_session_as_it_was() {
    let mut interp = session("[ [ 120 80 300 ] ] 'PRICE' DEF [ PRICE 3 MUL ] 'TOTAL' DEF 7");
    let usage = interp.resource_usage();
    assert_eq!(
        cell(&interp, "TOTAL"),
        CellValue::Value {
            display: "[ 360 240 900 ]".to_string(),
            exact: "[ 360/1 240/1 900/1 ]".to_string(),
            digits: None,
            table: None,
            items: Some(vec!["360".into(), "240".into(), "900".into()]),
            items_count: 3,
        }
    );
    assert_eq!(interp.resource_usage(), usage);
    assert_eq!(interp.get_stack().len(), 1);
    assert!(!interp.collect_output().contains("360"));
}

#[test]
fn a_cell_that_fails_shows_its_error_and_a_typed_one_its_type() {
    let interp = session("[ 1 ADD ] 'BROKEN' DEF");
    assert!(matches!(cell(&interp, "BROKEN"), CellValue::Error(_)));
    let interp = session("#:contract HALF -> rat\n[ 1 2 DIV ] 'HALF' DEF");
    assert_eq!(
        cell(&interp, "HALF"),
        CellValue::Value {
            display: "0.5".to_string(),
            exact: "1/2".to_string(),
            digits: None,
            table: None,
            items: None,
            items_count: 0,
        }
    );
}

#[test]
fn a_typed_body_may_call_a_typed_word_the_session_already_holds() {
    let interp = session("#:contract PRICE -> [int]\n[ [ 120 80 ] ] 'PRICE' DEF");
    let source = "#:contract TOTAL -> [int]\n[ PRICE 3 MUL ] 'TOTAL' DEF";
    let alone = crate::agent::contract::declared_contract_check(source).unwrap();
    assert!(
        alone.violated,
        "the source alone does not know PRICE's type"
    );
    let in_session = crate::agent::contract::declared_contract_check_in(source, &interp).unwrap();
    assert!(!in_session.violated, "{}", in_session.to_json());
}

#[test]
fn a_record_of_columns_is_a_table() {
    let interp = session(
        "[ [ 'item' 'price' ] [ [ 'tea' 'cake' ] [ 120 1/2 ] ] RECORD ] 'MENU' DEF \
         [ [ 'a' 'b' ] [ [ 1 2 ] [ 3 ] ] RECORD ] 'RAGGED' DEF",
    );
    assert_eq!(
        cell(&interp, "MENU"),
        CellValue::Value {
            display: "[ 'item' 'price' ] [ [ 'tea' 'cake' ] [ 120/1 1/2 ] ] RECORD".to_string(),
            exact: "[ 'item' 'price' ] [ [ 'tea' 'cake' ] [ 120/1 1/2 ] ] RECORD".to_string(),
            digits: None,
            table: Some(SheetTable {
                columns: vec!["item".into(), "price".into()],
                cells: vec![
                    vec!["'tea'".into(), "120".into()],
                    vec!["'cake'".into(), "0.5".into()],
                ],
                rows: 2,
            }),
            items: None,
            items_count: 0,
        }
    );
    let CellValue::Value { table, .. } = cell(&interp, "RAGGED") else {
        panic!("RAGGED answers a value");
    };
    assert_eq!(table, None);
}

/// A typed cell reads as its type promises: `dec2` with two digits after the
/// point, `int` without `/1`; an untyped one is written by the `≈` rule,
/// exactly when its decimal ends.
#[test]
fn a_typed_cell_reads_as_its_type_promises() {
    let interp = session(
        "#:contract PRICE -> dec2\n[ [ 1.25 3 ] 0 [ ADD ] FOLD 3 MUL 7 ADD 59 ADD ] 'PRICE' DEF\n\
         #:contract QTY -> [int]\n[ [ 3 4 ] ] 'QTY' DEF\n[ 71.65 ] 'RAW' DEF",
    );
    let display = |name: &str| match cell(&interp, name) {
        CellValue::Value { display, .. } => display,
        CellValue::Error(error) => panic!("{name}: {error}"),
    };
    assert_eq!(display("PRICE"), "78.75");
    assert_eq!(display("QTY"), "[ 3 4 ]");
    assert_eq!(display("RAW"), "71.65");
}

/// The `≈` rule: a finite decimal in full, any other number rounded to ten
/// significant digits and marked, the points over zero as they are, and the
/// exact value always beside it.
#[test]
fn an_untyped_cell_is_exact_or_marked_approximate() {
    let interp = session(
        "[ 1 3 DIV ] 'THIRD' DEF [ -2 3 DIV ] 'NEG' DEF [ 2 SQRT ] 'ROOT' DEF \
         [ 1 1024 DIV ] 'TINY' DEF [ 1 0 DIV ] 'INF' DEF [ 0 0 DIV ] 'BOT' DEF \
         [ 2 100 POW ] 'BIG' DEF [ 1 3 DIV 10 20 POW DIV ] 'SMALL' DEF \
         [ 10 1 3 10 11 POW MUL DIV SUB ] 'NINES' DEF [ 0 ] 'ZERO' DEF \
         [ 1 50 RANGE 1 [ 'K' BIND 3/2 MUL ] FOLD ] 'GROWN' DEF",
    );
    let value = |name: &str| match cell(&interp, name) {
        CellValue::Value {
            display,
            exact,
            digits,
            ..
        } => (display, exact, digits),
        CellValue::Error(error) => panic!("{name}: {error}"),
    };
    assert_eq!(value("THIRD"), ("≈0.3333333333".into(), "1/3".into(), None));
    assert_eq!(value("NEG").0, "≈-0.6666666667");
    assert_eq!(value("ROOT").0, "≈1.414213562");
    assert_eq!(value("TINY").0, "0.0009765625");
    assert_eq!(value("INF").0, "1/0");
    assert_eq!(value("BOT").0, "0/0");
    assert_eq!(value("BIG").0, "≈1.2676506e30");
    assert_eq!(value("SMALL").0, "≈3.333333333e-21");
    assert_eq!(value("NINES").0, "≈10");
    assert_eq!(value("ZERO").0, "0");
    // (3/2)^50: 717897987691852588770249 / 2^50, past 64 bits.
    let (shown, _, digits) = value("GROWN");
    assert_eq!(shown, "≈637621500.2");
    assert_eq!(digits, Some(24));
}

/// A table's columns read as its declared type writes each field.
#[test]
fn a_typed_table_writes_each_column_as_its_field_type() {
    let interp = session(
        "#:contract MENU -> table{item:str price:dec2 qty:int}\n\
         [ [ 'item' 'price' 'qty' ] [ [ 'tea' 'cake' ] [ 1.5 2.25 ] [ 3 1 ] ] RECORD ] 'MENU' DEF",
    );
    let CellValue::Value { table, .. } = cell(&interp, "MENU") else {
        panic!("MENU answers a value");
    };
    assert_eq!(
        table.unwrap().cells,
        vec![
            vec!["'tea'".to_string(), "1.50".into(), "3".into()],
            vec!["'cake'".to_string(), "2.25".into(), "1".into()],
        ]
    );
}

/// A flat Vector's elements are written one by one, as a cell writes each,
/// so the sheet can lay Words named `T.c` out as the columns of a table; a
/// typed Word's elements by its type, and a nested Vector is no column.
#[test]
fn a_flat_vector_is_written_element_by_element() {
    let interp = session(
        "[ [ 1/3 71.65 'tea' NIL ] ] 'T.A' DEF\n\
         #:contract T.P -> [dec2]\n[ [ 1.5 2 ] ] 'T.P' DEF \
         [ [ [ 1 ] [ 2 ] ] ] 'NESTED' DEF [ 3 ] 'ONE' DEF [ 1 300 RANGE ] 'LONG' DEF",
    );
    let items = |name: &str| match cell(&interp, name) {
        CellValue::Value {
            items, items_count, ..
        } => (items, items_count),
        CellValue::Error(error) => panic!("{name}: {error}"),
    };
    assert_eq!(
        items("T.A"),
        (
            Some(vec![
                "≈0.3333333333".into(),
                "71.65".into(),
                "'tea'".into(),
                "NIL".into()
            ]),
            4
        )
    );
    assert_eq!(items("T.P"), (Some(vec!["1.50".into(), "2.00".into()]), 2));
    assert_eq!(items("NESTED"), (None, 0));
    assert_eq!(items("ONE"), (None, 0));
    let (long, count) = items("LONG");
    assert_eq!((long.map(|l| l.len()), count), (Some(100), 300));
}
