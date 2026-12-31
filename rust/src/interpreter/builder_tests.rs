//! The builder `{ … }` (LANG.VALUES.BUILDER): what runs between the braces
//! becomes one List, or with keys one Record.

use crate::agent::block_on;
use crate::interpreter::Interpreter;

fn shown(source: &str) -> String {
    let mut interp = Interpreter::new();
    block_on(interp.execute(source)).unwrap_or_else(|e| panic!("{source}: {e}"));
    interp
        .get_stack()
        .iter()
        .map(|value| value.to_string())
        .collect::<Vec<_>>()
        .join(" | ")
}

fn refused(source: &str) -> String {
    let mut interp = Interpreter::new();
    block_on(interp.execute(source))
        .err()
        .unwrap_or_else(|| panic!("{source} should be refused"))
        .to_string()
}

#[test]
fn names_inside_braces_run_where_brackets_keep_them_as_data() {
    assert_eq!(shown("3 'x' BIND { x x 1 ADD }"), "[ 3/1 4/1 ]");
    assert_eq!(shown("3 'x' BIND [ x ]"), "[ x ]");
    assert_eq!(shown("{ }"), "[ ]");
}

#[test]
fn keys_make_a_record_each_taking_the_value_after_it() {
    assert_eq!(
        shown("2 'S' BIND { board: [ 1 2 ] score: S 10 MUL }"),
        shown("[ 'board' 'score' ] [ [ 1 2 ] 20 ] RECORD")
    );
    assert_eq!(shown("{ Name: 'k' } 'Name' GET"), "'k'");
    assert_eq!(shown("{ a: { b: 1 } } 'a' GET 'b' GET"), "1/1");
}

#[test]
fn a_builder_inside_a_word_or_a_block_runs_there() {
    assert_eq!(shown("[ 'n' BIND { n n MUL } ] 'SQ' DEF 3 SQ"), "[ 9/1 ]");
    assert_eq!(
        shown("[ 1 2 ] [ 'n' BIND { at: n } ] MAP"),
        shown("[ 'at' ] [ 1 ] RECORD [ 'at' ] [ 2 ] RECORD 2 COLLECT")
    );
}

#[test]
fn a_builder_written_wrongly_is_refused_as_writing() {
    assert!(refused("{ 1 2").contains("Unclosed '{'"));
    assert!(refused("1 }").contains("none is open"));
    assert!(refused("a: 1").contains("{ a: … }"));
    assert!(refused("{ a: 1 2 }").contains("a: is given 2"));
    assert!(refused("{ 1 a: 2 }").contains("come before a:"));
    assert!(refused("{ a: 1 a: 2 }").contains("a: is written again"));
    assert!(refused("1 2 { ADD }").contains("from before its '{'"));
}

#[test]
fn a_key_whose_code_takes_values_it_did_not_make_says_so_with_no_huge_count() {
    // The code after c: takes the values of a: and b:.
    let earlier = refused("{ a: 1 b: 2 c: ADD }");
    assert!(
        earlier.contains("the code after c: used the value of a key before it"),
        "{earlier}"
    );
    // A key written after code that took a value from before the `{`.
    let before = refused("1 2 { DROP a: 5 6 }");
    assert!(
        before.contains("took 1 value(s) from before its '{'"),
        "{before}"
    );
    for message in [earlier, before] {
        assert!(!message.contains("4294967"), "{message}");
        assert!(!message.contains("18446744"), "{message}");
    }
}

#[test]
fn a_builder_spelling_names_no_word_and_no_binding() {
    for name in ["{", "}", "board:"] {
        assert!(refused(&format!("[ 1 ] '{name}' DEF")).contains("not a name"));
        assert!(refused(&format!("1 '{name}' BIND")).contains("not a name"));
    }
}

#[test]
fn the_contract_of_a_word_with_a_builder_is_inferred() {
    let mut interp = Interpreter::new();
    block_on(interp.execute("[ 'b' BIND 'a' BIND { x: a y: b } ] 'PT' DEF")).unwrap();
    let effect = interp.stack_effect_of_word("PT");
    assert_eq!(effect, Some((2, 1)));
}

#[test]
fn a_dot_and_a_key_reads_that_key() {
    let g = "{ board: { size: 3 } name: 'g' } 'G' BIND ";
    assert_eq!(shown(&format!("{g}G .name")), "'g'");
    assert_eq!(shown(&format!("{g}G .board.size")), "3/1");
    assert_eq!(
        shown(&format!("{g}G .board.size")),
        shown(&format!("{g}G 'board' GET 'size' GET"))
    );
    assert_eq!(shown(&format!("{g}G .missing")), "NIL");
    assert_eq!(shown("[ .x ] 'X' DEF { x: 7 } X"), "7/1");
    assert!(refused("1 .x").contains("GET"));
    assert!(refused("[ 1 ] '.x' DEF").contains("not a name"));
}

#[test]
fn a_field_read_is_one_value_in_and_one_out() {
    let mut interp = Interpreter::new();
    block_on(interp.execute("[ .board.size ] 'SZ' DEF")).unwrap();
    assert_eq!(interp.stack_effect_of_word("SZ"), Some((1, 1)));
}

#[test]
fn a_key_that_is_no_bare_name_is_written_quoted_as_ajisai_writes_it() {
    // R-8: the Record a host writes `{ 'a b': 1 }` reads back as that Record.
    assert_eq!(shown("{ 'a b': 1 }"), shown("[ 'a b' ] [ 1 ] RECORD"));
    assert_eq!(
        shown("{ 'it's': 1 'x': 2 ab: 3 }"),
        shown("[ 'it's' 'x' 'ab' ] [ 1 2 3 ] RECORD")
    );
    assert_eq!(shown("{ 'a b': { 'c d': 1 } } 'a b' GET 'c d' GET"), "1/1");
    // A block holding one writes it quoted, so it reads back the same.
    assert_eq!(shown("[ { 'a b': 1 } ]"), "[ { 'a b': 1/1 } ]");
    assert_eq!(
        shown("[ { 'a b': 1 } ] 'F' DEF F"),
        shown("[ 'a b' ] [ 1 ] RECORD")
    );
    // A String keeps its quote and colon where no key can stand.
    assert_eq!(shown("{ k: 'it's: fine' } 'k' GET"), "'it's: fine'");
    assert_eq!(shown("{ 'a b' }"), "[ 'a b' ]");
    assert!(refused("'a b': 1").contains("Unclosed literal"));
}
