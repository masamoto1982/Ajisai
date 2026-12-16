//! Rikyu Builder's dates and times as Ajisai Words (`guest_time.ajisai`): the
//! same cases `src/guests/lua/lua-guest.test.ts` and
//! `src/rikyu-builder/time-values.test.ts` check, so every guest agrees.

use std::collections::HashMap;

use crate::interpreter::guest::Library;
use crate::interpreter::Interpreter;

/// New York's offsets around 2023's two changes (as the browser gives them).
const NEW_YORK: &str = "{ zone: 'America/New_York' from: [ -2208988800 1678604400 1699164000 ] offset: [ -18000 -14400 -18000 ] }";
const TOKYO: &str = "{ zone: 'Asia/Tokyo' from: [ -2208988800 ] offset: [ 32400 ] }";

fn shown(text: &str) -> String {
    let library = Library::empty();
    let mut scratch = library.words().scratch();
    let text = text.replace("NY", NEW_YORK).replace("TOKYO", TOKYO);
    match Interpreter::evaluate_formula_in(&mut scratch, &text, &HashMap::new(), Some(&library)) {
        Ok((value, _)) => value.to_string(),
        Err(error) => format!("error: {error}"),
    }
}

#[test]
fn civil_values_are_made_from_their_parts_and_give_them_back() {
    assert_eq!(
        shown("[ 2023 12 2 ] AS-DATE"),
        "[ 'date' ] [ 19693/1 ] RECORD"
    );
    assert_eq!(
        shown("[ 1970 1 1 ] AS-DATE TIME-PARTS"),
        "[ 1970/1 1/1 1/1 ]"
    );
    assert_eq!(
        shown("[ 1969 12 31 23 59 30 ] AS-DATETIME TIME-PARTS"),
        "[ 1969/1 12/1 31/1 23/1 59/1 30/1 ]"
    );
    assert_eq!(
        shown("[ 12 30 1/3 ] AS-TIME TIME-PARTS"),
        "[ 12/1 30/1 1/3 ]"
    );
    assert_eq!(
        shown("[ 2023 12 2 ] AS-DATE [ 9 0 ] AS-TIME 2 COLLECT AS-DATETIME TIME-PARTS"),
        "[ 2023/1 12/1 2/1 9/1 0/1 0/1 ]"
    );
    assert_eq!(
        shown("[ 2023 12 2 18 0 0 ] AS-DATETIME AS-DATE TIME-PARTS"),
        "[ 2023/1 12/1 2/1 ]"
    );
    assert_eq!(
        shown("[ 2023 12 2 18 0 0 ] AS-DATETIME AS-TIME TIME-PARTS"),
        "[ 18/1 0/1 0/1 ]"
    );
    assert_eq!(shown("[ 2024 2 29 ] AS-DATE DAY-OF-WEEK"), "4/1");
    assert_eq!(shown("NIL AS-DATE"), "NIL");
}

#[test]
fn a_part_out_of_its_range_is_refused() {
    assert_eq!(
        shown("[ 2023 2 29 ] AS-DATE"),
        "error: that month has no such day"
    );
    assert_eq!(
        shown("[ 2023 13 1 ] AS-DATE"),
        "error: a month is from 1 to 12"
    );
    assert_eq!(shown("[ 24 0 ] AS-TIME"), "error: an hour is from 0 to 23");
}

