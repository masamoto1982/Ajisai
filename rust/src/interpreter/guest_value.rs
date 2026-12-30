//! Values as they cross into and out of Rikyu Builder (spec/gui-semantics.md,
//! Guest language), in the form every guest language shares: JSON tagged by `t`.
//!
//! A number Ajisai holds exactly crosses as its numerator and denominator
//! (`num`); an exact irrational as its sign, decimal exponent and leading
//! digits, truncated toward zero (`real`), which is all Rikyu Builder needs to
//! write it by its `≈` rule, rounding exactly; a number another language
//! holds as a binary float crosses as `float` and comes into Ajisai as the
//! exact rational the float is. The rest — Strings, Booleans, NIL, Symbols,
//! Vectors and Records — cross as themselves. Alongside a value Ajisai made,
//! Rikyu Builder keeps the value's lossless form (`own`, `value_persist`), so a
//! shape that reads it reads the very value, an irrational or a NIL's reason
//! included.

use num_bigint::BigInt;
use num_traits::{One, Zero};
use serde_json::{json, Map, Value as Json};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::str::FromStr;

use crate::types::exact::ExactReal;
use crate::types::fraction::Fraction;
use crate::types::{Value, ValueData};

/// How many leading digits an irrational crosses with: enough for Rikyu Builder
/// to round it to ten significant digits wherever its point stands (fifteen
/// before the point at most) and see the digit after.
pub const REAL_DIGITS: u32 = 17;

/// How far below one Rikyu Builder looks for a number's first digit before it
/// writes it as `≈0`; an irrational that small crosses with no digits.
const SMALLEST_EXPONENT: i64 = -400;

/// `value` in the shared form.
pub fn to_guest(value: &Value) -> Json {
    match &value.data {
        ValueData::Boolean(b) => json!({ "t": "bool", "v": b }),
        ValueData::Scalar(f) => {
            let (n, d) = f.to_bigint_pair();
            json!({ "t": "num", "n": n.to_string(), "d": d.to_string() })
        }
        ValueData::ExactScalar(x) => real(x),
        ValueData::Vector(_) | ValueData::Tensor { .. } => json!({
            "t": "list",
            "items": (0..value.len())
                .filter_map(|index| value.child(index))
                .map(|child| to_guest(&child))
                .collect::<Vec<_>>(),
        }),
        ValueData::Nil(_) => json!({ "t": "nil" }),
        ValueData::Symbol(name) => json!({ "t": "sym", "v": name.as_ref() }),
        ValueData::Text(text) => json!({ "t": "str", "v": text.as_ref() }),
        ValueData::Record(record) => json!({
            "t": "record",
            "entries": record
                .keys()
                .iter()
                .zip(record.values().iter())
                .map(|(key, value)| json!([to_guest(key), to_guest(value)]))
                .collect::<Vec<_>>(),
        }),
    }
}

/// An exact irrational as `{ t: 'real', sign, exponent, digits }`: `exponent`
/// is `⌊log10 |x|⌋` and `digits` the first [`REAL_DIGITS`] digits of `|x|`,
/// cut, not rounded. A number too small to find its first digit has none.
fn real(x: &ExactReal) -> Json {
    let sign = if x.signum() == Ordering::Less {
        "-"
    } else {
        ""
    };
    let magnitude = if sign.is_empty() { x.clone() } else { x.neg() };
    match decimal_exponent(&magnitude) {
        Some(exponent) => {
            let shift = i64::from(REAL_DIGITS) - 1 - exponent;
            let digits = magnitude.mul(&power_of_ten(shift)).floor();
            let digits = digits
                .as_rational()
                .map_or_else(String::new, |f| f.numerator().to_string());
            json!({ "t": "real", "sign": sign, "exponent": exponent, "digits": digits })
        }
        None => json!({ "t": "real", "sign": sign, "exponent": null, "digits": "" }),
    }
}

fn power_of_ten(k: i64) -> ExactReal {
    let power = BigInt::from(10).pow(k.unsigned_abs() as u32);
    ExactReal::from_fraction(if k >= 0 {
        Fraction::new(power, BigInt::one())
    } else {
        Fraction::new(BigInt::one(), power)
    })
}

