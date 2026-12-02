//! Cards of grid paper (spec/gui-semantics.md, Cards): each card is a named
//! sheet of cells, and a cell holds a value or a formula written in Ajisai
//! itself, as a spreadsheet cell holds one in its own formula language.
//!
//! A formula reads other cells by address: `B3` is the value of B3 on the
//! same card, `B2:B10` the values of a range as a Vector (rows of values
//! when the range is more than one column wide and more than one row high),
//! and `calculator.B3` a cell of another card. A reference is replaced by the
//! value it names before the formula runs, so a formula is an ordinary
//! program that finds that value where the address was written: `B2 B3 MUL`.
//! Cells are worked out in the order their references require, each on a
//! stack of its own, apart from the session, against the session's
//! dictionary; a cell that cannot be ordered because it reaches itself is a
//! circular reference.
//!
//! A cell holds one value. One that leaves nothing is blank and reads as
//! NIL, as an empty cell does; one that leaves more than one is an error.
//! A cell whose every word names nothing (`Unit price`, `合計`) is a label:
//! its text, as written.

use std::collections::{HashMap, VecDeque};

use super::sheet_cell::{cell_value_of, CellValue};
use super::Interpreter;
use crate::types::{Token, Value};

/// The most cells one range may name, so a range like `A1:ZZ9999` is
/// refused rather than built.
pub const MAX_RANGE_CELLS: usize = 10_000;

/// The largest card: as many columns as `ZZ` and rows as `9999`.
const MAX_COLUMNS: usize = 26 * 27;
const MAX_ROWS: usize = 9_999;

/// A card as a host sends it: its name, its size, and the cells that hold
/// something, each at its address (`B3`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct BookCard {
    pub name: String,
    pub rows: usize,
    pub columns: usize,
    #[serde(default)]
    pub cells: Vec<BookCell>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct BookCell {
    pub address: String,
    pub text: String,
}

/// One worked-out cell: its card's index in the input, its address as the
/// sheet writes it, and its value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BookValue {
    pub card: usize,
    pub address: String,
    pub value: CellValue,
}

/// A square's place on its card: column 0 is A, row 0 is 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Square {
    pub column: usize,
    pub row: usize,
}

/// `B3` as column 1, row 2; anything that is not an address answers `None`.
pub fn parse_address(text: &str) -> Option<Square> {
    let bytes = text.as_bytes();
    let letters = bytes.iter().take_while(|b| b.is_ascii_alphabetic()).count();
    if !(1..=2).contains(&letters) {
        return None;
    }
    let digits = &text[letters..];
    if digits.is_empty()
        || digits.len() > 4
        || digits.starts_with('0')
        || !digits.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let letter = |b: u8| usize::from(b.to_ascii_uppercase() - b'A');
    let column = if letters == 1 {
        letter(bytes[0])
    } else {
        (letter(bytes[0]) + 1) * 26 + letter(bytes[1])
    };
    let row: usize = digits.parse().ok()?;
    Some(Square {
        column,
        row: row - 1,
    })
}

/// Column 0 as `A`, 26 as `AA`.
pub fn column_name(column: usize) -> String {
    let letter = |n: usize| char::from(b'A' + u8::try_from(n % 26).unwrap_or(0));
    if column < 26 {
        letter(column).to_string()
    } else {
        format!("{}{}", letter(column / 26 - 1), letter(column % 26))
    }
}

pub fn format_square(square: Square) -> String {
    format!("{}{}", column_name(square.column), square.row + 1)
}

/// What a name written in a formula refers to: a card (by name, or the
/// formula's own when none is written) and a rectangle of its squares.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Reference {
    card: Option<String>,
    from: Square,
    to: Square,
    range: bool,
}

/// `B3`, `B2:B10`, `calculator.B3` or `calculator.B2:B10`; anything else
/// answers `None`. The card part is everything before the last `.`.
fn parse_reference(name: &str) -> Option<Reference> {
    let (card, place) = match name.rsplit_once('.') {
        Some((card, place)) if !card.is_empty() => (Some(card.to_uppercase()), place),
        Some(_) => return None,
        None => (None, name),
    };
    let (from, to, range) = match place.split_once(':') {
        Some((a, b)) => (parse_address(a)?, parse_address(b)?, true),
        None => {
            let at = parse_address(place)?;
            (at, at, false)
        }
    };
    Some(Reference {
        card,
        from: Square {
            column: from.column.min(to.column),
            row: from.row.min(to.row),
        },
        to: Square {
            column: from.column.max(to.column),
            row: from.row.max(to.row),
        },
        range,
    })
}

/// A cell, read: where it is, its text, and what its formula refers to.
struct Read {
    card: usize,
    square: Square,
    text: String,
    /// Each reference token's index and the resolved reference, or the
    /// error that keeps the cell from running.
    references: Vec<(usize, usize, Reference)>,
    problem: Option<String>,
    label: bool,
    /// The signature of the typed Word a cell names alone (`MENU`), whose
    /// value the cell writes as the type writes it: `dec2` with two digits,
    /// a table's columns by their field types.
    typed: Option<std::sync::Arc<super::word_types::Signature>>,
}

