//! One-line repairs appended to a diagnosis message.
//!
//! The error object a host reads is fixed (`category`, `resource`, `word`,
//! `line`, `column` — docs/dev/agent-cli-output-contract.md); a hint lives only
//! in the human-readable message, which LANG.OBSERVATION.DIAGNOSIS lets evolve.
//! No program behavior and no protocol field depends on it.
//!
//! Two questions are answered here:
//!
//! * A name that resolves to nothing: the line of current Ajisai that does
//!   what it meant — a retired Word's phrase from `spec/retired-words.json`,
//!   or an idiom from another language from [`FOREIGN_IDIOMS`] — and failing
//!   both, the Core names within a typo's distance of it.
//! * A Core Word called with too few operands or with an operand of the wrong
//!   domain: the Word's own one-line example (`documentation.syntax` in
//!   `spec/words.json`), preceded where a Word is commonly mistaken for
//!   another by a pointer to the right one ([`MISTAKEN_DOMAIN`]). A Word
//!   refused for its operands' shapes gets a pointer only where the refusal
//!   is a known misreading of what the Word does ([`MISTAKEN_SHAPE`]).
//!
//! Every example here is run by `diagnostic_hint_tests`, so a hint is
//! verified Ajisai rather than prose that resembles it.

use std::collections::HashMap;
use std::sync::OnceLock;

use crate::kernel::generated::{generated_word, GENERATED_WORDS};

