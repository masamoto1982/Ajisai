//! How a typed Word's results are written on the Stack (spec/gui-semantics.md,
//! Stack).
//!
//! The display of a number is its reduced `numerator/denominator`, uniform
//! and type-blind (`types/display.rs`). A typed Word promises more: an `int`
//! is whole and a `decS` has at most S digits after the point, so its results
//! read as `3` and `71.65` without losing anything. The promise is the Word's,
//! not the value's, so it is kept beside the stack as a hint per slot, noted
//! when the Word returns and good only while that slot still holds the value
//! the Word left. Nothing here is part of the value: equality, digests,
//! `Output`, the agent protocol and every text a program reads are untouched.

use crate::types::{Value, ValueData};

use super::word_types::DeclaredType;
use super::Interpreter;

/// A slot's hint: the digits after the point its numbers are written with,
/// and the value it was noted for.
#[derive(Debug, Clone)]
pub(crate) struct DisplayHint {
    scale: u8,
    value: Value,
}

/// The digits after the point a declared type writes its numbers with:
/// `int` none, `decS` S, a Vector of either the same; `None` for any other.
pub(crate) fn display_scale(ty: &DeclaredType) -> Option<u8> {
    match ty {
        DeclaredType::Int => Some(0),
        DeclaredType::Dec(scale) => Some(*scale),
        DeclaredType::Vector(inner) => display_scale(inner),
        _ => None,
    }
}

/// Whether `slot` still holds the value a hint was noted for. A collection is
/// the same when it shares storage, which a slot the hint outlived never
/// does; a single value compares by value.
fn still_holds(noted: &Value, slot: &Value) -> bool {
    match (&noted.data, &slot.data) {
        (ValueData::Vector(a), ValueData::Vector(b)) => std::sync::Arc::ptr_eq(a, b),
        (ValueData::Tensor { data: a, .. }, ValueData::Tensor { data: b, .. }) => {
            std::sync::Arc::ptr_eq(a, b)
        }
        (ValueData::Scalar(_), ValueData::Scalar(_)) => noted == slot,
        _ => false,
    }
}

/// `value` written with its numbers at `scale` digits after the point
/// (`71.65`, `3`), where each number fits; any other part is written as the
/// display writes it. For the User sheet's cells, read like the Stack.
pub(crate) fn write_scaled(value: &Value, scale: u8) -> String {
    match &value.data {
        ValueData::Scalar(f) => scaled_number(f, scale).unwrap_or_else(|| value.to_string()),
        ValueData::Vector(_) | ValueData::Tensor { .. } => {
            let items: Vec<String> = (0..value.len())
                .filter_map(|index| value.child(index))
                .map(|child| write_scaled(&child, scale))
                .collect();
            if items.is_empty() {
                "[ ]".to_string()
            } else {
                format!("[ {} ]", items.join(" "))
            }
        }
        _ => value.to_string(),
    }
}

/// `f` with `scale` digits after the point, when its denominator divides
/// 10^scale.
fn scaled_number(f: &crate::types::fraction::Fraction, scale: u8) -> Option<String> {
    use num_bigint::BigInt;
    use num_traits::{Signed, Zero};
    let unit = BigInt::from(10u8).pow(u32::from(scale));
    let den = f.denominator();
    if den.is_zero() || !(&unit % &den).is_zero() {
        return None;
    }
    let scaled = f.numerator() * (unit / den);
    let digits = scaled.abs().to_string();
    let scale = usize::from(scale);
    let sign = if scaled.is_negative() { "-" } else { "" };
    if scale == 0 {
        return Some(format!("{sign}{digits}"));
    }
    let padded = format!("{digits:0>width$}", width = scale + 1);
    let (whole, fraction) = padded.split_at(padded.len() - scale);
    Some(format!("{sign}{whole}.{fraction}"))
}

impl Interpreter {
    /// Note the hints of a typed Word's results, which sit at `base..` on the
    /// stack in the order of `outputs`.
    pub(crate) fn note_display_hints(&mut self, base: usize, outputs: &[DeclaredType]) {
        for (position, ty) in outputs.iter().enumerate() {
            let slot = base + position;
            let Some(value) = self.stack.get(slot) else {
                continue;
            };
            let hint = display_scale(ty).map(|scale| DisplayHint {
                scale,
                value: value.clone(),
            });
            if hint.is_none() && self.display_hints.len() <= slot {
                continue;
            }
            if self.display_hints.len() <= slot {
                self.display_hints.resize(slot + 1, None);
            }
            self.display_hints[slot] = hint;
        }
    }

