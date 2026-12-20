//! A Word's contract as a Record — the one shape `CONTRACT` answers for a Core
//! Word, a User Word and a block (LANG.CONTRACT.REGISTRY), in the vocabulary a
//! `#:contract` signature is written in: `takes` and `leaves`, each the count
//! of values, or `'variable'` where the data decides the count, and `field`,
//! `'closed'` or `'leaving'`. A Core Word's is registered and a User Word's or
//! a block's is inferred, in the same keys and the same vocabulary, so the two
//! compare.

use crate::interpreter::word_contract::{ContractFlow, WordContract};
use crate::kernel::generated::{generated_word, Arity, FieldClosure};
use crate::types::{RecordData, Value};

fn side(count: Option<u16>) -> Value {
    count.map_or_else(
        || Value::from_string("variable"),
        |count| Value::from_int(i64::from(count)),
    )
}

/// The two sides of an inferred contract, each its count or `None` for a
/// count the data decides.
fn contract_sides(contract: &WordContract) -> (Option<u16>, Option<u16>) {
    match contract.flow {
        ContractFlow::Fixed { consumes, produces } => (Some(consumes), Some(produces)),
        ContractFlow::Dynamic => (None, None),
    }
}

/// The two sides as `infer-contracts` spells them: the JSON of the Record.
pub(crate) fn contract_sides_json(
    contract: &WordContract,
) -> (serde_json::Value, serde_json::Value) {
    let json =
        |count: Option<u16>| count.map_or_else(|| serde_json::json!("variable"), |n| n.into());
    let (takes, leaves) = contract_sides(contract);
    (json(takes), json(leaves))
}

/// The inferred contract of a User Word or a block, as a Record.
pub(crate) fn contract_record(contract: &WordContract) -> Value {
    let (takes, leaves) = contract_sides(contract);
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
        side(count(word.stack_inputs)),
        side(count(word.stack_outputs)),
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
