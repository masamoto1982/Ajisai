//! The sheet view of the User dictionary (spec/gui-semantics.md, Sheet): a
//! User Word shown as a cell — its name, its body as the formula, and, for a
//! Word that takes nothing and leaves one value, that value.
//!
//! A cell is not a new kind of thing. Its value is what running the Word on
//! an empty stack leaves, worked out on a separate interpreter that shares
//! the dictionary and the ceilings and nothing else, so reading a sheet runs
//! no program of the session: its stack, output, meters and dictionary are
//! as they were.

use super::display_hints::{display_scale, write_scaled};
use super::sheet_display::{readable, wide_digits};
use super::word_types::{first_misfit, DeclaredType, MAX_SCALE};
use super::Interpreter;
use crate::types::{Value, ValueData};

/// What the sheet shows for one User Word without running it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetCell {
    /// The body as written, without its brackets.
    pub formula: String,
    /// How many values it takes and leaves, where inference fixes both.
    pub effect: Option<(u16, u16)>,
    /// Its declared signature (LANG.CONTRACT.TYPES), as `#:contract` writes it.
    pub signature: Option<String>,
    /// Its content identity (LANG.DICTIONARY.MUTATION), which changes when
    /// it or anything it calls does: the key a host can keep a value under.
    pub identity: Option<String>,
}

/// What a cell's Word leaves on an empty stack.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CellValue {
    Value {
        /// The value as the sheet writes it: a typed Word's results as its
        /// type writes them, anything else by the `≈` rule (`sheet_display`).
        display: String,
        /// The value written exactly, as the Stack writes it.
        exact: String,
        /// The most decimal digits a number in it carries, when past 64 bits.
        digits: Option<usize>,
        /// The narrowest declared type the value fits, offered when the
        /// Word declares none.
        suggested_type: Option<String>,
        /// The value laid out as a table, when it is one.
        table: Option<SheetTable>,
        /// Each element written as a cell writes it, when the value is one
        /// flat Vector: a column of a table the sheet groups by name. Only
        /// the first [`TABLE_ROWS`] are written; `items_count` counts them all.
        items: Option<Vec<String>>,
        items_count: usize,
    },
    Error(String),
}

/// A table as the sheet lays it out: a Record whose values are Vectors of
/// one length, its keys the columns (LANG.RECORDS.STRUCTURE). Only the first
/// [`TABLE_ROWS`] rows are written out; `rows` counts them all.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetTable {
    pub columns: Vec<String>,
    pub cells: Vec<Vec<String>>,
    pub rows: usize,
}

pub const TABLE_ROWS: usize = 100;

/// `value` as a table, when it is a Record of columns of one length.
pub fn table_of(value: &Value) -> Option<SheetTable> {
    table_with(value, None)
}

/// The digits after the point each field of a declared Record or table type
/// writes its numbers with, by key: `price:dec2` is two, `qty:int` none.
fn field_scales(ty: Option<&DeclaredType>) -> Vec<(String, u8)> {
    match ty {
        Some(DeclaredType::Record(fields) | DeclaredType::Table(fields)) => fields
            .iter()
            .filter_map(|(name, ty)| Some((name.clone(), display_scale(ty)?)))
            .collect(),
        _ => Vec::new(),
    }
}

/// [`table_of`], writing each column as its declared type writes it where
/// `ty` declares one and by the `≈` rule otherwise.
fn table_with(value: &Value, ty: Option<&DeclaredType>) -> Option<SheetTable> {
    let scales = field_scales(ty);
    let record = value.as_record()?;
    let mut rows = None;
    for column in record.values() {
        let is_column = matches!(column.data, ValueData::Vector(_) | ValueData::Tensor { .. });
        if !is_column || *rows.get_or_insert(column.len()) != column.len() {
            return None;
        }
    }
    let rows = rows?;
    let columns: Vec<String> = record
        .keys()
        .iter()
        .map(|key| {
            key.as_text()
                .map_or_else(|| key.to_string(), str::to_string)
        })
        .collect();
    let column_scales: Vec<Option<u8>> = columns
        .iter()
        .map(|name: &String| {
            scales
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, scale)| *scale)
        })
        .collect();
    let cells = (0..rows.min(TABLE_ROWS))
        .map(|row| {
            record
                .values()
                .iter()
                .zip(&column_scales)
                .map(|(column, scale)| {
                    column.child(row).map_or_else(String::new, |v| match scale {
                        Some(scale) => write_scaled(&v, *scale),
                        None => readable(&v),
                    })
                })
                .collect()
        })
        .collect();
    Some(SheetTable {
        columns,
        cells,
        rows,
    })
}

/// The narrowest declared type `value` fits: a NIL alone fits every type and
/// so suggests none. A table suggests a table type, column by column, and
/// any other Record with String keys a Record type, field by field.
pub fn suggest_type(value: &Value) -> Option<DeclaredType> {
    if value.is_nil() {
        return None;
    }
    if table_of(value).is_some() {
        if let Some(DeclaredType::Record(fields)) = suggest_record(value) {
            let elements = fields
                .into_iter()
                .map(|(name, ty)| match ty {
                    DeclaredType::Vector(element) => Some((name, *element)),
                    _ => None,
                })
                .collect::<Option<Vec<_>>>();
            if let Some(elements) = elements {
                return Some(DeclaredType::Table(elements));
            }
        }
    }
    suggest_record(value).or_else(|| suggest_scalar(value))
}

