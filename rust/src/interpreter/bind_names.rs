//! The names a `BIND` is given, read and checked once per name operand.
//!
//! A Word's body pushes each of its literals as the same value every time it
//! runs (`engine::Op::Bracket`), so `2 COLLECT [ 'A' 'B' ] BIND` in a common
//! function hands `BIND` the same name list on every call. Reading it into
//! names, checking that each is a name and no Core Word's, and folding each
//! to its key are functions of that text alone, so they are done once and
//! kept here, keyed by the identity of the operand's storage, which the entry
//! keeps alive. Whether a name is a User Word's is asked again on every call,
//! since the dictionary may have changed; and a name that was refused is
//! never kept, so a refusal is made, and worded, as it always is. Whether the
//! names were read here or afresh is unobservable (LANG.AUTHORITY.FREEDOM).

use crate::error::Result;
use crate::types::{Name, Value, ValueData};
use std::sync::Arc;

use super::bindings::binding_names;
use super::Interpreter;

/// How many name operands are kept before the cache starts afresh.
const ENTRIES: usize = 256;

/// One name as `BIND` uses it: upper-cased as the acyclicity check names
/// it, the key it is bound under, and the key a User Word would have.
pub(crate) struct BindName {
    pub(crate) upper: String,
    pub(crate) key: Name,
    pub(crate) word_key: String,
}

#[derive(Default)]
pub(crate) struct BindNameCache {
    entries: crate::fast_hash::FastMap<usize, (Value, Arc<[BindName]>)>,
}

fn storage(value: &Value) -> Option<usize> {
    match &value.data {
        ValueData::Text(text) => Some(Arc::as_ptr(text) as *const u8 as usize),
        ValueData::Vector(items) => Some(Arc::as_ptr(items) as usize),
        _ => None,
    }
}

impl Interpreter {
    /// The names `name_value` gives `BIND`, each checked as
    /// `check_bindable_name` checks it, in order, refusing as it refuses.
    pub(crate) fn checked_binding_names(&mut self, name_value: &Value) -> Result<Arc<[BindName]>> {
        let key = storage(name_value);
        if let Some(key) = key {
            if let Some((_, names)) = self.caches.bind_names.entries.get(&key) {
                let names = Arc::clone(names);
                for name in names.iter() {
                    self.check_not_user_word(&name.word_key)?;
                }
                return Ok(names);
            }
        }
        let written = binding_names(name_value)?;
        for name in &written {
            self.check_bindable_name(name)?;
        }
        // One name is bound under its canonical spelling, several each under
        // its upper case, as `op_bind` has always folded them.
        let one = written.len() == 1;
        let names: Arc<[BindName]> = written
            .into_iter()
            .map(|written| {
                let word_key = crate::word_name::canonical_word_name(&written).into_owned();
                let key = if one {
                    Name::from(word_key.as_str())
                } else {
                    Name::from(written.to_uppercase())
                };
                BindName {
                    upper: written.to_uppercase(),
                    key,
                    word_key,
                }
            })
            .collect();
        if let Some(key) = key {
            let entries = &mut self.caches.bind_names.entries;
            if entries.len() >= ENTRIES {
                entries.clear();
            }
            entries.insert(key, (name_value.clone(), Arc::clone(&names)));
        }
        Ok(names)
    }
}
