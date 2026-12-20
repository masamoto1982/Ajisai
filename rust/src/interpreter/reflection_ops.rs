//! The reflection Word `CONTRACT`
//! (LANG.DICTIONARY.RESOLUTION, LANG.DICTIONARY.MUTATION, LANG.CONTRACT.REGISTRY,
//! LANG.CONTRACT.CHECK).
//!
//! It reads what the machine already knows about its dictionary from inside
//! the language — the resolution execution itself performs and the contract
//! record the registry already holds — and runs nothing.
//!
//! `CONTRACT` names a Word the way `DEF`, `BIND` and `DEL` do, by a String,
//! or by a Symbol (a bare name written inside `[ ]`). Looking a contract up
//! from text is safe for the acyclicity check (LANG.DICTIONARY.ACYCLIC),
//! which is complete only because no Word turns text into a *call*: reading a
//! contract calls nothing, and the answer is a Record, never a Symbol.
//!
//! `CONTRACT` also takes a block, whose contract it infers the way
//! `ajisai check` does — the pre-execution check reached from
//! inside the language (LANG.CONTRACT.CHECK) — never evaluating it, so the
//! call carries none of the block's own effects.

use super::ordering_ops::{restore, take_operand};
use crate::builtins::lookup_builtin_spec;
use crate::error::{AjisaiError, NilReason, Result};
use crate::interpreter::collection_meter;
use crate::interpreter::contract_record::{contract_record, core_contract_record};
use crate::interpreter::Interpreter;
use crate::types::{Value, ValueData};
use crate::word_name::canonical_word_name;

fn not_a_name(got: &str) -> AjisaiError {
    AjisaiError::declared(
        "notASymbol",
        format!("expected a name of a Word (a String or a Symbol) or a block, got {got}"),
    )
}

/// The name a Symbol resolves under: case folded.
fn canonical_name(symbol: &str) -> String {
    canonical_word_name(symbol).into_owned()
}

/// Which tier a canonical name lives in, if any.
enum Resolved {
    Core,
    User,
}

fn resolve(interp: &Interpreter, canonical: &str) -> Option<Resolved> {
    if lookup_builtin_spec(canonical).is_some() {
        Some(Resolved::Core)
    } else if interp.user_words.contains_key(canonical) {
        Some(Resolved::User)
    } else {
        None
    }
}

fn symbol_name(value: &Value) -> Option<String> {
    match &value.data {
        ValueData::Symbol(name) => Some(name.to_string()),
        _ => None,
    }
}

/// A Word's name as `CONTRACT` reads it: a Symbol, or a String spelling one.
fn word_name(value: &Value) -> Option<String> {
    match &value.data {
        ValueData::Text(text) => Some(String::from(&**text)),
        _ => symbol_name(value),
    }
}

/// `CONTRACT ( [ name | code ] -> [ record ] )`: the registered contract of
/// a Core Word, the inferred contract of a User Word or of a block (never
/// evaluated); `notFound` for a name (String or Symbol) of neither.
pub(crate) fn op_contract(interp: &mut Interpreter) -> Result<()> {
    let operand = take_operand(interp)?;
    // A block's inference walks the whole block, charged before it runs.
    if operand.is_vector() {
        if let Err(e) = collection_meter::charge_walk_of(interp, &operand) {
            restore(interp, operand);
            return Err(e);
        }
    }
    if let Some(elements) = operand.as_vector_view() {
        // A block: the same inference `ajisai check` runs, over
        // the block's tokens, without running one of them.
        let tokens = match crate::interpreter::value_as_code::value_elements_to_tokens(&elements) {
            Ok(tokens) => tokens,
            Err(e) => {
                restore(interp, operand);
                return Err(e);
            }
        };
        let contract = interp.infer_contract_for_block(&tokens);
        interp.stack.push(contract_record(&contract, None));
        return Ok(());
    }
    let Some(name) = word_name(&operand) else {
        let got = crate::types::Value::domain_name(&operand);
        restore(interp, operand);
        return Err(not_a_name(got));
    };
    let canonical = canonical_name(&name);
    let answer = match resolve(interp, &canonical) {
        Some(Resolved::Core) => core_contract_record(&canonical),
        Some(Resolved::User) => interp.infer_word_contract(&canonical).map(|contract| {
            let signature = interp
                .user_words
                .get(&canonical)
                .and_then(|def| def.signature.clone());
            contract_record(&contract, signature.as_deref())
        }),
        None => None,
    };
    match answer {
        Some(record) => interp.stack.push(record),
        None => interp
            .stack
            .push(Value::nil_with_reason(NilReason::NotFound)),
    }
    Ok(())
}