impl Interpreter {
    /// Every cell of `cards` that holds something, worked out in the order
    /// its references require, apart from the session: the session's stack,
    /// dictionary and meters are as they were.
    pub fn evaluate_book(&self, cards: &[BookCard]) -> Vec<BookValue> {
        let by_name: HashMap<String, usize> = cards
            .iter()
            .enumerate()
            .map(|(index, card)| (card.name.to_uppercase(), index))
            .collect();
        let mut reads: Vec<Read> = Vec::new();
        let mut at: HashMap<(usize, Square), usize> = HashMap::new();
        for (index, card) in cards.iter().enumerate() {
            for cell in &card.cells {
                let Some(square) = parse_address(&cell.address) else {
                    continue;
                };
                if cell.text.trim().is_empty() || at.contains_key(&(index, square)) {
                    continue;
                }
                at.insert((index, square), reads.len());
                reads.push(self.read_cell(index, square, &cell.text, cards, &by_name));
            }
        }

        // Kahn's order over the references that name a filled cell: a cell
        // runs once every cell it reads has.
        let mut waiting: Vec<usize> = vec![0; reads.len()];
        let mut readers: Vec<Vec<usize>> = vec![Vec::new(); reads.len()];
        for (reader, read) in reads.iter().enumerate() {
            for (_, card, reference) in &read.references {
                for row in reference.from.row..=reference.to.row {
                    for column in reference.from.column..=reference.to.column {
                        if let Some(&source) = at.get(&(*card, Square { column, row })) {
                            waiting[reader] += 1;
                            readers[source].push(reader);
                        }
                    }
                }
            }
        }
        let mut ready: VecDeque<usize> = (0..reads.len()).filter(|&i| waiting[i] == 0).collect();
        let mut results: Vec<Option<(CellValue, Option<Value>)>> = vec![None; reads.len()];
        let mut apart = self.apart();
        while let Some(index) = ready.pop_front() {
            let outcome = self.work_out(&mut apart, &reads[index], cards, &at, &results);
            results[index] = Some(outcome);
            for &reader in &readers[index] {
                waiting[reader] -= 1;
                if waiting[reader] == 0 {
                    ready.push_back(reader);
                }
            }
        }

        reads
            .iter()
            .zip(results)
            .map(|(read, result)| BookValue {
                card: read.card,
                address: format_square(read.square),
                value: result.map_or_else(
                    || CellValue::Error("Circular reference".to_string()),
                    |(value, _)| value,
                ),
            })
            .collect()
    }

    /// An interpreter that shares this one's dictionary and ceilings and
    /// nothing else.
    fn apart(&self) -> Interpreter {
        let mut apart = Interpreter::new();
        apart.user_words = self.user_words.clone();
        apart.dependents = self.dependents.clone();
        apart.set_runtime_limits(*self.runtime_limits());
        apart.set_max_execution_steps(self.max_execution_steps());
        apart.bump_dictionary_epoch();
        apart
    }

    fn read_cell(
        &self,
        card: usize,
        square: Square,
        text: &str,
        cards: &[BookCard],
        by_name: &HashMap<String, usize>,
    ) -> Read {
        let mut read = Read {
            card,
            square,
            text: text.to_string(),
            references: Vec::new(),
            problem: None,
            label: false,
            typed: None,
        };
        let tokens = match crate::tokenizer::tokenize(text) {
            Ok(tokens) => tokens,
            Err(message) => {
                read.problem = Some(message);
                return read;
            }
        };
        let mut unknown_only = true;
        for (index, token) in tokens.iter().enumerate() {
            let Token::Symbol(name) = token else {
                unknown_only = false;
                continue;
            };
            let Some(reference) = parse_reference(name.as_str()) else {
                let upper = crate::word_name::canonical_word_name(name.as_str());
                if matches!(upper.as_ref(), "TRUE" | "FALSE" | "NIL")
                    || self.resolve_word(&upper).is_some()
                {
                    unknown_only = false;
                }
                continue;
            };
            unknown_only = false;
            let target = match &reference.card {
                None => card,
                Some(other) => match by_name.get(other) {
                    Some(&index) => index,
                    None => {
                        read.problem = Some(format!("No card is named '{}'", name.as_str()));
                        return read;
                    }
                },
            };
            let size = &cards[target];
            if reference.to.column >= size.columns.min(MAX_COLUMNS)
                || reference.to.row >= size.rows.min(MAX_ROWS)
            {
                read.problem = Some(format!(
                    "'{}' lies outside the card ({} rows × {} columns)",
                    name.as_str(),
                    size.rows,
                    size.columns
                ));
                return read;
            }
            let count = (reference.to.column - reference.from.column + 1)
                * (reference.to.row - reference.from.row + 1);
            if count > MAX_RANGE_CELLS {
                read.problem = Some(format!(
                    "'{}' names {count} cells; a range names at most {MAX_RANGE_CELLS}",
                    name.as_str()
                ));
                return read;
            }
            read.references.push((index, target, reference));
        }
        read.label = unknown_only && !tokens.is_empty();
        if let [Token::Symbol(name)] = tokens.as_slice() {
            read.typed = self
                .resolve_word(&crate::word_name::canonical_word_name(name.as_str()))
                .and_then(|def| def.signature.clone());
        }
        read
    }

