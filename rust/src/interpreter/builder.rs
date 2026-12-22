//! The builder `{ … }` (LANG.VALUES.BUILDER): code between the braces runs,
//! and what it leaves becomes one value. With no key it is a List,
//! `{ X Y }` the List of what `X` and `Y` leave; with keys it is a Record,
//! `{ board: B score: S 1 ADD }`, each key taking the one value the code
//! after it leaves. Unlike `[ ]`, whose names are data, a builder's names
//! run, so a value is built from bindings and Words as it is written.
//!
//! A name of a dot and a key reads that key: `R .board` is
//! `R 'board' GET`, and `R .a.b` reads `a` then `b`.
//!
//! `{`, `}`, a name ending in `:` and a field read are not Words: they are looked up only
//! where a name finds no Word and no binding, and none of them can be
//! defined or bound ([`is_name`]).

use std::sync::Arc;

use crate::error::{AjisaiError, Result};
use crate::interpreter::Interpreter;
use crate::types::{RecordBuildError, RecordData, Value};

/// An open `{`: the stack height it opened at, and each key written since
/// with the height its value starts at.
#[derive(Debug, Clone)]
pub(crate) struct Builder {
    base: usize,
    keys: Vec<(Arc<str>, usize)>,
}

/// What a builder spelling is.
enum Form<'a> {
    Open,
    Close,
    Key(&'a str),
    /// `.board`, or `.a.b`: the keys read one after another.
    Field(&'a str),
}

fn form(name: &str) -> Option<Form<'_>> {
    match name {
        "{" => Some(Form::Open),
        "}" => Some(Form::Close),
        _ => {
            if let Some(path) = name.strip_prefix('.') {
                return (!path.split('.').any(str::is_empty)).then_some(Form::Field(path));
            }
            name.strip_suffix(':')
                .filter(|key| !key.is_empty() && !key.ends_with(':'))
                .map(Form::Key)
        }
    }
}

/// Whether `lexeme` is a builder's spelling — `{`, `}` or a key
/// (`board:`) — or a field read (`.board`).
pub(crate) fn is_builder_form(lexeme: &str) -> bool {
    form(lexeme).is_some()
}

/// Whether `lexeme` may name a Word or a binding: one Symbol token that is
/// not a builder's spelling.
pub(crate) fn is_name(lexeme: &str) -> bool {
    crate::tokenizer::is_symbol_token_lexeme(lexeme) && !is_builder_form(lexeme)
}

fn malformed(message: impl Into<String>) -> AjisaiError {
    AjisaiError::MalformedSource(message.into())
}

impl Interpreter {
    /// Runs `name` as a builder's spelling, or `None` when it is not one.
    pub(crate) fn run_builder_form(&mut self, name: &str) -> Option<Result<()>> {
        Some(match form(name)? {
            Form::Open => {
                self.builders.push(Builder {
                    base: self.stack.len(),
                    keys: Vec::new(),
                });
                Ok(())
            }
            Form::Key(key) => match self.builders.last_mut() {
                Some(builder) => {
                    builder.keys.push((Arc::from(key), self.stack.len()));
                    Ok(())
                }
                None => Err(malformed(format!(
                    "The key {key}: names a field of a Record written with braces: {{ {key}: … }}"
                ))),
            },
            Form::Close => self.close_builder(),
            Form::Field(path) => self.read_fields(path),
        })
    }

    /// `R .a.b` is `R 'a' GET 'b' GET`: each key read with `GET`, whose
    /// answers and refusals it has.
    fn read_fields(&mut self, path: &str) -> Result<()> {
        let get = crate::kernel::generated::core_word_spelled(b"GET").expect("GET is a Core Word");
        for key in path.split('.') {
            self.stack.push(Value::from_text(&Arc::from(key)));
            self.dispatch_core_word(get)?;
        }
        Ok(())
    }

    fn close_builder(&mut self) -> Result<()> {
        let Some(builder) = self.builders.pop() else {
            return Err(malformed("'}' closes a '{' and none is open"));
        };
        if self.stack.len() < builder.base {
            return Err(malformed(format!(
                "The code inside {{ }} took {} value(s) from before its '{{'; it may use only what it makes",
                builder.base - self.stack.len()
            )));
        }
        let values: Vec<Value> = self.stack.drain(builder.base..).collect();
        if builder.keys.is_empty() {
            self.stack.push(Value::from_vector_promoted(values));
            return Ok(());
        }
        // Where each key's value starts among the values made; a key written
        // after code that took values from before the `{` stands below it.
        let mut starts: Vec<usize> = Vec::with_capacity(builder.keys.len() + 1);
        for (_, at) in &builder.keys {
            let Some(start) = at.checked_sub(builder.base) else {
                let error = malformed(format!(
                    "The code inside {{ }} took {} value(s) from before its '{{'; it may use only what it makes",
                    builder.base - at
                ));
                self.stack.extend(values);
                return Err(error);
            };
            starts.push(start);
        }
        starts.push(values.len());
        if starts[0] > 0 {
            let error = malformed(format!(
                "In {{ }} with keys every value follows its key; {} value(s) come before {}:",
                starts[0], builder.keys[0].0
            ));
            self.stack.extend(values);
            return Err(error);
        }
        for (index, (key, _)) in builder.keys.iter().enumerate() {
            let error = match starts[index + 1].checked_sub(starts[index]) {
                Some(1) => continue,
                Some(count) => malformed(format!(
                    "In {{ }} each key takes one value; {key}: is given {count}"
                )),
                // The code after this key took values made for the keys before it.
                None => malformed(format!(
                    "In {{ }} each key takes one value made after it; the code after {key}: used the value of a key before it"
                )),
            };
            self.stack.extend(values);
            return Err(error);
        }
        let mut seen = std::collections::HashSet::new();
        if let Some((key, _)) = builder
            .keys
            .iter()
            .find(|(key, _)| !seen.insert(key.clone()))
        {
            let error = malformed(format!(
                "In {{ }} each key is written once; {key}: is written again"
            ));
            self.stack.extend(values);
            return Err(error);
        }
        let keys = builder
            .keys
            .iter()
            .map(|(key, _)| Value::from_text(key))
            .collect();
        // Each key takes one value and none repeats, so the Record builds.
        let record = RecordData::new(keys, values).map_err(|error| match error {
            RecordBuildError::DuplicateKey { .. } | RecordBuildError::LengthMismatch { .. } => {
                malformed("In { } each key takes one value and is written once")
            }
        })?;
        self.stack.push(Value::from_record(record));
        Ok(())
    }

    /// Refuses a run that ends with a `{` still open, and forgets it.
    pub(crate) fn check_builders_closed(&mut self) -> Result<()> {
        if self.builders.is_empty() {
            return Ok(());
        }
        self.builders.clear();
        Err(malformed("Unclosed '{': expected '}'"))
    }
}
