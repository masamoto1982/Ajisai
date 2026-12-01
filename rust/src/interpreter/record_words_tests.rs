//! Behavioral probes for the Record domain (LANG.RECORDS.STRUCTURE): the
//! five Record Words, the two Words that now answer Records, the value
//! identity a Record carries, and the one way it lifts.

use crate::interpreter::Interpreter;
use crate::test_support::{error_of, reason, run, top};

const R: &str = "[ 'x' 'y' ] [ 1 2 ] RECORD";

#[tokio::test]
async fn record_builds_and_reads_back_in_order() {
    assert_eq!(top(R).await, "[ 'x' 'y' ] [ 1/1 2/1 ] RECORD");
    assert_eq!(
        top(&format!("{R} ENTRIES")).await,
        "[ [ 'x' 'y' ] [ 1/1 2/1 ] ]"
    );
    assert_eq!(top("[ ] [ ] RECORD").await, "[ ] [ ] RECORD");
    // ENTRIES and RECORD compose to the identity.
    assert_eq!(
        top(&format!(
            "{R} {R} ENTRIES 'E' BIND E 0 GET E 1 GET RECORD EQ"
        ))
        .await,
        "TRUE"
    );
    assert_eq!(error_of("[ 1 2 ] ENTRIES").await, "nonRecord");
}

/// A Record's keys may be any value, not only Text, and a Record nests in
/// a Vector and in another Record (LANG.RECORDS.STRUCTURE).
#[tokio::test]
async fn a_record_takes_any_key_and_nests() {
    assert_eq!(
        top("[ 1 TRUE ] [ 'one' 'yes' ] RECORD").await,
        "[ 1/1 TRUE ] [ 'one' 'yes' ] RECORD"
    );
    assert_eq!(
        top("[ 'v' 'r' ] [ 1 2 ] [ 'k' ] [ 3 ] RECORD 2 COLLECT RECORD").await,
        "[ 'v' 'r' ] [ 1/1 2/1 ] [ 'k' ] [ 3/1 ] RECORD 2 COLLECT RECORD"
    );
    assert_eq!(top("[ 'a' ] [ 1 ] RECORD 1 COLLECT LENGTH").await, "1/1");
}

#[tokio::test]
async fn record_rejects_malformed_key_vectors() {
    assert_eq!(error_of("[ 'a' 'a' ] [ 1 2 ] RECORD").await, "duplicateKey");
    assert_eq!(error_of("[ 'a' ] [ 1 2 ] RECORD").await, "shapeMismatch");
    assert_eq!(error_of("'a' [ 1 ] RECORD").await, "nonVector");
    // Operands are back on the stack after the ERROR.
    let mut interp = Interpreter::new();
    let _ = interp.execute("[ 'a' 'a' ] [ 1 2 ] RECORD").await;
    assert_eq!(interp.stack.len(), 2);
}

#[tokio::test]
async fn get_reads_a_record_by_key_and_projects_not_found() {
    assert_eq!(top(&format!("{R} 'y' GET")).await, "2/1");
    assert_eq!(
        reason(&format!("{R} 'z' GET")).await.as_deref(),
        Some("notFound")
    );
    assert_eq!(
        top(&format!("{R} 'z' GET 'S' BIND 0 S S NIL? SELECT")).await,
        "0/1"
    );
    // A Record's keys are any value, so an integer is a key like another:
    // absent here, it projects rather than being read as a position.
    assert_eq!(
        reason(&format!("{R} 0 GET")).await.as_deref(),
        Some("notFound")
    );
    // A Vector is read by index, so a String there is not one.
    assert_eq!(error_of("[ 1 2 ] 'x' GET").await, "invalidInteger");
    // Neither container: the one condition GET and PUT share.
    assert_eq!(error_of("5 'x' GET").await, "nonContainer");
    assert_eq!(error_of("5 'x' 1 PUT").await, "nonContainer");
    // Presence is asked of GET's answer: a Record holds no NIL value.
    assert_eq!(top(&format!("{R} 'x' GET NIL? NOT")).await, "TRUE");
    assert_eq!(top(&format!("{R} 'n' GET NIL? NOT")).await, "FALSE");
}