#[test]
fn a_time_zone_turns_an_instant_into_a_datetime_and_back() {
    assert_eq!(
        shown("{ timestamp: 1701486000 } TOKYO TO-DATETIME TIME-PARTS"),
        "[ 2023/1 12/1 2/1 12/1 0/1 0/1 ]"
    );
    assert_eq!(
        shown("[ 2023 12 2 12 0 0 ] AS-DATETIME TOKYO TO-TIMESTAMP"),
        "[ 'timestamp' ] [ 1701486000/1 ] RECORD"
    );
    assert_eq!(
        shown("[ 2023 12 2 ] AS-DATE TOKYO TO-TIMESTAMP"),
        "[ 'timestamp' ] [ 1701442800/1 ] RECORD"
    );
    // A time the clocks skip names the instant as long after the change as it is written after it.
    assert_eq!(
        shown("[ 2023 3 12 2 30 0 ] AS-DATETIME NY TO-TIMESTAMP"),
        "[ 'timestamp' ] [ 1678606200/1 ] RECORD"
    );
    // A time the clocks pass twice names the earlier instant.
    assert_eq!(
        shown("[ 2023 11 5 1 30 0 ] AS-DATETIME NY TO-TIMESTAMP"),
        "[ 'timestamp' ] [ 1699162200/1 ] RECORD"
    );
    assert_eq!(
        shown("{ timestamp: 1699165800 } NY TO-DATETIME TIME-PARTS"),
        "[ 2023/1 11/1 5/1 1/1 30/1 0/1 ]"
    );
    // An instant keeps any fraction of a second.
    assert_eq!(
        shown("{ timestamp: 1/3 } TOKYO TO-DATETIME TIME-PARTS"),
        "[ 1970/1 1/1 1/1 9/1 0/1 1/3 ]"
    );
}

#[test]
fn a_timestamp_is_never_read_as_a_calendar_without_a_time_zone() {
    for text in [
        "{ timestamp: 0 } TIME-PARTS",
        "{ timestamp: 0 } AS-DATE",
        "{ timestamp: 0 } DAY-OF-WEEK",
        "{ timestamp: 0 } 1 ADD-MONTHS",
    ] {
        assert!(shown(text).starts_with("error: a timestamp is an instant and has no date or hour until a time zone names it"), "{text}");
    }
    assert!(shown("{ timestamp: 0 } 1 ADD-DAYS")
        .starts_with("error: a day is not always 86400 seconds"));
    assert!(shown("{ timestamp: 0 } { datetime: 0 } SECONDS-BETWEEN")
        .starts_with("error: a timestamp and a datetime"));
    assert_eq!(
        shown("{ timestamp: 0 } 'Asia/Tokyo' TO-DATETIME"),
        "error: TO-DATETIME needs a time zone: a shape where one is typed, such as Asia/Tokyo, UTC or +09:00"
    );
}

#[test]
fn dates_and_times_move_and_measure() {
    assert_eq!(
        shown("[ 2024 1 31 ] AS-DATE 1 ADD-MONTHS TIME-PARTS"),
        "[ 2024/1 2/1 29/1 ]"
    );
    assert_eq!(
        shown("[ 2024 1 31 10 0 0 ] AS-DATETIME -13 ADD-MONTHS TIME-PARTS"),
        "[ 2022/1 12/1 31/1 10/1 0/1 0/1 ]"
    );
    assert_eq!(
        shown("[ 2023 12 31 ] AS-DATE 1 ADD-DAYS TIME-PARTS"),
        "[ 2024/1 1/1 1/1 ]"
    );
    assert_eq!(
        shown("{ time: 80000 } 10000 ADD-SECONDS TIME-PARTS"),
        "[ 1/1 0/1 0/1 ]"
    );
    assert_eq!(
        shown("{ timestamp: 5 } 1/2 ADD-SECONDS"),
        "[ 'timestamp' ] [ 11/2 ] RECORD"
    );
    assert_eq!(
        shown("{ timestamp: 5 } { timestamp: 7/2 } SECONDS-BETWEEN"),
        "-3/2"
    );
    assert_eq!(
        shown("[ 2023 1 1 ] AS-DATE [ 2024 1 1 ] AS-DATE DAYS-BETWEEN"),
        "365/1"
    );
}

#[test]
fn the_date_and_time_words_are_reserved() {
    let library = Library::empty();
    for name in [
        "as-date",
        "to-datetime",
        "to-timestamp",
        "time-parts",
        "add-months",
        "seconds-between",
        "day-of-week",
    ] {
        assert!(library.words().is_reserved_name(name), "{name}");
    }
    assert!(!library.words().is_reserved_name("date"));
    assert!(!library.words().is_reserved_name("time"));
}
