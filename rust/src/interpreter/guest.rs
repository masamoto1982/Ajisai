//! Ajisai as a guest language of Rikyu Builder (spec/gui-semantics.md, Sheet).
//!
//! Rikyu Builder keeps everything a sheet is — its shapes' names, the order
//! they are worked out in, circular references, labels and how a value is
//! written — the same whatever language its formulas are written in. What
//! only the language can do is asked of it through four calls, which every
//! guest language answers alike:
//!
//! - `read`: the names a formula refers to that the language does not
//!   itself define, and whether the text is plain words rather than code;
//! - `evaluate`: the formula's one value, given the value of each name it
//!   refers to, worked out apart from the session;
//! - `rename`: the formula with the references Rikyu Builder names rewritten,
//!   quoted text left alone;
//! - `reserved`: whether a name already means something in the language,
//!   so no shape may take it.
//!
//! A reference's value is put where the name was written before the
//! formula runs, so `price qty MUL` finds each value where its name stands,
//! inside a Vector or a block too.

use std::collections::HashMap;

use super::Interpreter;
use crate::types::{Token, Value};

/// What a formula refers to, as `read` answers it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormulaRead {
    /// Each name it writes that no Word has, as written, once, in order.
    pub names: Vec<String>,
    /// Whether every word it writes names nothing (`Unit price`): words,
    /// not code.
    pub plain: bool,
}

impl Interpreter {
    /// The names `text` refers to that no Word defines, or why it cannot
    /// be read.
    pub fn read_formula(&self, text: &str) -> Result<FormulaRead, String> {
        let tokens = crate::tokenizer::tokenize(text)?;
        let mut names: Vec<String> = Vec::new();
        let mut plain = !tokens.is_empty();
        for token in &tokens {
            let Token::Symbol(name) = token else {
                plain = false;
                continue;
            };
            if self.resolve_word(name.as_str()).is_some()
                || super::builder::is_builder_form(name.as_str())
            {
                plain = false;
                continue;
            }
            let upper = crate::word_name::canonical_word_name(name.as_str());
            if !names
                .iter()
                .any(|seen| crate::word_name::canonical_word_name(seen) == upper)
            {
                names.push(name.as_str().to_string());
            }
        }
        Ok(FormulaRead { names, plain })
    }

    /// Whether a shape may not be named `name`: a Word has it, or it is not
    /// one word of Ajisai.
    pub fn is_reserved_name(&self, name: &str) -> bool {
        match crate::tokenizer::tokenize(name).as_deref() {
            Ok([Token::Symbol(symbol)]) => self.resolve_word(symbol.as_str()).is_some(),
            _ => true,
        }
    }

    /// The one value `text` leaves, each name in `references` (upper-cased)
    /// replaced by its value first, worked out in `scratch`, apart from the
    /// session, and the digits its typed Word writes it with. A formula that
    /// leaves nothing leaves NIL.
    pub fn evaluate_formula(
        scratch: &mut Interpreter,
        text: &str,
        references: &HashMap<String, Value>,
    ) -> Result<(Value, Option<u8>), String> {
        Self::evaluate_formula_in(scratch, text, references, None)
    }

    /// [`Self::evaluate_formula`], a failure inside one of `library`'s
    /// Words led by the shared code's line that defines it.
    pub fn evaluate_formula_in(
        scratch: &mut Interpreter,
        text: &str,
        references: &HashMap<String, Value>,
        library: Option<&Library>,
    ) -> Result<(Value, Option<u8>), String> {
        scratch.stack.clear();
        scratch.set_stack_display_scales(&[]);
        let ran = scratch.execute_rewritten(text, |source| {
            for index in 0..source.tokens.len() {
                let Token::Symbol(name) = &source.tokens[index] else {
                    continue;
                };
                let upper = crate::word_name::canonical_word_name(name.as_str());
                if let Some(value) = references.get(upper.as_ref()) {
                    source.tokens[index] = Token::Value(Box::new(value.clone()));
                    source.firsts[index] = u32::MAX;
                }
            }
            Ok(())
        });
        if !scratch.dictionary_changes_this_run.is_empty() {
            return Err("A formula cannot change the dictionary".to_string());
        }
        if let Err(error) = ran {
            let message = as_written(text, error.to_string());
            return Err(match library {
                Some(library) => library.locate(scratch, &error, message),
                None => message,
            });
        }
        let scales = scratch.stack_display_scales();
        match scratch.get_stack().as_slice() {
            [] => Ok((Value::nil(), None)),
            [value] => Ok((value.clone(), scales.first().copied().flatten())),
            many => Err(format!(
                "A shape holds one value; this formula leaves {}",
                many.len()
            )),
        }
    }