/// `⌊log10 x⌋` of a positive `x`, or `None` below [`SMALLEST_EXPONENT`].
fn decimal_exponent(x: &ExactReal) -> Option<i64> {
    let one = ExactReal::from_integer(1);
    if x.cmp_exact(&one) != Some(Ordering::Less) {
        let whole = x.floor();
        let digits = whole
            .as_rational()
            .map_or(1, |f| f.numerator().to_string().len());
        return Some(digits as i64 - 1);
    }
    let ten = ExactReal::from_integer(10);
    let mut scaled = x.clone();
    for k in 1..=-SMALLEST_EXPONENT {
        scaled = scaled.mul(&ten);
        if scaled.cmp_exact(&one) != Some(Ordering::Less) {
            return Some(-k);
        }
    }
    None
}

/// A value in the shared form, read back: from its lossless form when it
/// carries one Ajisai made, else from what it says.
pub fn from_guest(json: &Json) -> Result<Value, String> {
    if let Some(own) = json.get("own").and_then(Json::as_str) {
        let mut values = crate::types::value_persist::decode_stack(own)?;
        if values.len() == 1 {
            return Ok(values.remove(0));
        }
    }
    let text = |key: &str| -> Result<&str, String> {
        json.get(key)
            .and_then(Json::as_str)
            .ok_or_else(|| format!("A value has no '{key}'"))
    };
    let integer = |key: &str| -> Result<BigInt, String> {
        BigInt::from_str(text(key)?).map_err(|_| format!("A value's '{key}' is not an integer"))
    };
    match json.get("t").and_then(Json::as_str) {
        Some("num") => {
            if let Some(fraction) = small_number(json) {
                return Ok(Value::from_fraction(fraction));
            }
            Ok(Value::from_fraction(Fraction::new(
                integer("n")?,
                integer("d")?,
            )))
        }
        Some("float") => {
            let v = json
                .get("v")
                .and_then(Json::as_f64)
                .ok_or("A float has no 'v'")?;
            Ok(Value::from_fraction(fraction_of_float(v)))
        }
        Some("str") => Ok(Value::from_string(text("v")?)),
        Some("bool") => Ok(Value::from_bool(
            json.get("v")
                .and_then(Json::as_bool)
                .ok_or("A bool has no 'v'")?,
        )),
        Some("nil") => Ok(Value::nil()),
        Some("sym") => Ok(Value::from_symbol(text("v")?)),
        Some("list") if json.get("items").is_none() => packed_list(json),
        Some("list") => {
            let items = json
                .get("items")
                .and_then(Json::as_array)
                .ok_or("A list has no 'items'")?;
            if let Some(column) = number_column(items) {
                return Ok(column);
            }
            Ok(Value::from_vector_promoted(
                items.iter().map(from_guest).collect::<Result<_, _>>()?,
            ))
        }
        Some("record") => {
            let entries = json
                .get("entries")
                .and_then(Json::as_array)
                .ok_or("A record has no 'entries'")?;
            let mut keys = Vec::with_capacity(entries.len());
            let mut values = Vec::with_capacity(entries.len());
            for entry in entries {
                match entry.as_array().map(Vec::as_slice) {
                    Some([key, value]) => {
                        keys.push(from_guest(key)?);
                        values.push(from_guest(value)?);
                    }
                    _ => return Err("A record entry is not a [key, value] pair".to_string()),
                }
            }
            crate::types::RecordData::new(keys, values)
                .map(Value::from_record)
                .map_err(|error| format!("A record could not be built: {error:?}"))
        }
        Some("real") => Err("An irrational can be read only as the value Ajisai made".to_string()),
        Some(other) => Err(format!("A value of kind '{other}' cannot be read")),
        None => Err("A value has no kind".to_string()),
    }
}

