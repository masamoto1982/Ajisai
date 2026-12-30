//! Lists crossing Rikyu Builder's boundary as columns rather than as an
//! element each (`guest_value`): a List of numbers or Strings the Ajisai
//! adapter sends packed, read straight into a dense column, and a dense
//! Tensor of numbers answered as its shape and columns (A-3).

use num_bigint::BigInt;
use serde_json::Value as Json;
use std::str::FromStr;

use crate::types::fraction::Fraction;
use crate::types::{Value, ValueData};

/// A List sent packed: `{ t: 'list', nums, dens }`, each numerator over its
/// denominator as decimal text, or `{ t: 'list', strs }`, each String. Read
/// into a dense column when every number fits a machine word.
pub(super) fn packed_list(json: &Json) -> Result<Value, String> {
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
pub(super) fn small_number(json: &Json) -> Option<Fraction> {
    let part = |key: &str| json.get(key)?.as_str()?.parse::<i64>().ok();
    Some(Fraction::create_from_i128(
        i128::from(part("n")?),
        i128::from(part("d")?),
    ))
}

/// `items`, when each is a `num` that fits a machine word and none carries
/// Ajisai's own form, as the dense column a Vector of those numbers is:
/// written straight into its columns, with no `Value` built for a lane.
pub(super) fn number_column(items: &[Json]) -> Option<Value> {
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
