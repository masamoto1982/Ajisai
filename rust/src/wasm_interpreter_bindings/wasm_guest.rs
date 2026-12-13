//! Ajisai as Layout Eq's guest language (spec/gui-semantics.md, Sheet): the
//! four calls every guest answers, over JSON. See `interpreter::guest`.

use std::collections::HashMap;

use super::{json_to_js, AjisaiInterpreter};
use crate::interpreter::guest::rename_in_formula;
use crate::interpreter::guest_value::{references_from, result_of};
use crate::interpreter::Interpreter;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl AjisaiInterpreter {
    /// `{ names, plain }`: the names `text` refers to that no Word defines,
    /// and whether it is plain words; or `{ error }` when it cannot be read.
    #[wasm_bindgen]
    pub fn guest_read(&self, text: &str) -> JsValue {
        json_to_js(match self.interpreter.read_formula(text) {
            Ok(read) => serde_json::json!({ "names": read.names, "plain": read.plain }),
            Err(error) => serde_json::json!({ "error": error }),
        })
    }

    /// The one value `text` leaves, given `values` (JSON: each written name
    /// to its value in the shared form), worked out apart from the session:
    /// the value in the shared form with `own`, `exact` and `scale`, or
    /// `{ error }`.
    #[wasm_bindgen]
    pub fn guest_evaluate(&mut self, text: &str, values: &str) -> JsValue {
        let references: HashMap<String, crate::types::Value> = match references_from(values) {
            Ok(references) => references.into_iter().collect(),
            Err(error) => return json_to_js(serde_json::json!({ "error": error })),
        };
        let generation = self.interpreter.dictionary_generation();
        let scratch = match &mut self.scratch {
            Some((made, scratch)) if *made == generation => scratch,
            slot => &mut slot.insert((generation, self.interpreter.scratch())).1,
        };
        let outcome = Interpreter::evaluate_formula(scratch, text, &references);
        if outcome.is_err() {
            // What a failed formula left behind is no other formula's.
            self.scratch = None;
        }
        json_to_js(match outcome {
            Ok((value, scale)) => result_of(&value, scale),
            Err(error) => serde_json::json!({ "error": error }),
        })
    }

    /// `text` with each reference `replacements` (JSON: a reference as
    /// read, to what to write instead) names rewritten (`interpreter::guest`).
    #[wasm_bindgen]
    pub fn guest_rename(&self, text: &str, replacements: &str) -> String {
        match serde_json::from_str::<HashMap<String, String>>(replacements) {
            Ok(replacements) => rename_in_formula(text, &replacements),
            Err(_) => text.to_string(),
        }
    }

    /// Whether no shape may take `name`: a Word has it, or it is not one
    /// word of Ajisai.
    #[wasm_bindgen]
    pub fn guest_reserved(&self, name: &str) -> bool {
        self.interpreter.is_reserved_name(name)
    }
}