#[tokio::test]
async fn put_sets_a_record_key_in_place_or_appends() {
    assert_eq!(
        top(&format!("{R} 'x' 9 PUT")).await,
        "[ 'x' 'y' ] [ 9/1 2/1 ] RECORD"
    );
    assert_eq!(
        top(&format!("{R} 'z' 3 PUT ENTRIES 0 GET")).await,
        "[ 'x' 'y' 'z' ]"
    );
    // The operand is a value: it is not changed by PUT, so the bound
    // Record reads unchanged after the answer.
    assert_eq!(
        top(&format!("{R} 'REC' BIND REC 'z' 3 PUT REC")).await,
        "[ 'x' 'y' 'z' ] [ 1/1 2/1 3/1 ] RECORD [ 'x' 'y' ] [ 1/1 2/1 ] RECORD"
    );
    // The key is data: an absent key passes through.
    assert_eq!(top(&format!("{R} NIL 1 PUT NIL?")).await, "TRUE");
}

/// A Record holds no NIL value (LANG.RECORDS.STRUCTURE): putting NIL removes
/// the key, a NIL pair is left out of RECORD, a block that answers NIL drops
/// its key from MAP, and a JSON null member is left out.
#[tokio::test]
async fn a_record_holds_no_nil() {
    assert_eq!(
        top(&format!("{R} 'x' NIL PUT")).await,
        "[ 'y' ] [ 2/1 ] RECORD"
    );
    assert_eq!(top(&format!("{R} 'z' NIL PUT")).await, top(R).await);
    assert_eq!(
        top("[ 'x' 'y' ] [ 1 NIL ] RECORD").await,
        "[ 'x' ] [ 1/1 ] RECORD"
    );
    assert_eq!(
        top(&format!("{R} [ 'V' BIND NIL V V 1 EQ SELECT ] MAP")).await,
        "[ 'y' ] [ 2/1 ] RECORD"
    );
    assert_eq!(
        top("'{\"a\": 1, \"b\": null}' JSON-DECODE").await,
        "[ 'a' ] [ 1/1 ] RECORD"
    );
    assert_eq!(top("[ 'x' ] [ NIL ] RECORD").await, "[ ] [ ] RECORD");
}

#[tokio::test]
async fn merge_is_right_biased_and_order_preserving() {
    assert_eq!(
        top(&format!("{R} [ 'y' 'z' ] [ 9 3 ] RECORD MERGE")).await,
        "[ 'x' 'y' 'z' ] [ 1/1 9/1 3/1 ] RECORD"
    );
    assert_eq!(error_of(&format!("{R} [ 1 ] MERGE")).await, "nonRecord");
}

/// LANG.VALUES.DENOTATION: the two sequences are the value.
#[tokio::test]
async fn identity_is_the_key_and_value_sequences() {
    assert_eq!(top(&format!("{R} {R} EQ")).await, "TRUE");
    assert_eq!(
        top(&format!("{R} [ 'y' 'x' ] [ 2 1 ] RECORD EQ")).await,
        "FALSE"
    );
    assert_eq!(
        top(&format!("{R} [ 'x' 'y' ] [ 1 3 ] RECORD EQ")).await,
        "FALSE"
    );
    // A Record is not the Vector of its pairs (LANG.VALUES.DISJOINT).
    assert_eq!(top("[ 'x' ] [ 1 ] RECORD [ [ 'x' 1 ] ] EQ").await, "FALSE");
    assert_eq!(
        top(&format!(
            "{R} {R} [ 'x' ] [ 1 ] RECORD 3 COLLECT UNIQUE LENGTH"
        ))
        .await,
        "2/1"
    );
}

