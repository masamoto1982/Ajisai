//! Runs of `MAP`s and `FILTER`s, and the `FOLD` or `SCAN` they feed, as one
//! walk (`chain_walk`, `fused_block_columns::pipeline`) against the Words
//! written one after another: with every route on and every route off, the
//! same stack, outcome, charges and trace (LANG.AUTHORITY.FREEDOM) — in a
//! program, a User Word's body and a block, and where the walk must decline.

use crate::interpreter::chain_walk::chain_runs_on_this_thread;
use crate::interpreter::route_observation::{observe, Limits, Observation};
use proptest::prelude::*;

fn run(source: &str, routes: bool, limits: Limits) -> Observation {
    observe(
        source,
        |interp| {
            interp.set_fused_block_enabled(routes);
            interp.set_quickening_enabled(routes);
            interp.set_dense_kernels_enabled(routes);
        },
        limits,
    )
}

fn holds(source: &str, limits: Limits) -> Observation {
    let on = run(source, true, limits);
    assert_eq!(on, run(source, false, limits), "{source}");
    on
}

#[test]
fn pipelines_answer_as_their_words_wherever_they_are_written() {
    let before = chain_runs_on_this_thread();
    for source in [
        // A program.
        "1 100 RANGE [ 2 MUL ] MAP [ 1 ADD ] MAP",
        "1 100 RANGE [ 2 MUL ] MAP [ 1 ADD ] MAP 0 [ ADD ] FOLD",
        "1 100 RANGE [ 3 GT ] FILTER 0 [ ADD ] FOLD",
        "1 100 RANGE [ 2 MUL ] MAP [ 30 GT ] FILTER [ 2 DIV ] MAP 1/2 [ ADD ] SCAN",
        "1 100 RANGE [ 5 LT ] FILTER [ 7 MUL ] MAP",
        "1 100 RANGE [ 2 MUL ] MAP [ 50 GT ] MAP",
        "0 'S' BIND 1 100 RANGE [ 2 MUL 1 ADD ] MAP S [ ADD ] FOLD",
        // A FILTER that keeps nothing: every Word after it meets an empty
        // Vector.
        "1 100 RANGE [ 1000 GT ] FILTER [ 2 MUL ] MAP",
        "1 100 RANGE [ 1000 GT ] FILTER 7 [ ADD ] FOLD",
        "1 100 RANGE [ 1000 GT ] FILTER 7 [ ADD ] SCAN",
        "1 100 RANGE [ 2 MUL ] MAP [ 1000 GT ] FILTER",
        // A User Word's body, and a block run by EACH.
        "[ [ 2 MUL ] MAP [ 1 ADD ] MAP 0 [ ADD ] FOLD ] 'W' DEF 1 300 RANGE W",
        "[ 'S' BIND [ 3 GT ] FILTER S [ ADD ] FOLD ] 'W' DEF 1 300 RANGE 1/3 W",
        "1 300 RANGE 'X' BIND 1 3 RANGE [ DROP X [ 2 MUL ] MAP [ 9 GT ] FILTER 0 [ ADD ] FOLD ] EACH",
        // Points over zero, fractions, and values past 64 bits part way.
        "[ 1/2 1/0 3 0/0 -4 ] [ 2 DIV ] MAP [ 1 ADD ] MAP 0 [ ADD ] FOLD",
        "[ 9223372036854775807 2 ] [ 1 ADD ] MAP [ 2 MUL ] MAP",
        "[ 3037000499 3037000499 ] [ 'X' BIND X X MUL ] MAP [ 0 GT ] FILTER 0 [ ADD ] FOLD",
        // What no stage of the column tier walks: truths between Words, a
        // NIL, a block outside the subset.
        "1 10 RANGE [ 5 GT ] MAP [ NOT ] MAP",
        "[ 1 NIL 3 ] [ 2 MUL ] MAP [ 1 ADD ] MAP",
        "1 10 RANGE [ 2 SQRT MUL ] MAP [ 1 ADD ] MAP",
        "1 10 RANGE [ 2 MUL ] MAP [ 1 ADD ] FILTER",
    ] {
        holds(source, Limits::default());
    }
    assert!(chain_runs_on_this_thread() > before);
}