/// Names from other languages a writer reaches for, each with what to do
/// instead and one runnable line that does it. A name here is never a Core
/// Word (`diagnostic_hint_tests` asserts it).
pub(crate) const FOREIGN_IDIOMS: &[(&str, &str, &str)] = &[
    (
        "ELSE",
        "write both branches as blocks after the truth, then IF",
        "1 2 LT [ 'yes' ] [ 'no' ] IF",
    ),
    (
        "THEN",
        "write both branches as blocks after the truth, then IF",
        "1 2 LT [ 'yes' ] [ 'no' ] IF",
    ),
    (
        "WHILE",
        "walk a finite Vector with EACH, or with MAP, FILTER, FOLD or SCAN",
        "0 1 5 RANGE [ ADD ] EACH",
    ),
    (
        "LOOP",
        "walk a finite Vector with EACH, or with MAP, FILTER, FOLD or SCAN",
        "0 1 5 RANGE [ ADD ] EACH",
    ),
    (
        "FOR",
        "walk a finite Vector with EACH, or with MAP, FILTER, FOLD or SCAN",
        "0 1 5 RANGE [ ADD ] EACH",
    ),
    ("SUM", "fold with ADD from 0", "[ 1 2 3 ] 0 [ ADD ] FOLD"),
    (
        "PRODUCT",
        "fold with MUL from 1",
        "[ 1 2 3 4 ] 1 [ MUL ] FOLD",
    ),
    ("LEN", "the Word is LENGTH", "[ 1 2 3 ] LENGTH"),
    ("SIZE", "the Word is LENGTH", "[ 1 2 3 ] LENGTH"),
    (
        "COUNT",
        "LENGTH counts elements; TALLY counts each distinct one",
        "[ 1 2 3 ] LENGTH",
    ),
    ("APPEND", "CONCAT joins two Vectors", "[ 1 2 ] [ 3 ] CONCAT"),
    ("PUSH", "CONCAT joins two Vectors", "[ 1 2 ] [ 3 ] CONCAT"),
    (".", "PRINT writes a value to the output", "'hi' PRINT"),
    ("+", "Words are spelled out", "1 2 ADD"),
    ("-", "Words are spelled out", "5 2 SUB"),
    ("*", "Words are spelled out", "2 3 MUL"),
    ("/", "Words are spelled out", "1 3 DIV"),
    ("=", "Words are spelled out", "1 1 EQ"),
    ("<", "Words are spelled out", "1 2 LT"),
    (">", "Words are spelled out", "2 1 GT"),
    ("LET", "name a value with BIND", "5 'X' BIND X 1 ADD"),
    ("SET", "name a value with BIND", "5 'X' BIND X 1 ADD"),
    ("VAR", "name a value with BIND", "5 'X' BIND X 1 ADD"),
    (
        ":",
        "define a Word with a body Vector, a name and DEF",
        "[ 2 MUL ] 'DOUBLE' DEF 21 DOUBLE",
    ),
    (
        "DEFINE",
        "define a Word with a body Vector, a name and DEF",
        "[ 2 MUL ] 'DOUBLE' DEF 21 DOUBLE",
    ),
    // Forth's own names (the stack words DUP DROP SWAP OVER ROT, and IF, are
    // Core): each with the Ajisai that does what it does.
    ("NIP", "the phrasebook's NIP is SWAP DROP", "1 2 SWAP DROP"),
    (
        "TUCK",
        "the phrasebook's TUCK is SWAP OVER",
        "1 2 SWAP OVER",
    ),
    ("-ROT", "the phrasebook's -ROT is ROT ROT", "1 2 3 ROT ROT"),
    (
        "2DUP",
        "the phrasebook's 2DUP is OVER OVER",
        "1 2 OVER OVER",
    ),
    (
        "2DROP",
        "the phrasebook's 2DROP is DROP DROP",
        "1 2 DROP DROP",
    ),
    (
        "2SWAP",
        "name the values with BIND, the top one first",
        "1 2 3 4 'D' BIND 'C' BIND 'B' BIND 'A' BIND C D A B",
    ),
    (
        "PICK",
        "reach below the top with OVER, or name the values with BIND",
        "1 2 3 'C' BIND 'B' BIND 'A' BIND A B C A",
    ),
    (
        ">R",
        "set a value aside by naming it with BIND",
        "1 2 'X' BIND 3 ADD X",
    ),
    (
        "R>",
        "set a value aside by naming it with BIND",
        "1 2 'X' BIND 3 ADD X",
    ),
    (
        "VARIABLE",
        "a value is never overwritten; name one with BIND, and a changed one anew",
        "5 'X' BIND X 1 ADD 'Y' BIND Y",
    ),
    (
        "!",
        "a value is never overwritten; name one with BIND, and a changed one anew",
        "5 'X' BIND X 1 ADD 'Y' BIND Y",
    ),
    (
        "@",
        "a name bound with BIND pushes its value",
        "5 'X' BIND X",
    ),
    (
        "CONSTANT",
        "a Word that takes nothing is a constant",
        "[ 42 ] 'ANSWER' DEF ANSWER",
    ),
    (
        ";",
        "define a Word with a body Vector, a name and DEF",
        "[ 2 MUL ] 'DOUBLE' DEF 21 DOUBLE",
    ),
    ("NEGATE", "multiply by -1", "5 -1 MUL"),
    ("INVERT", "NOT negates a truth value", "TRUE NOT"),
    ("<>", "EQ, then NOT", "1 2 EQ NOT"),
    ("<=", "GT, then NOT", "1 2 GT NOT"),
    (">=", "LT, then NOT", "2 1 LT NOT"),
    ("0=", "compare with 0", "5 0 EQ"),
    ("0<", "compare with 0", "5 0 LT"),
    ("0>", "compare with 0", "5 0 GT"),
    ("1+", "add 1", "5 1 ADD"),
    ("1-", "subtract 1", "5 1 SUB"),
    (
        "/MOD",
        "DIV is exact; DIV FLOOR is the quotient, OVER OVER DIV FLOOR MUL SUB the remainder",
        "7 2 DIV FLOOR",
    ),
    (
        "*/",
        "DIV is exact, so MUL then DIV loses nothing",
        "7 2 MUL 3 DIV",
    ),
    (
        "BEGIN",
        "every loop walks a finite Vector, so every program ends; walk a RANGE with EACH",
        "0 1 5 RANGE [ ADD ] EACH",
    ),
    (
        "UNTIL",
        "every loop walks a finite Vector, so every program ends; walk a RANGE with EACH",
        "0 1 5 RANGE [ ADD ] EACH",
    ),
    (
        "REPEAT",
        "every loop walks a finite Vector, so every program ends; walk a RANGE with EACH",
        "0 1 5 RANGE [ ADD ] EACH",
    ),
    (
        "DO",
        "walk a RANGE with EACH: each element is pushed, then the body runs",
        "0 0 9 RANGE [ ADD ] EACH",
    ),
    (
        "I",
        "with EACH, the element is on top of the stack when the body runs",
        "0 0 9 RANGE [ ADD ] EACH",
    ),
    (
        "RECURSE",
        "a Word never calls itself, so every program ends; walk a RANGE with EACH or FOLD",
        "1 1 5 RANGE [ MUL ] EACH",
    ),
    ("CR", "PRINT writes a value to the output", "'hi' PRINT"),
    ("EMIT", "PRINT writes a value to the output", "'hi' PRINT"),
];

