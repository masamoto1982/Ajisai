//! How the User sheet writes a cell's numbers (spec/gui-semantics.md, Sheet).
//!
//! The Stack writes a number as its reduced `numerator/denominator`, which is
//! exact and hard to read in a spreadsheet. The sheet writes it as a decimal
//! under one rule: the text is either exactly the value or it starts with
//! `≈`. A number whose denominator has no prime factor but 2 and 5 has a
//! finite decimal and is written in full (`1433/20` is `71.65`); any other
//! number, and a finite decimal too long for a cell, is rounded to
//! [`SIGNIFICANT`] significant digits — a tie away from zero, as `FORMAT`
//! rounds — and marked (`1/3` is `≈0.3333333333`). The two points over zero
//! are written as they are. Nothing here is part of the value: the exact
//! value is shown beside it in the formula bar, and every text a program
//! reads is untouched.

use num_bigint::BigInt;
use num_traits::{One, Signed, Zero};
use std::cmp::Ordering;

use super::format_ops::{round_scaled, spell};
use super::json_encode::decimal_spelling;
use super::value_extraction_helpers::exact_real_of;
use crate::types::exact::ExactReal;
use crate::types::fraction::Fraction;
use crate::types::{Value, ValueData};

/// The significant digits a rounded number keeps.
pub(crate) const SIGNIFICANT: u32 = 10;
/// The most significant digits a finite decimal is written with in full.
const EXACT_DIGITS: usize = 15;
/// Decimal exponents outside `MIN_EXPONENT..=MAX_EXPONENT` are written in
/// scientific notation (`≈1.5e20`).
const MIN_EXPONENT: i64 = -6;
const MAX_EXPONENT: i64 = 14;
/// How far below one the exponent search looks before it gives up and
/// writes the number as `≈0`.
const SMALLEST_EXPONENT: i64 = -400;
/// A number past this many decimal digits in its numerator or denominator
/// no longer fits 64 bits; the sheet says how many it has.
const WIDE_DIGITS: usize = 19;

/// `value` as the sheet writes it: numbers by the rule above, Vectors as
/// `[ … ]` of their elements, anything else as the display writes it.
pub(crate) fn readable(value: &Value) -> String {
    match &value.data {
        ValueData::Scalar(_) | ValueData::ExactScalar(_) => readable_number(value),
        ValueData::Vector(_) | ValueData::Tensor { .. } => {
            let items: Vec<String> = (0..value.len())
                .filter_map(|index| value.child(index))
                .map(|child| readable(&child))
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

fn readable_number(value: &Value) -> String {
    let Some(x) = exact_real_of(value) else {
        return value.to_string();
    };
    if !x.is_finite() {
        return value.to_string();
    }
    if x.signum() == Ordering::Equal {
        return "0".to_string();
    }
    let exponent = decimal_exponent(&x);
    if let Some(text) = x.as_rational().and_then(decimal_spelling) {
        if significant_digits(&text) <= EXACT_DIGITS
            && exponent.is_some_and(|e| (MIN_EXPONENT..=MAX_EXPONENT).contains(&e))
        {
            return text;
        }
    }
    match exponent {
        Some(e) if (MIN_EXPONENT..=MAX_EXPONENT).contains(&e) => {
            let places = (i64::from(SIGNIFICANT) - 1 - e).max(0) as u64;
            format!("≈{}", trim_zeros(spell(&round_scaled(&x, places), places)))
        }
        Some(e) => format!("≈{}", scientific(&x, e)),
        None => "≈0".to_string(),
    }
}

/// `⌊log10 |x|⌋` of a finite non-zero `x`, or `None` when it lies below
/// [`SMALLEST_EXPONENT`].
fn decimal_exponent(x: &ExactReal) -> Option<i64> {
    let magnitude = if x.signum() == Ordering::Less {
        x.neg()
    } else {
        x.clone()
    };
    let one = ExactReal::from_integer(1);
    if magnitude.cmp_exact(&one) != Some(Ordering::Less) {
        let whole = magnitude.floor();
        let digits = whole
            .as_rational()
            .map_or(1, |f| f.numerator().to_string().len());
        return Some(digits as i64 - 1);
    }
    let ten = ExactReal::from_integer(10);
    let mut scaled = magnitude;
    for k in 1..=-SMALLEST_EXPONENT {
        scaled = scaled.mul(&ten);
        if scaled.cmp_exact(&one) != Some(Ordering::Less) {
            return Some(-k);
        }
    }
    None
}

/// `x` as `m.mmmmmmmmme±N` with [`SIGNIFICANT`] digits, `e` its exponent.
fn scientific(x: &ExactReal, e: i64) -> String {
    let power = BigInt::from(10).pow(e.unsigned_abs() as u32);
    let shift = if e >= 0 {
        Fraction::new(BigInt::one(), power)
    } else {
        Fraction::new(power, BigInt::one())
    };
    let mantissa = x.mul(&ExactReal::from_fraction(shift));
    let places = u64::from(SIGNIFICANT - 1);
    let mut n = round_scaled(&mantissa, places);
    let mut e = e;
    // Rounding 9.9999999996 up reaches 10: one more power of ten.
    if n.abs() >= BigInt::from(10).pow(SIGNIFICANT) {
        n /= 10;
        e += 1;
    }
    format!("{}e{e}", trim_zeros(spell(&n, places)))
}

fn trim_zeros(text: String) -> String {
    if text.contains('.') {
        text.trim_end_matches('0').trim_end_matches('.').to_string()
    } else {
        text
    }
}

fn significant_digits(text: &str) -> usize {
    text.chars()
        .filter(char::is_ascii_digit)
        .skip_while(|c| *c == '0')
        .count()
}

/// The most decimal digits any rational number in `value` carries in its
/// numerator or denominator, when that is past what 64 bits hold: the sheet
/// shows it so a slow cell says why.
pub(crate) fn wide_digits(value: &Value) -> Option<usize> {
    let widest = widest(value);
    (widest > WIDE_DIGITS).then_some(widest)
}

fn widest(value: &Value) -> usize {
    match &value.data {
        ValueData::Scalar(f) => digits_of(f),
        ValueData::Vector(_) | ValueData::Tensor { .. } => (0..value.len())
            .filter_map(|index| value.child(index))
            .map(|child| widest(&child))
            .max()
            .unwrap_or(0),
        _ => value.as_record().map_or(0, |record| {
            record.values().iter().map(widest).max().unwrap_or(0)
        }),
    }
}

fn digits_of(f: &Fraction) -> usize {
    let (numerator, denominator) = f.to_bigint_pair();
    let count = |n: BigInt| {
        if n.is_zero() {
            1
        } else {
            n.abs().to_string().len()
        }
    };
    count(numerator).max(count(denominator))
}
