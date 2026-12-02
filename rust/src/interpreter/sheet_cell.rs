//! How the Sheet writes a cell's value (spec/gui-semantics.md, Sheet): by
//! the `≈` rule (`sheet_display`), or as a typed Word's declared type writes
//! it, laid out as a table or a column where the value is one. What a cell
//! holds and in what order cells are worked out is `sheet_book`'s.

use super::display_hints::{display_scale, write_scaled};
use super::sheet_display::{readable, wide_digits};
use super::word_types::DeclaredType;
use super::Interpreter;
use crate::types::{Value, ValueData};

/// What a cell's formula leaves on its own stack.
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

/// `value` as a table, when it is a Record of columns of one length,
/// writing each column as its declared type writes it where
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
}

/// What `apart`'s stack holds, as a cell shows it: a typed Word's results
/// written as its `signature` writes them, and the value laid out as a table
/// or a column where it is one.
pub(crate) fn cell_value_of(
    apart: &Interpreter,
    signature: Option<&super::word_types::Signature>,
) -> CellValue {
    let stack = apart.get_stack().as_slice();
    let declared = match (stack, signature) {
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
            .zip(scales.iter().copied())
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
        items,
        items_count,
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
