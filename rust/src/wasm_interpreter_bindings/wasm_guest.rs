//! Ajisai as Rikyu Builder's guest language (spec/gui-semantics.md, Guest language): the
//! four calls every guest answers, over JSON. See `interpreter::guest`.

use std::collections::HashMap;

use super::{json_to_js, AjisaiInterpreter};
use crate::interpreter::guest::{rename_in_formula, Library};
use crate::interpreter::guest_value::{
    held_result_of, own_of, references_held, result_of, worth_holding,
};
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
    /// to its value in the shared form, or `{ held: n }` for a value kept
    /// here, one sent whole with `keep: true` to be kept), worked out apart
    /// from the session: the value in the shared form with `own` and
    /// `exact`, or, a Vector, a Record or a tensor, with the number it is
    /// now kept by (`held`) instead; or `{ error }`. Either way `took`
    /// names the values sent that are now kept, each with its number.
    #[wasm_bindgen]
    pub fn guest_evaluate(&mut self, text: &str, values: &str) -> JsValue {
        let (references, took) = match references_held(values, &mut self.held) {
            Ok(read) => read,
            Err(error) => return json_to_js(serde_json::json!({ "error": error })),
        };
        let references: HashMap<String, crate::types::Value> = references.into_iter().collect();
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
        let mut answer = match outcome {
            Ok(value) if worth_holding(&value) => {
                let id = self.held.hold(value.clone());
                held_result_of(&value, id)
            }
            Ok(value) => result_of(&value),
            Err(error) => serde_json::json!({ "error": error }),
        };
        if !took.is_empty() {
            if let Some(object) = answer.as_object_mut() {
                let kept: serde_json::Map<String, serde_json::Value> = took
                    .into_iter()
                    .map(|(name, id)| (name, serde_json::Value::from(id)))
                    .collect();
                object.insert("took".to_string(), serde_json::Value::Object(kept));
            }
        }
        json_to_js(answer)
    }

    /// The lossless form of the value kept by `id`, or nothing when none is.
    #[wasm_bindgen]
    pub fn guest_held_own(&self, id: u32) -> Option<String> {
        self.held.get(id).map(own_of)
    }

    /// How Ajisai writes the value kept by `id`, or nothing when none is.
    #[wasm_bindgen]
    pub fn guest_held_exact(&self, id: u32) -> Option<String> {
        self.held.get(id).map(|value| value.to_string())
    }

    /// Lets go of the value kept by `id`: Rikyu Builder no longer holds it.
    #[wasm_bindgen]
    pub fn guest_release(&mut self, id: u32) {
        self.held.release(id);
    }

    /// How many values are kept, for tests that what is let go is gone.
    #[wasm_bindgen]
    pub fn guest_held_count(&self) -> usize {
        self.held.len()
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