    /// An interpreter that shares this one's dictionary and ceilings and
    /// nothing else, where formulas are worked out apart from the session.
    pub fn scratch(&self) -> Interpreter {
        let mut scratch = Interpreter::new();
        scratch.user_words = self.user_words.clone();
        scratch.dependents = self.dependents.clone();
        scratch.set_runtime_limits(*self.runtime_limits());
        scratch.set_max_execution_steps(self.max_execution_steps());
        scratch.bump_dictionary_epoch();
        scratch
    }

    /// Which dictionary this one is: it changes whenever a Word is defined
    /// or deleted, so a scratch made before is stale after.
    pub fn dictionary_generation(&self) -> u64 {
        self.dictionary_epoch
    }
}

/// A workbook's shared code (spec/gui-semantics.md, Sheet): the Words every
/// formula may call, kept with the workbook rather than with the session,
/// so a workbook works out the same wherever it is opened. Formulas see the
/// Core, Rikyu Builder's common functions and these Words, and nothing else.
pub struct Library {
    /// The Core and the shared code's Words, nothing run besides.
    words: Interpreter,
    /// The line each Word's definition starts on, by its upper-cased name.
    lines: HashMap<String, u32>,
}

/// Rikyu Builder's common functions (spec/gui-semantics.md, Sheet), as Ajisai
/// Words: the same names and meanings every guest language is given, so a
/// workbook reads alike whatever its language. Each counts as Ajisai counts,
/// from 0.
const COMMON: &str = "\
[ OVER NIL? ROT ROT SWAP SELECT ] 'COALESCE' DEF
[ 3 COLLECT [ '_LE_G' '_LE_R' '_LE_C' ] BIND _LE_R 0 LT NOT _LE_C 0 LT NOT AND _LE_G _LE_R GET _LE_C GET NIL SELECT ] 'CELL' DEF
[ 2 COLLECT [ '_LE_K' '_LE_N' ] BIND _LE_K 'pressed' GET [ _LE_N EQ ] FILTER LENGTH 0 GT ] 'PRESSED' DEF
[ SELECT ] 'CHOOSE' DEF
";

/// Rikyu Builder's dates and times (spec/gui-semantics.md, Sheet;
/// `src/rikyu-builder/time-values.ts`), common functions as the four above
/// are: `{ timestamp: s }`, `{ datetime: s }`, `{ date: n }` and
/// `{ time: s }`, none holding a time zone, and a time zone a value of its
/// own, read from a shape, which every conversion between an instant and
/// a calendar's name for it is given. Seconds stay exact.
const TIME: &str = include_str!("guest_time.ajisai");

/// The Core and the common functions, with `limits_from`'s ceilings.
fn common_words(limits_from: Option<&Interpreter>) -> Interpreter {
    let mut words = Interpreter::new();
    if let Some(limits) = limits_from {
        words.set_runtime_limits(*limits.runtime_limits());
        words.set_max_execution_steps(limits.max_execution_steps());
    }
    words
        .execute_rewritten(COMMON, |_| Ok(()))
        .expect("the common functions are Ajisai");
    words
        .execute_rewritten(TIME, |_| Ok(()))
        .expect("the date and time functions are Ajisai");
    words
}

impl Library {
    /// No shared code: the Core and the common functions alone.
    pub fn empty() -> Self {
        Library {
            words: common_words(None),
            lines: HashMap::new(),
        }
    }

    /// The Words `code` defines, or why it cannot be used, its line named
    /// (`Shared code line 3: …`). Shared code defines Words and leaves
    /// nothing: a value left on the stack is refused.
    pub fn load(code: &str, limits_from: &Interpreter) -> Result<Self, String> {
        let mut words = common_words(Some(limits_from));
        let lines = definition_lines(code).map_err(|error| format!("Shared code: {error}"))?;
        if let Err(error) = words.execute_rewritten(code, |_| Ok(())) {
            return Err(match words.current_source_position() {
                Some(span) => format!("Shared code line {}: {error}", span.line),
                None => format!("Shared code: {error}"),
            });
        }
        let left = words.get_stack().len();
        if left > 0 {
            return Err(format!(
                "Shared code defines Words and leaves nothing; it leaves {left} value{}",
                if left == 1 { "" } else { "s" }
            ));
        }
        Ok(Library { words, lines })
    }

    /// The Core and the shared code's Words, which formulas read.
    pub fn words(&self) -> &Interpreter {
        &self.words
    }

    /// `message` led by where the shared code failed: the line the
    /// innermost failing Word's definition starts on and its name.
    fn locate(
        &self,
        scratch: &Interpreter,
        error: &crate::error::AjisaiError,
        message: String,
    ) -> String {
        let Some(word) = scratch.innermost_user_word_for(error) else {
            return message;
        };
        match self.lines.get(word) {
            Some(line) => format!("Shared code line {line} ({word}): {message}"),
            None => message,
        }
    }
}