    /// The digits after the point each stack slot is written with, bottom
    /// first: `None` where no typed Word's promise still holds.
    pub fn stack_display_scales(&self) -> Vec<Option<u8>> {
        self.stack
            .iter()
            .enumerate()
            .map(|(slot, value)| {
                self.display_hints
                    .get(slot)
                    .and_then(Option::as_ref)
                    .filter(|hint| still_holds(&hint.value, value))
                    .map(|hint| hint.scale)
            })
            .collect()
    }

    /// Restore hints read by [`Self::stack_display_scales`] onto the stack as
    /// it stands, as a host does after carrying the stack to another
    /// interpreter.
    pub fn set_stack_display_scales(&mut self, scales: &[Option<u8>]) {
        self.display_hints = self
            .stack
            .iter()
            .zip(scales.iter().chain(std::iter::repeat(&None)))
            .map(|(value, scale)| {
                scale.map(|scale| DisplayHint {
                    scale,
                    value: value.clone(),
                })
            })
            .collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn scales(program: &str) -> Vec<Option<u8>> {
        let mut interp = Interpreter::new();
        interp.execute(program).await.expect("the program runs");
        interp.stack_display_scales()
    }

    #[tokio::test]
    async fn a_typed_result_keeps_its_scale_while_it_stays() {
        let word = "#:contract PRICE -> dec2\n[ 71.65 ] 'PRICE' DEF\n\
                    #:contract N -> int\n[ 3 ] 'N' DEF\n\
                    #:contract COL [dec2] -> [dec2]\n[ [ 3 MUL ] MAP ] 'COL' DEF\n";
        assert_eq!(
            scales(&format!("{word}PRICE N 1/2")).await,
            [Some(2), Some(0), None]
        );
        assert_eq!(scales(&format!("{word}[ 1.25 2 ] COL")).await, [Some(2)]);
    }

    #[tokio::test]
    async fn a_hint_ends_when_its_value_is_used() {
        let word = "#:contract PRICE -> dec2\n[ 71.65 ] 'PRICE' DEF\n";
        assert_eq!(scales(&format!("{word}PRICE 1/3 ADD")).await, [None]);
        assert_eq!(scales(&format!("{word}PRICE 1 ADD 5")).await, [None, None]);
        assert_eq!(scales(&format!("{word}1 PRICE 2 COLLECT")).await, [None]);
    }

    #[tokio::test]
    async fn a_scaled_value_is_written_with_its_digits() {
        let mut interp = Interpreter::new();
        interp
            .execute("71.65 -0.5 [ 1.2 3 ] 1/3 7 [ ]")
            .await
            .unwrap();
        let written: Vec<String> = interp
            .get_stack()
            .iter()
            .zip([2, 2, 2, 2, 0, 2])
            .map(|(value, scale)| write_scaled(value, scale))
            .collect();
        assert_eq!(
            written,
            ["71.65", "-0.50", "[ 1.20 3.00 ]", "1/3", "7", "[ ]"]
        );
    }

    #[tokio::test]
    async fn untyped_and_rat_results_have_none() {
        let word = "#:contract HALF int -> rat\n[ 2 DIV ] 'HALF' DEF\n";
        assert_eq!(scales(&format!("{word}3 HALF 7")).await, [None, None]);
    }

    #[tokio::test]
    async fn hints_carry_to_another_interpreter_with_the_stack() {
        let mut from = Interpreter::new();
        from.execute("#:contract PRICE -> dec2\n[ 71.65 ] 'PRICE' DEF\nPRICE 4")
            .await
            .unwrap();
        let scales = from.stack_display_scales();
        let mut to = Interpreter::new();
        to.update_stack(from.get_stack().iter().cloned().collect::<Vec<Value>>());
        to.set_stack_display_scales(&scales);
        assert_eq!(to.stack_display_scales(), [Some(2), None]);
    }

    #[tokio::test]
    async fn the_stack_view_marks_every_number_under_a_hinted_slot() {
        let mut interp = Interpreter::new();
        interp
            .execute("#:contract COL -> [dec2]\n[ [ 1.25 3 ] ] 'COL' DEF\nCOL 7")
            .await
            .unwrap();
        let view = crate::agent::stack_view::stack_view_json_with_scales(
            interp.get_stack().as_slice(),
            &interp.stack_display_scales(),
        );
        assert_eq!(view[0]["value"][0]["displayScale"], 2);
        assert_eq!(view[0]["value"][1]["displayScale"], 2);
        assert!(view[1].get("displayScale").is_none());
    }
}
