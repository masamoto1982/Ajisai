//! The Sheet's cards (spec/gui-semantics.md, Sheet), worked out apart from
//! the session: see `interpreter::sheet_book`.

use super::{set_js_prop, AjisaiInterpreter};
use crate::interpreter::sheet_book::BookCard;
use crate::interpreter::sheet_cell::CellValue;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl AjisaiInterpreter {
    /// Every filled cell of the cards in `cards` (JSON: `[{ name, rows,
    /// columns, cells: [{ address, text }] }]`), worked out apart from the
    /// session: `[{ card, address, value, exact, digits, items?, table? }]`
    /// or `{ card, address, error }` per cell, `card` the card's index.
    #[wasm_bindgen]
    pub fn evaluate_book(&self, cards: &str) -> Result<JsValue, JsValue> {
        let cards: Vec<BookCard> = serde_json::from_str(cards)
            .map_err(|error| JsValue::from_str(&format!("Cards could not be read: {error}")))?;
        let out = js_sys::Array::new();
        for cell in self.interpreter.evaluate_book(&cards) {
            let obj = cell_value_to_js(cell.value);
            let target: &js_sys::Object = obj.unchecked_ref();
            set_js_prop(target, "card", &JsValue::from(cell.card as u32));
            set_js_prop(target, "address", &cell.address.into());
            out.push(&obj);
        }
        Ok(out.into())
    }
}

/// `{ value, exact, digits, items?, itemCount?, table? }` or
/// `{ error }`.
fn cell_value_to_js(value: CellValue) -> JsValue {
    let obj = js_sys::Object::new();
    match value {
        CellValue::Value {
            display,
            exact,
            digits,
            table,
            items,
            items_count,
        } => {
            if let Some(items) = items {
                let shown: js_sys::Array =
                    items.iter().map(|item| JsValue::from_str(item)).collect();
                set_js_prop(&obj, "items", &shown.into());
                set_js_prop(&obj, "itemCount", &JsValue::from(items_count as u32));
            }
            set_js_prop(&obj, "value", &display.into());
            set_js_prop(&obj, "exact", &exact.into());
            set_js_prop(
                &obj,
                "digits",
                &digits.map_or(JsValue::NULL, |d| JsValue::from(d as u32)),
            );
            if let Some(table) = table {
                let strings = |items: &[String]| {
                    items
                        .iter()
                        .map(|item| JsValue::from_str(item))
                        .collect::<js_sys::Array>()
                };
                let shown = js_sys::Object::new();
                set_js_prop(&shown, "columns", &strings(&table.columns).into());
                let cells: js_sys::Array = table
                    .cells
                    .iter()
                    .map(|row| JsValue::from(strings(row)))
                    .collect();
                set_js_prop(&shown, "cells", &cells.into());
                set_js_prop(&shown, "rows", &JsValue::from(table.rows as u32));
                set_js_prop(&obj, "table", &shown.into());
            }
        }
        CellValue::Error(message) => set_js_prop(&obj, "error", &message.into()),
    }
    obj.into()
}
