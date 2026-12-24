//! Ajisai as Rikyu Builder's guest language (spec/gui-semantics.md, Guest language): the
//! four calls every guest answers, over JSON. See `interpreter::guest`.

use std::collections::HashMap;

use super::{json_to_js, AjisaiInterpreter};
use crate::interpreter::guest::{rename_in_formula, Library};
use crate::interpreter::guest_value::{references_from, result_of};
use crate::interpreter::Interpreter;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl AjisaiInterpreter {
    /// `{ names, bound, plain }`: the names `text` refers to that no Word
    /// defines and it does not bind itself, the names it binds, and whether
    /// it is plain words; or `{ error }` when it cannot be read.
    #[wasm_bindgen]
    pub fn guest_read(&self, text: &str) -> JsValue {
        json_to_js(match self.library.words().read_formula(text) {
            Ok(read) => {
                serde_json::json!({ "names": read.names, "bound": read.bound, "plain": read.plain })
            }
            Err(error) => serde_json::json!({ "error": error }),
        })
    }

    /// The one value `text` leaves, given `values` (JSON: each written name
    /// to its value in the shared form), worked out apart from the session:
    /// the value in the shared form with `own` and `exact`, or
    /// `{ error }`.
    #[wasm_bindgen]
    pub fn guest_evaluate(&mut self, text: &str, values: &str) -> JsValue {
        let references: HashMap<String, crate::types::Value> = match references_from(values) {
            Ok(references) => references.into_iter().collect(),
            Err(error) => return json_to_js(serde_json::json!({ "error": error })),
        };
        let generation = self.library_generation;
        let library = &self.library;
        let scratch = match &mut self.scratch {
            Some((made, scratch)) if *made == generation => scratch,
            slot => &mut slot.insert((generation, library.words().scratch())).1,
        };
        let outcome = Interpreter::evaluate_formula_in(scratch, text, &references, Some(library));
        if outcome.is_err() {
            // What a failed formula left behind is no other formula's.
            self.scratch = None;
        }
        json_to_js(match outcome {
            Ok(value) => result_of(&value),
            Err(error) => serde_json::json!({ "error": error }),
        })
    }

    /// Sets the Words every formula may call besides the Core, and the only
    /// ones (the session's dictionary is the Ajisai editor's): `host_words`,
    /// the host's own (Rikyu Builder's common functions), then `code`, the
    /// workbook's shared code. Why they cannot be used, or null; shared code
    /// that cannot be used defines nothing, and the host's Words stay.
    #[wasm_bindgen]
    pub fn guest_set_library(&mut self, host_words: &str, code: &str) -> Option<String> {
        let loaded = Library::load(host_words, code, &self.interpreter);
        // Shared code that cannot be used defines nothing, as Lua's does not.
        let (library, problem) = match loaded {
            Ok(library) => (library, None),
            Err(error) => match Library::host(host_words, &self.interpreter) {
                Ok(library) => (library, Some(error)),
                Err(host_error) => (Library::empty(), Some(host_error)),
            },
        };
        self.library = library;
        self.library_generation += 1;
        self.scratch = None;
        problem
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
        self.library.words().is_reserved_name(name)
    }
}