fn suggest_record(value: &Value) -> Option<DeclaredType> {
    if let Some(record) = value.as_record() {
        return record
            .keys()
            .iter()
            .zip(record.values())
            .map(|(key, field)| Some((key.as_text()?.to_string(), suggest_type(field)?)))
            .collect::<Option<Vec<_>>>()
            .map(DeclaredType::Record);
    }
    None
}

fn suggest_scalar(value: &Value) -> Option<DeclaredType> {
    // The fewest digits after the point first: 19.99 suggests `dec2`.
    let scalars: Vec<DeclaredType> = std::iter::once(DeclaredType::Int)
        .chain((1..=MAX_SCALE).map(DeclaredType::Dec))
        .chain([DeclaredType::Rat, DeclaredType::Bool, DeclaredType::Str])
        .collect();
    let mut candidates: Vec<DeclaredType> = scalars.clone();
    for _ in 0..3 {
        let deeper: Vec<DeclaredType> = candidates[candidates.len() - scalars.len()..]
            .iter()
            .map(|ty| DeclaredType::Vector(Box::new(ty.clone())))
            .collect();
        candidates.extend(deeper);
    }
    candidates
        .into_iter()
        .find(|ty| first_misfit(value, ty).is_none())
}

impl Interpreter {
    /// Every typed User Word's signature (LANG.CONTRACT.TYPES), by name.
    #[cfg_attr(not(feature = "wasm"), allow(dead_code))]
    pub(crate) fn declared_signatures(
        &self,
    ) -> std::collections::HashMap<String, super::word_types::Signature> {
        self.user_words
            .iter()
            .filter_map(|(name, def)| Some((name.clone(), (**def.signature.as_ref()?).clone())))
            .collect()
    }

    /// The sheet's view of the User Word `name`, or `None` when no User Word
    /// holds it.
    pub fn sheet_cell(&self, name: &str) -> Option<SheetCell> {
        let upper = name.to_uppercase();
        let def = self.user_words.get(&upper)?;
        Some(SheetCell {
            formula: self.lookup_word_definition_tokens(&upper)?,
            effect: self.stack_effect_of_word(&upper),
            signature: def.signature.as_ref().map(|sig| sig.to_string()),
            identity: self.word_identity(&upper).cloned(),
        })
    }

    /// Run the User Word `name` on an empty stack apart from the session,
    /// and answer what it leaves: its one value, or every value it leaves
    /// written in a row, or the error it stopped with.
    pub async fn evaluate_sheet_cell(&self, name: &str) -> CellValue {
        let upper = name.to_uppercase();
        let Some(def) = self.user_words.get(&upper) else {
            return CellValue::Error(format!("Word '{upper}' is not defined"));
        };
        let mut apart = Interpreter::new();
        apart.user_words = self.user_words.clone();
        apart.dependents = self.dependents.clone();
        apart.set_runtime_limits(*self.runtime_limits());
        apart.set_max_execution_steps(self.max_execution_steps());
        apart.bump_dictionary_epoch();
        if let Err(error) = apart.execute(&upper).await {
            return CellValue::Error(error.to_string());
        }
        let stack = apart.get_stack().as_slice();
        let suggested_type = match (stack, &def.signature) {
            ([value], None) => suggest_type(value).map(|ty| ty.to_string()),
            _ => None,
        };
        let declared = match (stack, &def.signature) {
            ([_], Some(signature)) => signature.outputs.first(),
            _ => None,
        };
        let scales = apart.stack_display_scales();
        let items = match (stack, scales.as_slice()) {
            ([value], [scale]) => column_items(value, *scale),
            _ => None,
        };
        let items_count = match stack {
            [value] if items.is_some() => value.len(),
            _ => 0,
        };
        let join = |write: &dyn Fn(&Value, Option<u8>) -> String| {
            stack
                .iter()
                .zip(apart.stack_display_scales())
                .map(|(value, scale)| write(value, scale))
                .collect::<Vec<_>>()
                .join(" ")
        };
        CellValue::Value {
            table: match stack {
                [value] => table_with(value, declared),
                _ => None,
            },
            // A typed Word's results read as on the Stack: `71.65`, not
            // `1433/20` (`display_hints`); any other by the `≈` rule.
            display: join(&|value, scale| match scale {
                Some(scale) => write_scaled(value, scale),
                None => readable(value),
            }),
            exact: join(&|value, _| value.to_string()),
            digits: stack.iter().filter_map(wide_digits).max(),
            suggested_type,
            items,
            items_count,
        }
    }
}

/// The elements of a flat Vector, each as a cell writes it (by `scale` for a
/// typed Word), or `None` for any other value. A Vector holding a Vector is
/// not a column.
fn column_items(value: &Value, scale: Option<u8>) -> Option<Vec<String>> {
    if !matches!(value.data, ValueData::Vector(_) | ValueData::Tensor { .. }) {
        return None;
    }
    let mut items = Vec::new();
    for index in 0..value.len() {
        let child = value.child(index)?;
        if matches!(child.data, ValueData::Vector(_) | ValueData::Tensor { .. })
            || child.as_record().is_some()
        {
            return None;
        }
        if items.len() < TABLE_ROWS {
            items.push(match scale {
                Some(scale) => write_scaled(&child, scale),
                None => readable(&child),
            });
        }
    }
    Some(items)
}
