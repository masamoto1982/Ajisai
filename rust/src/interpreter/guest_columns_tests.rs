//! Lists read and answered as columns at Rikyu Builder's boundary (`guest_columns`).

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
