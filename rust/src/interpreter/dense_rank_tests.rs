//! Words over Tensors of rank 2 and more answer on the dense columns
//! (`truth_ops`, `dense_kernels::extremum`, `FLATTEN`), with the value the
//! scalar law gives lane by lane: each answer here is held equal to the same
//! Word applied element by element through nested `MAP`s, NIL lanes and
//! their reasons included, and is still a dense Tensor afterwards.

use crate::test_support::run_ok;
use crate::types::{Value, ValueData};

const TRUTHS_A: &str =
    "[ [ TRUE NIL FALSE TRUE ] [ NIL TRUE TRUE FALSE ] [ FALSE FALSE NIL TRUE ] ]";
const TRUTHS_B: &str = "[ [ TRUE TRUE NIL FALSE ] [ NIL FALSE TRUE TRUE ] [ TRUE NIL NIL FALSE ] ]";
const NUMBERS_A: &str = "[ [ 1 -2 3/4 NIL ] [ 5 6 -7/3 8 ] [ 0 9 10 -11 ] ]";
const NUMBERS_B: &str = "[ [ 2 -3 1/2 4 ] [ NIL 6 -2 9/2 ] [ 1 8 12 -12 ] ]";

async fn one(code: &str) -> Value {
    let stack = run_ok(code).await;
    assert_eq!(stack.len(), 1, "`{code}` leaves one value");
    stack.into_iter().next().unwrap()
}

fn is_dense(value: &Value, rank: usize) -> bool {
    matches!(&value.data, ValueData::Tensor { shape, .. } if shape.len() == rank)
}

/// `whole` answered for the whole matrices equals `lanes`, the same Word
/// lane by lane, and stays dense.
async fn same(whole: &str, lanes: &str) {
    let (a, b) = (one(whole).await, one(lanes).await);
    assert_eq!(a.to_string(), b.to_string(), "`{whole}` against `{lanes}`");
    assert_eq!(a, b, "`{whole}` against `{lanes}`");
    assert!(is_dense(&a, 2), "`{whole}` stays a dense rank-2 Tensor");
}

/// `A B word` against the word on each pair of lanes, read by index.
fn pairwise(a: &str, b: &str, word: &str) -> (String, String) {
    (
        format!("{a} {b} {word}"),
        format!(
            "{a} 'A' BIND {b} 'B' BIND 0 2 RANGE [ 'I' BIND 0 3 RANGE [ 'J' BIND A I GET J GET B I GET J GET {word} ] MAP ] MAP"
        ),
    )
}

#[tokio::test]
async fn not_and_select_answer_rank_two_lane_by_lane() {
    same(
        &format!("{TRUTHS_A} NOT"),
        &format!("{TRUTHS_A} [ [ NOT ] MAP ] MAP"),
    )
    .await;
    let (whole, lanes) = pairwise(TRUTHS_A, TRUTHS_B, "AND");
    same(&whole, &lanes).await;
    same(
        &format!("{TRUTHS_A} TRUE AND"),
        &format!("{TRUTHS_A} [ [ TRUE AND ] MAP ] MAP"),
    )
    .await;
    same(
        &format!("{TRUTHS_A} 1 0 SELECT"),
        &format!("{TRUTHS_A} [ [ 1 0 SELECT ] MAP ] MAP"),
    )
    .await;
    let select = format!("{TRUTHS_A} 'M' BIND {NUMBERS_A} 'A' BIND {NUMBERS_B} 'B' BIND");
    same(
        &format!("{select} M A B SELECT"),
        &format!(
            "{select} 0 2 RANGE [ 'I' BIND 0 3 RANGE [ 'J' BIND M I GET J GET A I GET J GET B I GET J GET SELECT ] MAP ] MAP"
        ),
    )
    .await;
}

#[tokio::test]
async fn comparisons_chain_into_truth_words_without_leaving_the_columns() {
    // The Life rule's shape: comparisons, AND, then SELECT back to numbers.
    same(
        &format!("{NUMBERS_A} 'X' BIND X 0 GT X 9 LT AND 1 0 SELECT"),
        &format!("{NUMBERS_A} [ [ 'X' BIND X 0 GT X 9 LT AND 1 0 SELECT ] MAP ] MAP"),
    )
    .await;
}

#[tokio::test]
async fn min_and_max_answer_rank_two_lane_by_lane() {
    for word in ["MIN", "MAX"] {
        let (whole, lanes) = pairwise(NUMBERS_A, NUMBERS_B, word);
        same(&whole, &lanes).await;
        same(
            &format!("{NUMBERS_A} 1 {word}"),
            &format!("{NUMBERS_A} [ [ 1 {word} ] MAP ] MAP"),
        )
        .await;
    }
}

#[tokio::test]
async fn flatten_of_a_tensor_is_its_lanes_in_order() {
    let a = one(&format!("{NUMBERS_A} FLATTEN")).await;
    let b = one(&format!("{NUMBERS_A} [ ] [ CONCAT ] FOLD")).await;
    assert_eq!(a.to_string(), b.to_string());
    assert!(is_dense(&a, 1));
    let truths = one(&format!("{TRUTHS_A} FLATTEN")).await;
    assert!(is_dense(&truths, 1));
    assert_eq!(
        truths.to_string(),
        one(&format!("{TRUTHS_A} [ ] [ CONCAT ] FOLD"))
            .await
            .to_string()
    );
}

#[tokio::test]
async fn shapes_that_do_not_pair_are_the_lifted_law_s() {
    // Rank 2 beside rank 1 is not one shape: the lifted law answers it, as before.
    let stack = run_ok("[ [ TRUE FALSE ] [ TRUE TRUE ] ] [ TRUE FALSE ] AND").await;
    assert_eq!(stack.len(), 1);
}