/// A Core Word given an operand of a domain it does not read, where what the
/// writer meant is a different Word: `(word, condition, got, pointer)`. The
/// pointer leads the Word's own example, and its backticked line is run by
/// `diagnostic_hint_tests` like every other.
pub(crate) const MISTAKEN_DOMAIN: &[(&str, &str, &str, &str)] = &[
    ("CONCAT", "nonVector", "String", "Strings are joined by JOIN over a Vector of them: `'a' 'b' 2 COLLECT JOIN`"),
    ("JOIN", "nonVector", "String", "JOIN reads one Vector of Strings and takes no separator; put it between the parts first: `[ 'a' 'b' ] [ 'E' BIND ', ' E 2 COLLECT ] MAP FLATTEN [ 1 NIL ] SLICE JOIN`"),
    // A name written inside [ ] stays a name (a Symbol): the value it names is gathered by { }.
    ("JOIN", "nonText", "Symbol", "a name inside [ ] stays a name; { } gathers the value it names: `'2026' 'Y' BIND { Y '年' } JOIN`"),
    ("GET", "nonContainer", "String", "a String is not a Vector of characters; take them with CHARS first: `'abc' CHARS 1 GET`"),
    ("LENGTH", "nonVector", "String", "a String is not a Vector of characters; take them with CHARS first: `'abc' CHARS LENGTH`"),
    // A number in truth position: Forth's flags are numbers, Ajisai's truth
    // values are their own domain (LANG.VALUES.DISJOINT).
    ("IF", "nonTruthValue", "Scalar", "a number is not a truth value; compare to make one: `5 0 GT [ 'positive' ] [ 'not positive' ] IF`"),
    ("AND", "nonTruthValue", "Scalar", "a number is not a truth value; compare to make one: `5 0 GT 5 9 LT AND`"),
    ("NOT", "nonTruthValue", "Scalar", "a number is not a truth value; compare to make one: `5 0 EQ NOT`"),
    ("SLICE", "nonVector", "String", "a String is not a Vector of characters; take them with CHARS first: `'abc' CHARS [ NIL NIL -1 ] SLICE JOIN`"),
];

/// A Core Word refused for its operands' shapes or count, where the refusal usually
/// means the writer read the Word as doing something it does not:
/// `(word, condition, pointer)`. The pointer is the whole repair, and its
/// backticked line is run by `diagnostic_hint_tests`.
///
/// SELECT lifts over its truth operand alone: a Vector of truths chooses lane
/// by lane and needs candidates of its shape, while one truth chooses a whole
/// value. Choosing whole Vectors of different lengths by a Vector of truths is
/// `shapeMismatch`.
pub(crate) const MISTAKEN_SHAPE: &[(&str, &str, &str)] = &[
    (
        "SELECT",
        "shapeMismatch",
        "a Vector of truths chooses lane by lane, so the candidates need its shape; one truth chooses a whole value, whatever its shape: `FALSE [ 1 2 3 ] [ 9 ] SELECT`",
    ),
    // Forth's `flag IF … ELSE … THEN` reaches IF with the truth alone.
    (
        "IF",
        "stackUnderflow",
        "IF comes after the truth and both branches, each a block: `1 2 LT [ 'yes' ] [ 'no' ] IF`",
    ),
    // RECORD takes every key, then every value: keys and values written in
    // turn in one Vector read a value below it as the keys (a Rikyu Builder game
    // trial, 2026-12-13).
    (
        "RECORD",
        "duplicateKey",
        "RECORD takes a Vector of every key, then a Vector of every value, paired by position: `[ 'held' 'pressed' ] [ [ ] [ 'ArrowLeft' ] ] RECORD`",
    ),
    (
        "RECORD",
        "shapeMismatch",
        "RECORD takes a Vector of every key, then a Vector of every value, paired by position: `[ 'held' 'pressed' ] [ [ ] [ 'ArrowLeft' ] ] RECORD`",
    ),
];

/// The retired names that have a phrase, read once from the retired-word list.
fn retired_phrases() -> &'static HashMap<String, String> {
    static PHRASES: OnceLock<HashMap<String, String>> = OnceLock::new();
    PHRASES.get_or_init(|| {
        let spec: serde_json::Value =
            serde_json::from_str(include_str!("../../spec/retired-words.json"))
                .expect("spec/retired-words.json is valid JSON");
        let mut phrases = HashMap::new();
        for group in spec["groups"].as_array().into_iter().flatten() {
            for (name, phrase) in group["phrases"].as_object().into_iter().flatten() {
                if let Some(phrase) = phrase.as_str() {
                    phrases.insert(name.clone(), phrase.to_string());
                }
            }
        }
        phrases
    })
}