/// The line each `[ … ] 'NAME' DEF` in `code` starts on, by the upper-cased
/// name: where its opening bracket stands.
fn definition_lines(code: &str) -> Result<HashMap<String, u32>, String> {
    let (tokens, spans) = crate::tokenizer::tokenize_with_spans(code)?;
    let mut opens: Vec<usize> = Vec::new();
    let mut last_closed: Option<usize> = None;
    let mut lines = HashMap::new();
    for (index, token) in tokens.iter().enumerate() {
        match token {
            Token::VectorStart => opens.push(index),
            Token::VectorEnd => {
                let open = opens.pop();
                if opens.is_empty() {
                    last_closed = open;
                }
            }
            Token::Symbol(name)
                if opens.is_empty() && name.as_str().eq_ignore_ascii_case("DEF") =>
            {
                if let (Some(open), Some(Token::String(word))) = (
                    last_closed,
                    index.checked_sub(1).and_then(|at| tokens.get(at)),
                ) {
                    let upper = crate::word_name::canonical_word_name(word).into_owned();
                    lines.insert(upper, spans[open].line);
                }
            }
            _ => {}
        }
    }
    Ok(lines)
}

/// `message` with the unknown word it names spelled as `text` writes it:
/// Ajisai reads names ignoring case and says them upper-cased, but a
/// shape's formula is the writer's own text, so its message keeps their
/// spelling (`Unknown word: Sheet2.cost`, not `SHEET2.COST`).
fn as_written(text: &str, message: String) -> String {
    const UNKNOWN: &str = "Unknown word: ";
    let Some(rest) = message.strip_prefix(UNKNOWN) else {
        return message;
    };
    let name_end = rest.find(char::is_whitespace).unwrap_or(rest.len());
    let named = &rest[..name_end];
    let Ok((tokens, _)) = crate::tokenizer::tokenize_with_spans(text) else {
        return message;
    };
    let written = tokens.iter().find_map(|token| match token {
        Token::Symbol(name)
            if crate::word_name::canonical_word_name(name.as_str()) == named
                && name.as_str() != named =>
        {
            Some(name.as_str().to_string())
        }
        _ => None,
    });
    match written {
        Some(spelled) => format!("{UNKNOWN}{spelled}{}", &rest[name_end..]),
        None => message,
    }
}

/// `text` with each reference that `replacements` names written as it
/// says: a key is a reference as `read` reports it (`price`,
/// `Sheet1.price`), compared ignoring case, and its value the whole
/// reference to write instead (`cost`, `Sheet1.cost`). Rikyu Builder decides
/// which references a rename reaches, as only it knows which sheet a
/// formula stands on; the language only finds them. Quoted text and
/// comments are left as they are. Text that cannot be read is returned
/// unchanged.
pub fn rename_in_formula(text: &str, replacements: &HashMap<String, String>) -> String {
    let Ok((tokens, spans)) = crate::tokenizer::tokenize_with_spans(text) else {
        return text.to_string();
    };
    let replacements: HashMap<String, &str> = replacements
        .iter()
        .map(|(from, to)| {
            (
                crate::word_name::canonical_word_name(from).into_owned(),
                to.as_str(),
            )
        })
        .collect();
    let starts = line_starts(text);
    let mut edits: Vec<(usize, usize, &str)> = Vec::new();
    for (token, span) in tokens.iter().zip(&spans) {
        let Token::Symbol(name) = token else {
            continue;
        };
        let written = name.as_str();
        let Some(&renamed) =
            replacements.get(crate::word_name::canonical_word_name(written).as_ref())
        else {
            continue;
        };
        if renamed == written {
            continue;
        }
        let Some(start) = byte_at(text, &starts, span.line, span.column) else {
            continue;
        };
        if text[start..].starts_with(written) {
            edits.push((start, start + written.len(), renamed));
        }
    }
    let mut out = text.to_string();
    for (start, end, renamed) in edits.into_iter().rev() {
        out.replace_range(start..end, renamed);
    }
    out
}

fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0)
        .chain(text.match_indices('\n').map(|(at, _)| at + 1))
        .collect()
}

/// The byte where the character at `line`, `column` (both from 1) starts.
fn byte_at(text: &str, starts: &[usize], line: u32, column: u32) -> Option<usize> {
    let start = *starts.get(usize::try_from(line).ok()?.checked_sub(1)?)?;
    let skip = usize::try_from(column).ok()?.checked_sub(1)?;
    text[start..]
        .char_indices()
        .nth(skip)
        .map(|(at, _)| start + at)
        .or_else(|| (skip == text[start..].chars().count()).then_some(text.len()))
}