/// Containment rule 1: arithmetic and comparison lift over the values.
#[tokio::test]
async fn arithmetic_and_comparison_lift_over_values() {
    assert_eq!(
        top(&format!("{R} 10 MUL")).await,
        "[ 'x' 'y' ] [ 10/1 20/1 ] RECORD"
    );
    assert_eq!(
        top(&format!("10 {R} SUB")).await,
        "[ 'x' 'y' ] [ 9/1 8/1 ] RECORD"
    );
    assert_eq!(
        top(&format!("{R} -1 MUL")).await,
        "[ 'x' 'y' ] [ -1/1 -2/1 ] RECORD"
    );
    assert_eq!(
        top(&format!("{R} {R} ADD")).await,
        "[ 'x' 'y' ] [ 2/1 4/1 ] RECORD"
    );
    assert_eq!(
        top(&format!("{R} 1 GT")).await,
        "[ 'x' 'y' ] [ FALSE TRUE ] RECORD"
    );
    assert_eq!(
        top(&format!("{R} 1 MAX")).await,
        "[ 'x' 'y' ] [ 1/1 2/1 ] RECORD"
    );
    // A Vector value lifts on inside the Record.
    assert_eq!(
        top("[ 'v' ] [ [ 1 2 ] ] RECORD 2 MUL").await,
        "[ 'v' ] [ [ 2/1 4/1 ] ] RECORD"
    );
    // Division by zero is a number in its lane, and the Record is kept.
    assert_eq!(
        top(&format!("{R} 0 DIV")).await,
        "[ 'x' 'y' ] [ 1/0 1/0 ] RECORD"
    );
    // Two Records pair key by key, in the left one's order.
    assert_eq!(
        top(&format!("{R} [ 'y' 'x' ] [ 10 20 ] RECORD ADD")).await,
        "[ 'x' 'y' ] [ 21/1 12/1 ] RECORD"
    );
    assert_eq!(
        error_of(&format!("{R} [ 'y' 'z' ] [ 1 2 ] RECORD ADD")).await,
        "shapeMismatch"
    );
    assert_eq!(
        top(&format!("{R} 'REC' BIND REC REC 2 MUL")).await,
        "[ 'x' 'y' ] [ 1/1 2/1 ] RECORD [ 'x' 'y' ] [ 2/1 4/1 ] RECORD"
    );
}

/// Containment rule 2: no other Word takes a Record. The walking Words and
/// LENGTH take it as the Vector of its values; ordering a Record is not
/// theirs to answer.
#[tokio::test]
async fn no_other_family_accepts_a_record() {
    assert_eq!(error_of(&format!("{R} SORT")).await, "nonVector");
    assert_eq!(error_of(&format!("{R} [ 0 1 ] SLICE")).await, "nonVector");
    assert_eq!(error_of(&format!("{R} TRUE AND")).await, "nonTruthValue");
    assert_eq!(error_of(&format!("{R} CHARS")).await, "nonText");
}

#[tokio::test]
async fn tally_and_group_answer_records() {
    assert_eq!(
        top("[ 'b' 'a' 'b' ] TALLY").await,
        "[ 'b' 'a' ] [ 2/1 1/1 ] RECORD"
    );
    assert_eq!(
        top("[ 3 1 3 ] TALLY").await,
        "[ 3/1 1/1 ] [ 2/1 1/1 ] RECORD"
    );
    assert_eq!(top("[ 3 1 3 ] TALLY ENTRIES 1 GET").await, "[ 2/1 1/1 ]");
    assert_eq!(
        top("[ 'b' 'a' 'b' 'a' ] [ 1 2 3 4 ] GROUP").await,
        "[ 'b' 'a' ] [ [ 1/1 3/1 ] [ 2/1 4/1 ] ] RECORD"
    );
    assert_eq!(
        top("[ 'a' 'b' 'a' ] [ 1 2 3 ] GROUP 'a' GET").await,
        "[ 1/1 3/1 ]"
    );
}

#[tokio::test]
async fn a_record_survives_a_block_and_the_protocol() {
    // Carried into a block as its own literal.
    assert_eq!(
        top(&format!("{R} 1 COLLECT [ 'x' GET ] MAP")).await,
        "[ 1/1 ]"
    );
    let interp = run(R).await;
    let value = interp.stack.last().cloned().expect("an answer");
    let node = crate::types::value_protocol::value_to_protocol(&value);
    assert_eq!(node.type_str, "record");
}

