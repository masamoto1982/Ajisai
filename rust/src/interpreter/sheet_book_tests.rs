//! Cards of grid paper: cells hold values and Ajisai formulas, read other
//! cells by address, and are worked out in the order their references need.

use crate::agent::block_on;
use crate::interpreter::sheet_book::{parse_address, BookCard, BookCell, BookValue, Square};
use crate::interpreter::sheet_cell::CellValue;
use crate::interpreter::Interpreter;

fn card(name: &str, cells: &[(&str, &str)]) -> BookCard {
    BookCard {
        name: name.to_string(),
        rows: 20,
        columns: 10,
        cells: cells
            .iter()
            .map(|(address, text)| BookCell {
                address: (*address).to_string(),
                text: (*text).to_string(),
            })
            .collect(),
    }
}

fn shown(values: &[BookValue], card: usize, address: &str) -> String {
    let value = values
        .iter()
        .find(|v| v.card == card && v.address == address)
        .unwrap_or_else(|| panic!("no value at {address}"));
    match &value.value {
        CellValue::Value { display, .. } => display.clone(),
        CellValue::Error(message) => format!("error: {message}"),
    }
}

#[test]
fn addresses_read_as_a_spreadsheet_writes_them() {
    assert_eq!(parse_address("A1"), Some(Square { column: 0, row: 0 }));
    assert_eq!(parse_address("b3"), Some(Square { column: 1, row: 2 }));
    assert_eq!(parse_address("AA10"), Some(Square { column: 26, row: 9 }));
    for text in ["A0", "AAA1", "A10000", "PRICE", "1A", ""] {
        assert_eq!(parse_address(text), None, "{text}");
    }
}

#[test]
fn a_formula_is_ajisai_reading_cells_by_address() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card(
        "order",
        &[
            ("B2", "120"),
            ("B3", "3"),
            ("B4", "B2 B3 MUL"),
            ("C1", "1 3 DIV"),
        ],
    )]);
    assert_eq!(shown(&values, 0, "B4"), "360");
    assert_eq!(shown(&values, 0, "C1"), "≈0.3333333333");
}

#[test]
fn a_range_is_a_vector_and_an_empty_cell_is_nil() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card(
        "t",
        &[
            ("A1", "1"),
            ("A2", "2"),
            ("A4", "4"),
            ("B1", "A1:A4"),
            ("B2", "A1:A2 0 [ ADD ] FOLD"),
            ("C1", "A1:B2"),
        ],
    )]);
    assert_eq!(shown(&values, 0, "B1"), "[ 1 2 NIL 4 ]");
    assert_eq!(shown(&values, 0, "B2"), "3");
    assert!(
        shown(&values, 0, "C1").starts_with("[ [ 1"),
        "{}",
        shown(&values, 0, "C1")
    );
}

#[test]
fn a_cell_of_another_card_is_read_by_its_name() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[
        card("prices", &[("A1", "120")]),
        card(
            "Calculator",
            &[("A1", "prices.A1 2 MUL"), ("A2", "calculator.A1 1 ADD")],
        ),
    ]);
    assert_eq!(shown(&values, 1, "A1"), "240");
    assert_eq!(shown(&values, 1, "A2"), "241");
}

#[test]
fn cells_run_in_dependency_order_and_a_cycle_is_reported() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card(
        "c",
        &[
            ("A1", "A2 1 ADD"),
            ("A2", "5"),
            ("B1", "B2"),
            ("B2", "B1"),
            ("B3", "B1 1 ADD"),
        ],
    )]);
    assert_eq!(shown(&values, 0, "A1"), "6");
    assert_eq!(shown(&values, 0, "B1"), "error: Circular reference");
    assert_eq!(shown(&values, 0, "B3"), "error: Circular reference");
}

#[test]
fn an_error_is_carried_to_the_cells_that_read_it() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card("e", &[("A1", "1 ADD"), ("A2", "A1 1 ADD")])]);
    assert!(shown(&values, 0, "A1").starts_with("error:"));
    assert_eq!(
        shown(&values, 0, "A2"),
        "error: Refers to A1, which has an error"
    );
}

#[test]
fn words_that_name_nothing_are_a_label() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card("l", &[("A1", "Unit price"), ("A2", "合計")])]);
    assert_eq!(shown(&values, 0, "A1"), "Unit price");
    assert_eq!(shown(&values, 0, "A2"), "合計");
}

#[test]
fn a_cell_holds_one_value_and_cannot_change_the_dictionary() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card(
        "o",
        &[("A1", "1 2"), ("A2", "[ 1 ] 'ONE' DEF"), ("A3", "ONE")],
    )]);
    assert!(shown(&values, 0, "A1").contains("one value"));
    assert_eq!(
        shown(&values, 0, "A2"),
        "error: A cell cannot change the dictionary"
    );
    assert_eq!(shown(&values, 0, "A3"), "ONE");
}

#[test]
fn formulas_call_the_sessions_words_and_leave_the_session_as_it_was() {
    let mut interp = Interpreter::new();
    block_on(interp.execute("[ 2 MUL ] 'DOUBLE' DEF 7")).unwrap();
    let values = interp.evaluate_book(&[card("w", &[("A1", "21"), ("A2", "A1 DOUBLE")])]);
    assert_eq!(shown(&values, 0, "A2"), "42");
    assert_eq!(interp.get_stack().len(), 1);
}

#[test]
fn a_reference_outside_the_card_or_to_no_card_is_an_error() {
    let interp = Interpreter::new();
    let values = interp.evaluate_book(&[card("s", &[("A1", "Z99"), ("A2", "nowhere.A1")])]);
    assert!(shown(&values, 0, "A1").contains("outside the card"));
    assert!(shown(&values, 0, "A2").contains("No card"));
}
