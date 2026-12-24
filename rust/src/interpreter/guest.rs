//! Ajisai as a guest language of Rikyu Builder (spec/gui-semantics.md, Guest language).
//!
//! Rikyu Builder keeps everything a sheet is — its shapes' names, the order
//! they are worked out in, circular references, labels and how a value is
//! written — the same whatever language its formulas are written in. What
//! only the language can do is asked of it through four calls, which every
//! guest language answers alike:
//!
//! - `read`: the names a formula refers to that the language does not
//!   itself define, and whether the text is plain words rather than code;
//!   a name the formula binds itself (`5 'N' BIND`) is its own, never a
//!   reference, as a Lua `local` is;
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
    /// Each name it writes that no Word has and it does not bind itself,
    /// as written, once, in order.
    pub names: Vec<String>,
    /// Each name it binds itself with `BIND` (`'N' BIND`, `[ 'K' 'V' ] BIND`),
    /// as written there, once, in order: its own wherever it is written,
    /// so never a shape's even when a shape has the name.
    pub bound: Vec<String>,
    /// Whether every word it writes names nothing (`Unit price`): words,
    /// not code.
    pub plain: bool,
}

impl Interpreter {
    /// The names `text` refers to that no Word defines and it does not bind
    /// itself, or why it cannot be read. A name the formula binds is its own
    /// wherever it is written, before the `BIND` too, so a shape added
    /// later under that name cannot change what the formula means.
    pub fn read_formula(&self, text: &str) -> Result<FormulaRead, String> {
        let tokens = crate::tokenizer::tokenize(text)?;
        let mut bound: Vec<String> = Vec::new();
        for (at, token) in tokens.iter().enumerate() {
            let Token::Symbol(word) = token else { continue };
            if crate::word_name::canonical_word_name(word.as_str()) != "BIND" {
                continue;
            }
            for name in super::word_contract_flow::bind_operand_names(&tokens, at) {
                if !bound
                    .iter()
                    .any(|seen| seen.to_uppercase() == name.to_uppercase())
                {
                    bound.push(name.to_string());
                }
            }
        }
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
            if bound
                .iter()
                .any(|own| own.to_uppercase() == name.as_str().to_uppercase())
            {
                // Bound by the formula itself: neither a Word nor plain words.
                plain = false;
                continue;
            }
            if !names
                .iter()
                .any(|seen| crate::word_name::canonical_word_name(seen) == upper)
            {
                names.push(name.as_str().to_string());
            }
        }
        Ok(FormulaRead {
            names,
            bound,
            plain,
        })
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
    /// session. A formula that
    /// leaves nothing leaves NIL.
    pub fn evaluate_formula(
        scratch: &mut Interpreter,
        text: &str,
        references: &HashMap<String, Value>,
    ) -> Result<Value, String> {
        Self::evaluate_formula_in(scratch, text, references, None)
    }

    /// [`Self::evaluate_formula`], a failure inside one of `library`'s
    /// Words led by the shared code's line that defines it.
    pub fn evaluate_formula_in(
        scratch: &mut Interpreter,
        text: &str,
        references: &HashMap<String, Value>,
        library: Option<&Library>,
    ) -> Result<Value, String> {
        scratch.stack.clear();
        let ran = scratch.execute_rewritten(text, |source| {
            // A name the formula binds is its own: no value given for it is put there.
            let own = super::binding_conflict::bound_names(&source.tokens);
            for index in 0..source.tokens.len() {
                let Token::Symbol(name) = &source.tokens[index] else {
                    continue;
                };
                let upper = crate::word_name::canonical_word_name(name.as_str());
                if own.contains(upper.as_ref()) {
                    continue;
                }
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
        match scratch.get_stack().as_slice() {
            [] => Ok(Value::nil()),
            [value] => Ok(value.clone()),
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

/// The Words a host's formulas may call (spec/gui-semantics.md, Guest language): the
/// host's own Words, which every formula is given whatever the workbook
/// (Rikyu Builder's common functions, written in Ajisai by its Ajisai
/// adapter), and a workbook's shared code, kept with the workbook rather
/// than with the session, so a workbook works out the same wherever it is
/// opened. Formulas see the Core and these Words, and nothing else. Ajisai
/// knows no host's Words of its own.
pub struct Library {
    /// The Core, the host's Words and the shared code's Words, nothing run
    /// besides.
    words: Interpreter,
    /// The line each shared Word's definition starts on, by its upper-cased
    /// name.
    lines: HashMap<String, u32>,
}

/// The Core and `host_words`' Words, with `limits_from`'s ceilings.
fn host_library(
    host_words: &str,
    limits_from: Option<&Interpreter>,
) -> Result<Interpreter, String> {
    let mut words = Interpreter::new();
    if let Some(limits) = limits_from {
        words.set_runtime_limits(*limits.runtime_limits());
        words.set_max_execution_steps(limits.max_execution_steps());
    }
    if !host_words.trim().is_empty() {
        words
            .execute_rewritten(host_words, |_| Ok(()))
            .map_err(|error| format!("The host's Words: {error}"))?;
        if !words.get_stack().is_empty() {
            return Err("The host's Words define Words and leave nothing".to_string());
        }
    }
    Ok(words)
}

impl Library {
    /// No Words but the Core's.
    pub fn empty() -> Self {
        Library {
            words: Interpreter::new(),
            lines: HashMap::new(),
        }
    }

    /// The host's Words alone, no shared code; or why they cannot be used.
    pub fn host(host_words: &str, limits_from: &Interpreter) -> Result<Self, String> {
        Ok(Library {
            words: host_library(host_words, Some(limits_from))?,
            lines: HashMap::new(),
        })
    }

    /// The host's Words and the Words `code` defines, or why they cannot be
    /// used, a line of the shared code named (`Shared code line 3: …`).
    /// Shared code defines Words and leaves nothing: a value left on the
    /// stack is refused.
    pub fn load(host_words: &str, code: &str, limits_from: &Interpreter) -> Result<Self, String> {
        let mut words = host_library(host_words, Some(limits_from))?;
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

    /// The Core, the host's and the shared code's Words, which formulas read.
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
