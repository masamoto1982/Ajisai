//! A Word's contract as a Record — the one shape `CONTRACT` answers for a Core
//! Word, a User Word and a block (LANG.CONTRACT.REGISTRY), in the vocabulary a
//! `#:contract` signature is written in: `takes` and `leaves`, each a Vector
//! of one type name per value (`'any'` where no type is declared) or
//! `'variable'` where the data decides the count, and `field`, `'closed'` or
//! `'leaving'`. A Core Word's is registered and a User Word's or a block's is
//! inferred, in the same keys and the same vocabulary, so the two compare.

use crate::interpreter::word_contract::{ContractFlow, WordContract};
use crate::interpreter::word_types::{DeclaredType, Signature};
use crate::kernel::generated::{generated_word, Arity, FieldClosure};
use crate::types::{RecordData, Value};

/// One side of a contract: the declared types when a signature names as
/// many as the count, else `any` per value, or `None` for a count the data
/// decides.
fn type_names(count: Option<u16>, declared: Option<&[DeclaredType]>) -> Option<Vec<String>> {
    let count = count?;
    Some(match declared {
        Some(types) if types.len() == usize::from(count) => {
            types.iter().map(ToString::to_string).collect()
        }
        _ => vec!["any".to_string(); usize::from(count)],
    })
}

fn side(names: Option<Vec<String>>) -> Value {
    names.map_or_else(
        || Value::from_string("variable"),
        |names| Value::from_vector(names.iter().map(|n| Value::from_string(n)).collect()),
    )
}

/// The two sides of an inferred contract, each its type names or `None`
/// for a count the data decides, with the types a signature declares.
fn contract_sides(
    contract: &WordContract,
    signature: Option<&Signature>,
) -> (Option<Vec<String>>, Option<Vec<String>>) {
    let (takes, leaves) = match contract.flow {
        ContractFlow::Fixed { consumes, produces } => (Some(consumes), Some(produces)),
        ContractFlow::Dynamic => (None, None),
    };
    (
        type_names(takes, signature.map(|sig| sig.inputs.as_slice())),
        type_names(leaves, signature.map(|sig| sig.outputs.as_slice())),
    )
}

/// The two sides as `infer-contracts` spells them: the JSON of the Record.
pub(crate) fn contract_sides_json(
    contract: &WordContract,
    signature: Option<&Signature>,
) -> (serde_json::Value, serde_json::Value) {
    let json = |names: Option<Vec<String>>| {
        names.map_or_else(|| serde_json::json!("variable"), |n| serde_json::json!(n))
    };
    let (takes, leaves) = contract_sides(contract, signature);
    (json(takes), json(leaves))
}

/// The inferred contract of a User Word or a block, as a Record.
pub(crate) fn contract_record(contract: &WordContract, signature: Option<&Signature>) -> Value {
    let (takes, leaves) = contract_sides(contract, signature);
    record(side(takes), side(leaves), contract.field)
}

/// The registered contract of a Core Word, read off the arity
/// `spec/words.json` declares rather than off the mass contract the
/// analyzers use: a Word whose arity the data decides on one side keeps
/// its fixed count on the other — `COLLECT` answers one Vector and `EXEC`
/// reads one block — which `ContractFlow::Dynamic` cannot carry.
pub(crate) fn core_contract_record(canonical: &str) -> Option<Value> {
    let word = generated_word(canonical)?;
    let count = |arity: Arity| match arity {
        Arity::Fixed(count) => Some(u16::from(count)),
        Arity::Variable => None,
    };
    Some(record(
        side(type_names(count(word.stack_inputs), None)),
        side(type_names(count(word.stack_outputs), None)),
        word.field,
    ))
}

fn record(takes: Value, leaves: Value, field: FieldClosure) -> Value {
    let keys = ["takes", "leaves", "field"]
        .map(Value::from_string)
        .to_vec();
    let values = vec![takes, leaves, Value::from_string(field.as_spec_str())];
    Value::from_record(RecordData::new(keys, values).expect("contract keys are distinct"))
}