/// A Record's keys are one key exactly when grouping would make them one
/// (LANG.VALUES.ORDER): every NIL is one key whatever its reason, so two NIL
/// keys repeat, a NIL key is replaced by `MERGE` across reasons, and two
/// Records whose NIL keys differ only in reason lift together. `EQ` still
/// reads the reasons, as it does inside a Vector.
#[tokio::test]
async fn every_nil_is_one_record_key() {
    assert_eq!(
        error_of("'a' ABSENT 'b' ABSENT 2 COLLECT [ 1 2 ] RECORD").await,
        "duplicateKey"
    );
    assert_eq!(error_of("[ NIL NIL ] [ 1 2 ] RECORD").await, "duplicateKey");
    assert_eq!(
        error_of("[ 1 NIL ] 1 -1 SQRT 2 COLLECT 2 COLLECT [ 1 2 ] RECORD").await,
        "duplicateKey"
    );
    assert_eq!(
        top("[ 'k' NIL ] [ 1 2 ] RECORD -1 SQRT 1 COLLECT [ 9 ] RECORD MERGE").await,
        "[ 'k' NIL ] [ 1/1 9/1 ] RECORD"
    );
    // The key keeps the spelling it was given first.
    assert_eq!(
        top(
            "[ 'k' NIL ] [ 1 2 ] RECORD -1 SQRT 1 COLLECT [ 9 ] RECORD MERGE ENTRIES 0 GET 1 GET NIL-REASON"
        )
        .await,
        "'literal'"
    );
    assert_eq!(
        top("[ NIL ] [ 1 ] RECORD -1 SQRT 1 COLLECT [ 10 ] RECORD ADD").await,
        "[ NIL ] [ 11/1 ] RECORD"
    );
    assert_eq!(
        top("[ NIL ] [ 1 ] RECORD -1 SQRT 1 COLLECT [ 1 ] RECORD EQ").await,
        "FALSE"
    );
    // GROUP's answer is a Record under the same rule.
    assert_eq!(
        top("'a' ABSENT 'b' ABSENT 2 COLLECT [ 1 2 ] GROUP ENTRIES 1 GET").await,
        "[ [ 1/1 2/1 ] ]"
    );
}

/// A Record inside a Vector lifts like one at the top, whichever Word family
/// meets it and whether the other operand is a leaf or a Vector
/// (LANG.COLLECTIONS.LIFT: "Every Word lifts by this one rule"). `ADD` and
/// `MIN` used to refuse it as a non-numeric lane, and every Word refused it
/// beside a Vector, while `LT` beside a leaf entered it.
#[tokio::test]
async fn a_record_inside_a_vector_lifts_in_every_family() {
    let r = "[ 'a' ] [ 1 ] RECORD 1 COLLECT";
    for (tail, expected) in [
        ("2 ADD", "[ 'a' ] [ 3/1 ] RECORD 1 COLLECT"),
        ("[ 2 ] ADD", "[ 'a' ] [ 3/1 ] RECORD 1 COLLECT"),
        ("2 MIN", "[ 'a' ] [ 1/1 ] RECORD 1 COLLECT"),
        ("[ 2 ] MIN", "[ 'a' ] [ 1/1 ] RECORD 1 COLLECT"),
        ("2 LT", "[ 'a' ] [ TRUE ] RECORD 1 COLLECT"),
        ("[ 2 ] LT", "[ 'a' ] [ TRUE ] RECORD 1 COLLECT"),
    ] {
        assert_eq!(top(&format!("{r} {tail}")).await, expected, "{tail}");
    }
}

/// Every Word that walks a Vector walks a Record as the Vector of its values,
/// in key order (LANG.RECORDS.STRUCTURE). Only `MAP` used to, and `FILTER`,
/// `FOLD`, `SCAN` and `LENGTH` refused a Record as `nonVector`.
#[tokio::test]
async fn every_walking_word_walks_a_record_by_its_values() {
    let r = "[ 'a' 'b' 'c' ] [ 1 2 3 ] RECORD";
    for (tail, expected) in [
        ("[ 1 GT ] FILTER", "[ 'b' 'c' ] [ 2/1 3/1 ] RECORD"),
        ("[ 9 GT ] FILTER", "[ ] [ ] RECORD"),
        ("0 [ ADD ] FOLD", "6/1"),
        ("0 [ ADD ] SCAN", "[ 'a' 'b' 'c' ] [ 1/1 3/1 6/1 ] RECORD"),
        ("LENGTH", "3/1"),
        ("[ 1 ADD ] MAP", "[ 'a' 'b' 'c' ] [ 2/1 3/1 4/1 ] RECORD"),
    ] {
        assert_eq!(top(&format!("{r} {tail}")).await, expected, "{tail}");
    }
}

/// A refused walk over a Record leaves its operands as they were.
#[tokio::test]
async fn a_refused_walk_over_a_record_puts_the_record_back() {
    for tail in ["[ 1 ADD ] FILTER", "0 [ ADD ADD ] FOLD", "[ 1 2 ] MAP"] {
        let mut interp = Interpreter::new();
        let source = format!("[ 'a' ] [ 1 ] RECORD {tail}");
        assert!(interp.execute(&source).await.is_err(), "{tail}");
        assert_eq!(
            format!("{}", interp.stack[0]),
            "[ 'a' ] [ 1/1 ] RECORD",
            "{tail}"
        );
    }
}