#[test]
fn arithmetic_words_on_a_vector_answer_as_written() {
    let before = chain_runs_on_this_thread();
    for source in [
        "1 100 RANGE 2 MUL 1 ADD",
        "1 100 RANGE 2 MUL 1 ADD 0 [ ADD ] FOLD",
        "1 100 RANGE 3 DIV 1/2 SUB [ 10 LT ] FILTER",
        "1 100 RANGE 2 MUL 1 ADD [ 7 GT ] FILTER [ 3 MUL ] MAP 0 [ ADD ] SCAN",
        "[ 1 2 3 ] 0 DIV 1 ADD",
        "[ 1/2 1/0 3 0/0 ] 2 MUL 1 ADD",
        "[ 9223372036854775807 2 ] 2 MUL 1 SUB",
        "[ 3037000499 ] 3037000499 MUL 3 MUL",
        // What is not a full column: a scalar, a nested or boxed Vector, a NIL
        // lane, truths.
        "5 2 MUL 1 ADD",
        "[ [ 1 2 ] [ 3 4 ] ] 2 MUL 1 ADD",
        "[ 1 NIL 3 ] 2 MUL 1 ADD",
        "[ 1 'a' ] 2 MUL 1 ADD",
        "[ TRUE FALSE ] 2 MUL 1 ADD",
        "[ 2 MUL 1 ADD 0 [ ADD ] FOLD ] 'W' DEF 1 300 RANGE W 4 W",
        "1 300 RANGE 'X' BIND 1 3 RANGE [ DROP X 2 MUL 1 ADD 0 [ ADD ] FOLD ] EACH",
        "1 10 RANGE [ 2 MUL 1 ADD ] MAP",
        "1 10 RANGE [ [ 1 2 ] 2 MUL 1 ADD ] MAP",
    ] {
        holds(source, Limits::default());
    }
    assert!(chain_runs_on_this_thread() > before);
    let source = "1 50 RANGE 2 MUL 1 ADD 3 DIV [ 30 GT ] FILTER 0 [ ADD ] FOLD";
    for steps in [1, 2, 3, 4, 5, 6, 7, 50, 100, 130, 131, 132, 200] {
        let limits = Limits {
            steps: Some(steps),
            ..Limits::default()
        };
        holds(source, limits);
    }
    for work in [1, 49, 50, 51, 100, 150, 151, 160, 170, 180, 200, 1000] {
        let limits = Limits {
            work: Some(work),
            ..Limits::default()
        };
        holds(source, limits);
    }
}

#[test]
fn a_ceiling_inside_a_pipeline_stops_where_the_words_stop() {
    let source = "1 50 RANGE [ 2 MUL ] MAP [ 30 GT ] FILTER [ 1 ADD ] MAP 0 [ ADD ] FOLD";
    for steps in [
        1, 2, 3, 50, 99, 100, 101, 150, 160, 170, 185, 186, 187, 200, 300,
    ] {
        let limits = Limits {
            steps: Some(steps),
            ..Limits::default()
        };
        holds(source, limits);
    }
    for work in [1, 50, 99, 100, 101, 150, 185, 186, 187, 1000] {
        let limits = Limits {
            work: Some(work),
            ..Limits::default()
        };
        holds(source, limits);
    }
    let limits = Limits {
        bits: Some(32),
        ..Limits::default()
    };
    holds(source, limits);
}

fn element() -> impl Strategy<Value = String> {
    prop_oneof![
        5 => (-9i64..10).prop_map(|n| n.to_string()),
        3 => (-9i64..10, 1i64..7).prop_map(|(n, d)| format!("{n}/{d}")),
        1 => Just("1/0".to_string()),
        1 => Just("0/0".to_string()),
    ]
}

const STAGES: [&str; 7] = [
    "[ 'X' BIND X X MUL ] MAP",
    "[ 3 ADD ] MAP",
    "[ 2 DIV ] MAP",
    "[ 1/3 MUL ] MAP",
    "[ 0 GT ] FILTER",
    "[ 1/2 LT ] FILTER",
    "[ FLOOR ] MAP",
];
const ENDS: [&str; 5] = [
    "",
    "0 [ ADD ] FOLD",
    "1 [ MUL ] FOLD",
    "0 [ SUB ] SCAN",
    "S [ ADD ] FOLD",
];

proptest! {
    #![proptest_config(ProptestConfig::with_cases(128))]
    #[test]
    fn every_pipeline_shape_answers_as_its_words(
        items in prop::collection::vec(element(), 1..40),
        stages in prop::collection::vec(0..STAGES.len(), 1..4),
        end in 0..ENDS.len(),
        seed in element(),
        word in any::<bool>(),
    ) {
        let body = stages.iter().map(|&s| STAGES[s]).collect::<Vec<_>>().join(" ");
        let body = if word { format!("2 MUL 1/3 ADD {body}") } else { body };
        let pipeline = format!("{body} {}", ENDS[end]);
        let source = if word {
            format!("[ 'S' BIND {pipeline} ] 'W' DEF [ {} ] {seed} W", items.join(" "))
        } else {
            format!("{seed} 'S' BIND [ {} ] {pipeline}", items.join(" "))
        };
        holds(&source, Limits::default());
    }
}