    /// One cell's value, its references already worked out: what it shows,
    /// and the value a reference to it reads (`None` when it failed).
    fn work_out(
        &self,
        apart: &mut Interpreter,
        read: &Read,
        cards: &[BookCard],
        at: &HashMap<(usize, Square), usize>,
        results: &[Option<(CellValue, Option<Value>)>],
    ) -> (CellValue, Option<Value>) {
        if let Some(problem) = &read.problem {
            return (CellValue::Error(problem.clone()), None);
        }
        if read.label {
            let text = read.text.trim().to_string();
            apart.stack.clear();
            apart.stack.push(Value::from_string(&text));
            apart.set_stack_display_scales(&[]);
            let value = Value::from_string(&text);
            return (shown_in_a_cell(apart, None), Some(value));
        }
        // The value of each reference, in token order.
        let mut values: Vec<(usize, Value)> = Vec::with_capacity(read.references.len());
        for (token, card, reference) in &read.references {
            let mut grid: Vec<Vec<Value>> = Vec::new();
            for row in reference.from.row..=reference.to.row {
                let mut line: Vec<Value> = Vec::new();
                for column in reference.from.column..=reference.to.column {
                    let square = Square { column, row };
                    match at.get(&(*card, square)) {
                        None => line.push(Value::nil()),
                        Some(&source) => match results[source].as_ref() {
                            Some((_, Some(value))) => line.push(value.clone()),
                            _ => {
                                let place = if *card == read.card {
                                    format_square(square)
                                } else {
                                    format!("{}.{}", cards[*card].name, format_square(square))
                                };
                                return (
                                    CellValue::Error(format!(
                                        "Refers to {place}, which has an error"
                                    )),
                                    None,
                                );
                            }
                        },
                    }
                }
                grid.push(line);
            }
            let one_column = reference.from.column == reference.to.column;
            let value = if !reference.range {
                grid.pop()
                    .and_then(|mut line| line.pop())
                    .unwrap_or_else(Value::nil)
            } else if one_column {
                Value::from_vector(grid.into_iter().flatten().collect())
            } else if grid.len() == 1 {
                Value::from_vector(grid.pop().unwrap_or_default())
            } else {
                Value::from_vector(grid.into_iter().map(Value::from_vector).collect())
            };
            values.push((*token, value));
        }

        apart.stack.clear();
        apart.set_stack_display_scales(&[]);
        let ran = apart.execute_rewritten(&read.text, |source| {
            for (token, value) in values {
                if let Some(slot) = source.tokens.get_mut(token) {
                    *slot = Token::Value(Box::new(value));
                    source.firsts[token] = u32::MAX;
                }
            }
            Ok(())
        });
        let changed_dictionary = !apart.dictionary_changes_this_run.is_empty();
        if changed_dictionary {
            // A cell is a value, not a session: what it defined is undone so
            // no other cell's value depends on the order they ran in.
            *apart = self.apart();
            return (
                CellValue::Error("A cell cannot change the dictionary".to_string()),
                None,
            );
        }
        if let Err(error) = ran {
            return (CellValue::Error(error.to_string()), None);
        }
        match apart.get_stack().as_slice() {
            [] => (shown_in_a_cell(apart, None), Some(Value::nil())),
            [value] => {
                let value = value.clone();
                (shown_in_a_cell(apart, read.typed.as_deref()), Some(value))
            }
            many => (
                CellValue::Error(format!(
                    "A cell holds one value; this formula leaves {}",
                    many.len()
                )),
                None,
            ),
        }
    }
}

/// What a cell shows: a String as its text, without the quotes a program
/// writes it with, as a spreadsheet shows text; anything else as the sheet
/// writes it (`sheet_cell`). An empty cell shows nothing.
fn shown_in_a_cell(
    apart: &Interpreter,
    signature: Option<&super::word_types::Signature>,
) -> CellValue {
    let mut value = cell_value_of(apart, signature);
    if let (CellValue::Value { display, .. }, stack) = (&mut value, apart.get_stack().as_slice()) {
        match stack {
            [] => display.clear(),
            [only] => {
                if let Some(text) = only.as_text() {
                    *display = text.to_string();
                }
            }
            _ => {}
        }
    }
    value
}
