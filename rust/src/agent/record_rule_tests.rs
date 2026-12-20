//! Rules over Records and names that are not about contracts: `SHAPE` of a
//! Record, the name rule between bindings and Words
//! (LANG.DICTIONARY.RESOLUTION, LANG.SOURCE.FRAME), and `GET` by a truth mask
//! (LANG.COLLECTIONS.LIFT).

use crate::agent::api::compute;
use serde_json::Value as Json;

async fn run(source: &str) -> Json {
    compute(source, Default::default()).await.to_json()
}

#[tokio::test]
async fn shape_of_a_record_is_a_record_of_shapes() {
    let out = run("[ 'a' 'b' ] [ [ 1 2 ] [ 3 ] ] RECORD SHAPE").await;
    let expected = run("[ 'a' 'b' ] [ [ 2 ] [ 1 ] ] RECORD").await;
    assert_eq!(out["status"], "ok", "{out}");
    assert_eq!(out["stack"], expected["stack"]);
}

#[tokio::test]
async fn a_word_may_not_take_a_name_another_word_binds() {
    for source in [
        "[ 'K' BIND K 1 ADD ] 'F' DEF\n[ 5 ] 'K' DEF",
        "[ 5 ] 'K' DEF\n[ 'K' BIND K 1 ADD ] 'F' DEF",
        "[ 5 ] 'K' DEF\n[ [ 'J' 'K' ] BIND J ] 'F' DEF",
    ] {
        let out = run(source).await;
        assert_eq!(out["error"]["category"], "nameConflict", "{source}: {out}");
    }
    let shared = run("[ 'K' BIND K ] 'F' DEF\n[ 'K' BIND K K ADD ] 'G' DEF\n3 G").await;
    assert_eq!(shared["status"], "ok", "{shared}");
    let a_value_not_a_name = run("[ 'hello' 'N' BIND N ] 'F' DEF\n[ 1 ] 'HELLO' DEF").await;
    assert_eq!(a_value_not_a_name["status"], "ok", "{a_value_not_a_name}");
}

#[tokio::test]
async fn get_by_a_truth_mask_keeps_the_marked_elements() {
    for (source, expected) in [
        ("[ 10 20 30 ] [ TRUE FALSE TRUE ] GET", "[ 10 30 ]"),
        ("[ 10 20 30 ] [ TRUE NIL TRUE ] GET", "[ 10 30 ]"),
        ("[ 10 20 30 ] [ FALSE FALSE FALSE ] GET", "[ ]"),
        ("[ 10 20 30 ] [ NIL NIL NIL ] GET", "[ NIL NIL NIL ]"),
        ("[ TRUE FALSE ] [ 1 2 ] RECORD [ TRUE ] GET", "[ 1 ]"),
        (
            "[ 'p' 'q' ] [ [ 300 80 ] [ 4 1 ] ] RECORD 'T' BIND T 'p' GET 100 GT 'M' BIND T [ M GET ] MAP",
            "[ 'p' 'q' ] [ [ 300 ] [ 4 ] ] RECORD",
        ),
    ] {
        let out = run(source).await;
        let want = run(expected).await;
        assert_eq!(out["status"], "ok", "{source}: {out}");
        assert_eq!(out["stack"], want["stack"], "{source}");
    }
    let uneven = run("[ 10 20 ] [ TRUE FALSE TRUE ] GET").await;
    assert_eq!(uneven["error"]["category"], "shapeMismatch", "{uneven}");
}
