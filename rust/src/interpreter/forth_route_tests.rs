//! The fast routes of the Forth-style Words against the plain dispatch
//! (LANG.AUTHORITY.FREEDOM): the stack words run in place (`stack_words::
//! shuffle_in_place`) and as register moves in a fused walk, an `IF` with
//! written branches lowered into a fused `MAP` or `FILTER` with each branch
//! charged per element (`fused_block_lower`, `fused_block_columns`), and an
//! `EACH` whose body has `FOLD`'s shape walked as that `FOLD` (`each_word`).
//! Each program runs with every route on and every route off, under every
//! step ceiling up to past what it needs and a sweep of work ceilings, and the
//! two runs must leave the same observation (`route_observation`).

use crate::interpreter::route_observation::{observe, Limits, Observation};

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

fn assert_same(source: &str) {
    let mut limits = vec![Limits::default()];
    limits.extend((0..48).map(|steps| Limits {
        steps: Some(steps),
        ..Limits::default()
    }));
    limits.extend((0..12).map(|work| Limits {
        work: Some(work),
        ..Limits::default()
    }));
    for limits in limits {
        assert_eq!(
            run(source, true, limits),
            run(source, false, limits),
            "routes disagree on `{source}` under {limits:?}"
        );
    }
}

const PROGRAMS: &[&str] = &[
    // The stack words, in place, on every kind of value and too few values.
    "1 DUP",
    "1 2 SWAP DROP",
    "1 2 OVER",
    "1 2 3 ROT",
    "NIL DUP [ 1 2 ] SWAP",
    "{ a: 1 } DUP 'x' OVER",
    "DUP",
    "1 SWAP",
    "1 2 ROT",
    "1 DROP DROP",
    "[ [ [ 1 ] ] ] DUP DUP",
    // In a fused walk.
    "[ 1 2 3 4 ] [ DUP MUL ] MAP",
    "[ 1 2 3 4 ] [ DUP 2 GT SWAP 0 SELECT ] MAP",
    "[ 1 2 3 4 ] [ 1 2 ROT ADD MUL ] MAP",
    "[ 1 2 3 4 ] [ 5 OVER DROP DROP ] MAP",
    "[ 1 2 3 4 ] [ SWAP ] MAP",
    "[ 1 2 3 4 ] [ DUP ] MAP",
    "[ 1 2 3 4 ] [ DROP ] MAP",
    "[ 1/2 -1/3 0 7 ] 0 [ OVER OVER MUL ADD SWAP DROP ] FOLD",
    // IF in a fused walk: branches of different cost, on both sides.
    "[ -2 -1 0 1 2 ] [ DUP 0 GT [ 1 ADD ] [ 2 MUL 3 SUB ] IF ] MAP",
    "[ -2 -1 0 1 2 ] [ DUP 0 LT [ ] [ DROP 0 ] IF ] MAP",
    "[ -2 -1 0 1 2 ] [ 'X' BIND X 0 GT [ X X MUL ] [ 0 ] IF ] MAP",
    "[ -2 -1 0 1 2 ] [ 0 GT [ TRUE ] [ FALSE ] IF ] FILTER",
    "[ -2 -1 0 1 2 ] [ DUP 0 EQ [ 1 ] [ 1 ] IF ADD ] MAP",
    "[ 1 2 3 ] [ TRUE [ 1 ] [ 2 ] IF ] MAP",
    "[ 1 2 3 ] [ 1 [ 1 ] [ 2 ] IF ] MAP",
    "[ 1 2 3 ] [ DUP 2 EQ [ ] [ DUP ] IF ] MAP",
    "[ 1 2 3 ] [ DUP 2 EQ [ 1 ] [ TRUE ] IF ] MAP",
    "[ 1 2 3 ] [ DUP 2 GT [ DUP 1 GT [ 1 ] [ 2 ] IF ] [ 3 ] IF ] MAP",
    "[ 1 0/0 3 ] [ DUP 2 GT [ 1 ] [ 2 ] IF ] MAP",
    "[ 1 2 3 ] [ DUP 2 GT [ 1 0 DIV ] [ 0 0 DIV ] IF ] MAP",
    "[ 1 2 3 ] [ 'K' BIND K 1 GT [ 'Y' BIND Y ] [ K ] IF ] MAP",
    "[ 2 MUL ] 'DBL' DEF [ 1 2 3 ] [ DUP 2 GT [ DBL ] [ ] IF ] MAP",
    "9223372036854775807 'B' BIND [ 1 2 3 ] [ DUP 2 GT [ B ADD ] [ ] IF ] MAP",
    // EACH of FOLD's shape, and of other shapes.
    "0 [ 1 2 3 4 ] [ ADD ] EACH",
    "1 [ 1/2 2/3 3/4 ] [ MUL ] EACH",
    "0 [ 1 2 3 ] [ DUP MUL ADD ] EACH",
    "0 [ 1 2 3 ] [ DROP ] EACH",
    "0 [ ] [ ADD ] EACH",
    "[ 1 2 3 ] [ ADD ] EACH",
    "0 [ 1 2 3 ] [ 2 MUL ] EACH",
    "0 1 [ 1 2 3 ] [ ADD SWAP ] EACH",
    "[ 0 ] [ 1 2 3 ] [ ADD ] EACH",
    "0 { a: 1 } [ ADD ] EACH",
    "0 [ 1 0/0 3 ] [ ADD ] EACH",
    "0 [ 1 2 3 ] [ 0 GT [ 1 ADD ] [ ] IF ] EACH",
];

#[test]
fn every_route_agrees_with_the_plain_dispatch() {
    for source in PROGRAMS {
        assert_same(source);
    }
}

fn fused_runs(source: &str) -> u64 {
    crate::interpreter::fused_block_tests::fused_runs(source)
}

fn in_place_calls(source: &str) -> u64 {
    let before = crate::interpreter::quickened::quickened_calls_on_this_thread();
    let mut interp = crate::interpreter::Interpreter::new();
    crate::agent::block_on(interp.execute(source)).expect("runs");
    crate::interpreter::quickened::quickened_calls_on_this_thread() - before
}

#[test]
fn the_fast_routes_are_the_ones_that_ran() {
    assert_eq!(in_place_calls("1 DUP SWAP OVER ROT DROP"), 5);
    for source in [
        "[ 1 2 3 ] [ DUP MUL ] MAP",
        "[ 1 2 3 ] [ 1 2 ROT ADD MUL ] MAP",
        "[ 1 2 3 ] [ DUP 2 GT [ 1 ADD ] [ 2 MUL ] IF ] MAP",
        "[ 1 2 3 ] [ 2 GT [ TRUE ] [ FALSE ] IF ] FILTER",
        "0 [ 1 2 3 ] [ ADD ] EACH",
    ] {
        assert_eq!(fused_runs(source), 1, "`{source}` ran fused");
    }
    // An IF inside a branch, branches that leave different counts, and an
    // EACH body of another shape run one by one.
    for source in [
        "[ 1 2 3 ] [ DUP 2 GT [ DUP 1 GT [ 1 ] [ 2 ] IF ] [ 3 ] IF ] MAP",
        "[ 1 2 3 ] [ DUP 2 EQ [ ] [ DUP ] IF DROP ] MAP",
        "0 [ 1 2 3 ] [ 2 MUL ] EACH",
    ] {
        assert_eq!(fused_runs(source), 0, "`{source}` ran one by one");
    }
}
