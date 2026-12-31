//! What the interpreter keeps between Words only so as not to work the same
//! thing out twice: the names a `BIND` operand gives (`bind_names`) and the
//! measure of the container the last `GET` read. Each is a pure function of
//! a value the entry keeps alive, so whether it was found here or worked out
//! afresh is unobservable (LANG.AUTHORITY.FREEDOM).

use crate::interpreter::runtime_limits::ElementCost;
use crate::types::{Value, ValueData};

#[derive(Default)]
pub(crate) struct RunCaches {
    pub(crate) bind_names: super::bind_names::BindNameCache,
    /// The container a lifted `GET` reads at every lane, and its measure:
    /// `GET [ … ] GET` over n indices would otherwise measure the same
    /// container n times.
    measured: Option<(Value, ElementCost)>,
}

fn same_storage(a: &Value, b: &Value) -> bool {
    match (&a.data, &b.data) {
        (ValueData::Vector(x), ValueData::Vector(y)) => std::sync::Arc::ptr_eq(x, y),
        (ValueData::Tensor { data: x, shape: p }, ValueData::Tensor { data: y, shape: q }) => {
            std::sync::Arc::ptr_eq(x, y) && std::sync::Arc::ptr_eq(p, q)
        }
        _ => false,
    }
}

impl RunCaches {
    /// `element_cost(value)`, read from the last container measured when
    /// `value` shares its storage.
    pub(crate) fn element_cost(&mut self, value: &Value) -> ElementCost {
        if let Some((held, cost)) = &self.measured {
            if same_storage(held, value) {
                return *cost;
            }
        }
        let cost = super::collection_meter::element_cost(value);
        if matches!(value.data, ValueData::Vector(_) | ValueData::Tensor { .. }) {
            self.measured = Some((value.clone(), cost));
        }
        cost
    }
}
