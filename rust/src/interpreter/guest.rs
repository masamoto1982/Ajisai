//! Ajisai as a guest language of Layout Eq (spec/gui-semantics.md, Sheet).
//!
//! Layout Eq keeps everything a sheet is — its shapes' names, the order
//! they are worked out in, circular references, labels and how a value is
//! written — the same whatever language its formulas are written in. What
//! only the language can do is asked of it through four calls, which every
//! guest language answers alike:
//!
//! - `read`: the names a formula refers to that the language does not
//!   itself define, and whether the text is plain words rather than code;
//! - `evaluate`: the formula's one value, given the value of each name it
//!   refers to, worked out apart from the session;
//! - `rename`: the formula with the references Layout Eq names rewritten,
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
            if self.resolve_word(name.as_str()).is_some() {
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
        ran.map_err(|error| as_written(text, error.to_string()))?;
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
/// reference to write instead (`cost`, `Sheet1.cost`). Layout Eq decides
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