/// What to write instead of `name`, a name that resolved to nothing — or
/// `None` when nothing useful can be said.
pub(crate) fn unknown_word_hint(name: &str) -> Option<String> {
    let upper = name.to_uppercase();
    if let Some(phrase) = retired_phrases().get(&upper) {
        return Some(format!("written as a phrase, for example `{phrase}`"));
    }
    if let Some((_, advice, example)) = FOREIGN_IDIOMS.iter().find(|(n, _, _)| *n == upper) {
        return Some(format!("{advice}: `{example}`"));
    }
    match suggest_core_words(name).as_slice() {
        [] => None,
        [only] => Some(format!("did you mean {only}?")),
        [rest @ .., last] => Some(format!("did you mean {} or {last}?", rest.join(", "))),
    }
}

/// The repair for a Core Word that failed for want of operands, for an
/// operand of the wrong domain or for operands of the wrong shapes: a pointer
/// to what was meant, if the failure is a known confusion, and otherwise —
/// for the first two — the Word's own one-line example.
/// `got` is the domain the message reports, when it reports one.
pub(crate) fn usage_hint(word: &str, condition: &str, got: Option<&str>) -> Option<String> {
    if let Some((_, _, _, pointer)) = MISTAKEN_DOMAIN
        .iter()
        .find(|(w, c, g, _)| *w == word && *c == condition && Some(*g) == got)
    {
        return Some((*pointer).to_string());
    }
    if let Some((_, _, pointer)) = MISTAKEN_SHAPE
        .iter()
        .find(|(w, c, _)| *w == word && *c == condition)
    {
        return Some((*pointer).to_string());
    }
    let reads_operands =
        condition == "stackUnderflow" || (condition.starts_with("non") && condition.len() > 3);
    if !reads_operands {
        return None;
    }
    generated_word(word)
        .and_then(|entry| entry.syntax)
        .map(|syntax| format!("for example `{syntax}`"))
}

/// The domain a declared message names after its final "got ", if any —
/// every declared message is written "expected …, got …".
pub(crate) fn reported_domain(message: &str) -> Option<&str> {
    let (_, tail) = message.rsplit_once("got ")?;
    tail.split(|c: char| !c.is_ascii_alphanumeric()).next()
}

const MAX_CANDIDATES: usize = 3;

/// Core names within a plausible typo distance of `written`, best first:
/// edit distance under a ceiling set by the name's length, at most three, ties
/// broken by name. The ranking is the one `tools/mcp-server/word-candidates.js`
/// answers `word_contract` with; both read
/// `tools/mcp-server/word-candidates.cases.json` as their test cases, so the two
/// cannot drift apart unnoticed.
pub(crate) fn suggest_core_words(written: &str) -> Vec<&'static str> {
    let written = written.trim().to_uppercase();
    let needle: Vec<char> = fold_full_width(&written).chars().collect();
    if needle.is_empty() {
        return Vec::new();
    }
    let ceiling = match needle.len() {
        0..=3 => 1,
        4..=7 => 2,
        _ => 3,
    };
    let mut scored: Vec<(usize, &'static str)> = GENERATED_WORDS
        .iter()
        .map(|word| word.name)
        .filter(|name| *name != written)
        .map(|name| (edit_distance(&needle, name), name))
        .filter(|(distance, _)| *distance <= ceiling)
        .collect();
    scored.sort();
    scored
        .into_iter()
        .take(MAX_CANDIDATES)
        .map(|(_, name)| name)
        .collect()
}

/// Full-width ASCII (what a Japanese input method produces for `ＡＤＤ`) as
/// its ASCII form.
fn fold_full_width(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{FF01}'..='\u{FF5E}' => char::from_u32(c as u32 - 0xFF01 + 0x21).unwrap_or(c),
            _ => c,
        })
        .collect()
}

/// Levenshtein distance, two rows at a time.
fn edit_distance(left: &[char], right: &str) -> usize {
    let right: Vec<char> = right.chars().collect();
    let mut previous: Vec<usize> = (0..=right.len()).collect();
    let mut current = vec![0; right.len() + 1];
    for (i, a) in left.iter().enumerate() {
        current[0] = i + 1;
        for (j, b) in right.iter().enumerate() {
            let substitution = previous[j] + usize::from(a != b);
            current[j + 1] = substitution.min(previous[j + 1] + 1).min(current[j] + 1);
        }
        std::mem::swap(&mut previous, &mut current);
    }
    previous[right.len()]
}

#[cfg(test)]
#[path = "diagnostic_hint_tests.rs"]
mod diagnostic_hint_tests;