/// A List sent packed: `{ t: 'list', nums, dens }`, each numerator over its
/// denominator as decimal text, or `{ t: 'list', strs }`, each String. Read
/// into a dense column when every number fits a machine word.
fn packed_list(json: &Json) -> Result<Value, String> {
    let texts = |key: &str| -> Option<Vec<&str>> {
        json.get(key)?
            .as_array()?
            .iter()
            .map(Json::as_str)
            .collect::<Option<Vec<&str>>>()
    };
    if let Some(strings) = texts("strs") {
        return Ok(Value::from_vector(
            strings.into_iter().map(Value::from_string).collect(),
        ));
    }
    let (Some(nums), Some(dens)) = (texts("nums"), texts("dens")) else {
        return Err("A list has no 'items'".to_string());
    };
    if nums.len() != dens.len() {
        return Err("A list's 'nums' and 'dens' differ in length".to_string());
    }
    let small = |n: &str, d: &str| -> Option<(i64, i64)> {
        Fraction::create_from_i128(
            i128::from(n.parse::<i64>().ok()?),
            i128::from(d.parse::<i64>().ok()?),
        )
        .extract_i64_pair()
    };
    let pairs: Option<Vec<(i64, i64)>> = nums.iter().zip(&dens).map(|(n, d)| small(n, d)).collect();
    if let Some(pairs) = pairs.filter(|pairs| !pairs.is_empty()) {
        let len = pairs.len();
        let (nums, dens): (Vec<i64>, Vec<i64>) = pairs.into_iter().unzip();
        let pure = dens.iter().all(|&d| d == 1);
        return Ok(Value::from_dense_tensor(
            crate::types::DenseTensor::from_columns(nums, dens, [len], pure),
            vec![len],
        ));
    }
    let lanes = nums
        .iter()
        .zip(&dens)
        .map(|(n, d)| {
            let big = |text: &str| {
                BigInt::from_str(text).map_err(|_| format!("A number '{text}' is not an integer"))
            };
            Ok(Value::from_fraction(Fraction::new(big(n)?, big(d)?)))
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok(Value::from_vector_promoted(lanes))
}

/// A `num` whose numerator and denominator each fit a machine word, read
/// without a big integer on the way, reduced as `Fraction::new` reduces it.
fn small_number(json: &Json) -> Option<Fraction> {
    let part = |key: &str| json.get(key)?.as_str()?.parse::<i64>().ok();
    Some(Fraction::create_from_i128(
        i128::from(part("n")?),
        i128::from(part("d")?),
    ))
}

/// `items`, when each is a `num` that fits a machine word and none carries
/// Ajisai's own form, as the dense column a Vector of those numbers is:
/// written straight into its columns, with no `Value` built for a lane.
fn number_column(items: &[Json]) -> Option<Value> {
    if items.is_empty() {
        return None;
    }
    let mut nums = Vec::with_capacity(items.len());
    let mut dens = Vec::with_capacity(items.len());
    for item in items {
        if item.get("t").and_then(Json::as_str) != Some("num") || item.get("own").is_some() {
            return None;
        }
        let (n, d) = small_number(item)?.extract_i64_pair()?;
        nums.push(n);
        dens.push(d);
    }
    let pure = dens.iter().all(|&d| d == 1);
    let len = nums.len();
    Some(Value::from_dense_tensor(
        crate::types::DenseTensor::from_columns(nums, dens, [len], pure),
        vec![len],
    ))
}

/// The exact rational a binary float is; NaN is `0/0`, either infinity `1/0`.
fn fraction_of_float(v: f64) -> Fraction {
    if v.is_nan() {
        return Fraction::new(BigInt::zero(), BigInt::zero());
    }
    if v.is_infinite() {
        return Fraction::new(BigInt::one(), BigInt::zero());
    }
    if v == 0.0 {
        return Fraction::new(BigInt::zero(), BigInt::one());
    }
    let bits = v.to_bits();
    let negative = bits >> 63 == 1;
    let exponent = ((bits >> 52) & 0x7ff) as i64;
    let fraction = bits & ((1u64 << 52) - 1);
    let (mantissa, exponent) = if exponent == 0 {
        (fraction, -1074)
    } else {
        (fraction | (1u64 << 52), exponent - 1075)
    };
    let mut numerator = BigInt::from(mantissa);
    if negative {
        numerator = -numerator;
    }
    if exponent >= 0 {
        Fraction::new(numerator << exponent as usize, BigInt::one())
    } else {
        Fraction::new(numerator, BigInt::one() << (-exponent) as usize)
    }
}

/// The values a host sends for a formula's references: a JSON object, each
/// written name to its value. Names ignore case, as Words' do.
pub fn references_from(json: &str) -> Result<Vec<(String, Value)>, String> {
    let parsed: Json =
        serde_json::from_str(json).map_err(|error| format!("Values could not be read: {error}"))?;
    let object: &Map<String, Json> = parsed.as_object().ok_or("Values are not an object")?;
    object
        .iter()
        .map(|(name, value)| {
            Ok((
                crate::word_name::canonical_word_name(name).into_owned(),
                from_guest(value)
                    .map_err(|error| format!("The value of {name} could not be read: {error}"))?,
            ))
        })
        .collect()
}

/// `value` in the shared form, with what Rikyu Builder shows beside it: its
/// lossless form and how Ajisai writes it exactly.
pub fn result_of(value: &Value) -> Json {
    let mut json = to_guest(value);
    if let Some(object) = json.as_object_mut() {
        object.insert("own".to_string(), Json::String(own_of(value)));
        object.insert("exact".to_string(), Json::String(value.to_string()));
    }
    json
}

/// Values a host keeps here by number between formulas (V-05), so a value a
/// formula made, or a large one the host sent once, crosses again as its
/// number rather than as JSON to be read afresh. The host says when it no
/// longer needs one (`release`), as it lets go of the value on its side.
#[derive(Debug, Default)]
pub struct HeldValues {
    values: HashMap<u32, Value>,
    next: u32,
}

impl HeldValues {
    /// Keeps `value`, answering the number it is kept by.
    pub fn hold(&mut self, value: Value) -> u32 {
        self.next = self.next.wrapping_add(1);
        self.values.insert(self.next, value);
        self.next
    }

    /// The value kept by `id`.
    pub fn get(&self, id: u32) -> Option<&Value> {
        self.values.get(&id)
    }

    /// Lets go of the value kept by `id`.
    pub fn release(&mut self, id: u32) {
        self.values.remove(&id);
    }

    /// How many values are kept.
    pub fn len(&self) -> usize {
        self.values.len()
    }

    /// Whether none is.
    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }
}

/// A formula's references, each name (upper-cased) with its value, and the
/// values sent that are now kept, each name as sent with its number.
pub type HeldReferences = (Vec<(String, Value)>, Vec<(String, u32)>);

/// The values a host sends for a formula's references, as
/// [`references_from`] reads them, but where an entry may be
/// `{ "held": n }`, a value kept here, and one sent whole may carry
/// `"keep": true`, asking that it be kept: answered with, for each kept,
/// its name as sent and its number.
pub fn references_held(json: &str, held: &mut HeldValues) -> Result<HeldReferences, String> {
    let parsed: Json =
        serde_json::from_str(json).map_err(|error| format!("Values could not be read: {error}"))?;
    let object: &Map<String, Json> = parsed.as_object().ok_or("Values are not an object")?;
    let mut references = Vec::with_capacity(object.len());
    let mut took = Vec::new();
    for (name, entry) in object {
        let value = match entry.get("held").and_then(Json::as_u64) {
            Some(id) => held
                .get(id as u32)
                .cloned()
                .ok_or_else(|| format!("The value of {name} is no longer kept"))?,
            None => {
                let value = from_guest(entry)
                    .map_err(|error| format!("The value of {name} could not be read: {error}"))?;
                if entry.get("keep").and_then(Json::as_bool) == Some(true) {
                    took.push((name.clone(), held.hold(value.clone())));
                }
                value
            }
        };
        references.push((
            crate::word_name::canonical_word_name(name).into_owned(),
            value,
        ));
    }
    Ok((references, took))
}

/// Whether a formula's result is kept for the host rather than written out
/// whole beside its shared form: a Vector, a Record or a dense tensor, the
/// values that grow with the data.
pub fn worth_holding(value: &Value) -> bool {
    matches!(
        value.data,
        ValueData::Vector(_) | ValueData::Record(_) | ValueData::Tensor { .. }
    )
}

/// `value`, kept by `id`, in the shared form with its number (`held`) in
/// place of its lossless form and how Ajisai writes it, which the host asks
/// for by the number when it needs them.
///
/// A rectangular List of integers a host number holds exactly (a board, a
/// grid of counts) crosses as its shape and its numbers in order instead,
/// `{ t: 'list', shape, ints }`, which the host reads back as the very List
/// in the shared form (A-3): the same value, without a tagged object and two
/// strings per element to write and read.
pub fn held_result_of(value: &Value, id: u32) -> Json {
    let mut json = match integer_grid(value) {
        Some((shape, ints)) => json!({ "t": "list", "shape": shape, "ints": ints }),
        None => match fraction_grid(value) {
            Some((shape, nums, dens)) => {
                json!({ "t": "list", "shape": shape, "nums": nums, "dens": dens })
            }
            None => to_guest(value),
        },
    };
    if let Some(object) = json.as_object_mut() {
        object.insert("held".to_string(), Json::from(id));
    }
    json
}

/// The largest integer a host's number (an IEEE double) holds exactly.
const HOST_SAFE_INTEGER: i64 = (1 << 53) - 1;

/// `value`'s shape and its numbers in order, when it is a non-empty List
/// whose every level has the same length all through and whose every
/// element is an integer within [`HOST_SAFE_INTEGER`]; otherwise nothing.
pub fn integer_grid(value: &Value) -> Option<(Vec<usize>, Vec<i64>)> {
    if let Some((shape, nums, dens)) = dense_numbers(value) {
        // A dense Tensor's lanes are read off its columns, no lane built.
        return dens.iter().all(|&d| d == 1).then(|| (shape, nums.to_vec()));
    }
    if !matches!(value.data, ValueData::Vector(_) | ValueData::Tensor { .. }) {
        return None;
    }
    let mut shape = Vec::new();
    let mut ints = Vec::new();
    grid_walk(value, 0, &mut shape, &mut ints).then_some((shape, ints))
}

/// A dense Tensor of numbers with no NIL lane, every numerator and
/// denominator within [`HOST_SAFE_INTEGER`]: its shape and its columns.
fn dense_numbers(value: &Value) -> Option<(Vec<usize>, &[i64], &[i64])> {
    let ValueData::Tensor { data, shape } = &value.data else {
        return None;
    };
    if data.is_empty() || !data.absent().lanes().is_empty() || shape.contains(&0) {
        return None;
    }
    let numbers = data.columns()?;
    let safe = |column: &[i64]| column.iter().all(|x| x.abs() <= HOST_SAFE_INTEGER);
    (safe(numbers.numerators) && safe(numbers.denominators))
        .then(|| (shape.to_vec(), numbers.numerators, numbers.denominators))
}

/// `value`'s shape, numerators and denominators, when it is a dense Tensor
/// of numbers that are not all integers ([`dense_numbers`]): it crosses as
/// `{ t: 'list', shape, nums, dens }`, read back as the List of `num`s.
pub fn fraction_grid(value: &Value) -> Option<(Vec<usize>, Vec<i64>, Vec<i64>)> {
    let (shape, nums, dens) = dense_numbers(value)?;
    Some((shape, nums.to_vec(), dens.to_vec()))
}

/// Walks `value`, found `depth` Lists deep, into `shape` (each level's
/// length, fixed by the first List met at that level) and `ints`.
fn grid_walk(value: &Value, depth: usize, shape: &mut Vec<usize>, ints: &mut Vec<i64>) -> bool {
    match &value.data {
        ValueData::Scalar(number) => {
            // Every number stands as deep as the first one did.
            if depth != shape.len() {
                return false;
            }
            match number.extract_i64_pair() {
                Some((n, 1)) if n.abs() <= HOST_SAFE_INTEGER => {
                    ints.push(n);
                    true
                }
                _ => false,
            }
        }
        ValueData::Vector(_) | ValueData::Tensor { .. } => {
            let length = value.len();
            if length == 0 {
                return false;
            }
            if depth == shape.len() {
                // A level not met before: only while no number has been, else
                // this List stands where a number stood.
                if !ints.is_empty() {
                    return false;
                }
                shape.push(length);
            } else if shape[depth] != length {
                return false;
            }
            (0..length).all(|index| {
                value
                    .child(index)
                    .is_some_and(|child| grid_walk(&child, depth + 1, shape, ints))
            })
        }
        _ => false,
    }
}

/// The lossless form of `value` (`own`).
pub fn own_of(value: &Value) -> String {
    crate::types::value_persist::encode_stack(std::iter::once(value))
}
