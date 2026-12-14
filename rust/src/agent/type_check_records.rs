//! The type rules of the Record Words in a typed body (LANG.CONTRACT.TYPES
//! over LANG.RECORDS.STRUCTURE). A Record type names its String keys in
//! order, so a rule needs the key written right there to know the field.

use super::{closing, data, join, show_token, Outcome, Ty};
use crate::types::Token;

/// The type rules of the Record Words (LANG.RECORDS.STRUCTURE), each over
/// a key written right there, so the field it names is known: `true` when
/// the Word was a Record Word on a Record, `false` to leave it to the
/// Vector rules.
pub(super) fn record_rule(w: &str, stack: &mut Vec<Ty>) -> Outcome<bool> {
    let key_of = |ty: &Ty| match ty {
        Ty::Str(Some(key)) => Ok(key.clone()),
        other => Err(format!(
            "{w} on a typed Record takes a key written right there as a String, not {}",
            other.show()
        )),
    };
    let field = |fields: &[(String, Ty)], key: &str| {
        fields
            .iter()
            .position(|(name, _)| name == key)
            .ok_or_else(|| format!("{w}: the Record has no field '{key}'"))
    };
    let depth = match w {
        "PUT" => 3,
        "ENTRIES" => 1,
        _ => 2,
    };
    let Some(base) = stack.len().checked_sub(depth) else {
        return Err(format!("{w} would find too few values on the stack"));
    };
    let target = data(&stack[base])?;
    let Ty::Rec(mut fields) = target else {
        return match w {
            "GET" | "PUT" => Ok(false),
            "RECORD" => build_record(stack).map(|()| true),
            _ => Err(format!("{w} takes a Record, not {}", target.show())),
        };
    };
    let operands: Vec<Ty> = stack.drain(base..).collect();
    let result = match w {
        "GET" => fields[field(&fields, &key_of(&operands[1])?)?].1.clone(),
        "PUT" => {
            let key = key_of(&operands[1])?;
            let value = data(&operands[2])?;
            let at = fields.iter().position(|(name, _)| *name == key);
            match (at, value) {
                // A Record holds no NIL: putting one removes the field.
                (Some(at), Ty::Empty) => {
                    fields.remove(at);
                }
                (None, Ty::Empty) => {}
                (Some(at), value) => fields[at].1 = value,
                (None, value) => fields.push((key, value)),
            }
            Ty::Rec(fields)
        }
        "ENTRIES" => {
            let mut element = Ty::Empty;
            for (name, ty) in &fields {
                element = join(&element, ty).ok_or_else(|| {
                    format!("ENTRIES of a Record whose field '{name}' does not join the others")
                })?;
            }
            Ty::Tuple(vec![
                Ty::Vec(Box::new(Ty::Str(None))),
                Ty::Vec(Box::new(element)),
            ])
        }
        "MERGE" => {
            let Ty::Rec(right) = data(&operands[1])? else {
                return Err("MERGE takes two Records".to_string());
            };
            for (key, ty) in right {
                match fields.iter().position(|(name, _)| *name == key) {
                    Some(at) => fields[at].1 = ty,
                    None => fields.push((key, ty)),
                }
            }
            Ty::Rec(fields)
        }
        _ => return Err(format!("{w} takes a Vector of keys, not a Record")),
    };
    stack.push(result);
    Ok(true)
}

/// `RECORD` over keys written right there as Strings: each field takes the
/// type of the value at its position.
fn build_record(stack: &mut Vec<Ty>) -> Outcome<()> {
    let values = stack.pop().ok_or("RECORD would find the stack empty")?;
    let keys = stack.pop().ok_or("RECORD would find the stack empty")?;
    let Ty::Block(keys) = keys else {
        return Err("RECORD in a typed Word takes its keys written right there".to_string());
    };
    let names: Vec<String> = keys
        .iter()
        .map(|token| match token {
            Token::String(name) => Ok(name.to_string()),
            other => Err(format!(
                "RECORD's keys in a typed Word are Strings, not `{}`",
                show_token(other)
            )),
        })
        .collect::<Outcome<_>>()?;
    let types: Vec<Ty> = match &values {
        Ty::Block(tokens) => items(tokens)?,
        Ty::Tuple(types) => types.clone(),
        other => match data(other)? {
            Ty::Vec(element) => vec![*element; names.len()],
            other => {
                return Err(format!(
                    "RECORD takes a Vector of values, not {}",
                    other.show()
                ))
            }
        },
    };
    if types.len() != names.len() {
        return Err(format!(
            "RECORD is given {} keys and {} values",
            names.len(),
            types.len()
        ));
    }
    for (at, name) in names.iter().enumerate() {
        if names[..at].contains(name) {
            return Err(format!("RECORD is given the key '{name}' twice"));
        }
    }
    stack.push(Ty::Rec(names.into_iter().zip(types).collect()));
    Ok(())
}

/// The type of each item of a bracketed literal, one by one.
fn items(tokens: &[Token]) -> Outcome<Vec<Ty>> {
    let mut types = Vec::new();
    let mut at = 0;
    while at < tokens.len() {
        let end = match tokens[at] {
            Token::VectorStart => closing(tokens, at)?,
            _ => at,
        };
        let Ty::Vec(element) = data(&Ty::Block(tokens[at..=end].into()))? else {
            unreachable!("data answers a Vector for a block");
        };
        types.push(*element);
        at = end + 1;
    }
    Ok(types)
}

/// Two field lists with the same names, in any order, combined field by
/// field in the order of `f`; `None` when the names differ or a field does
/// not combine. A Record type is a set of keys, as a Record pairs with
/// another key by key (LANG.COLLECTIONS.LIFT).
pub(super) fn zip_fields(
    f: &[(String, Ty)],
    g: &[(String, Ty)],
    combine: impl Fn(&Ty, &Ty) -> Option<Ty>,
) -> Option<Vec<(String, Ty)>> {
    if f.len() != g.len() {
        return None;
    }
    f.iter()
        .map(|(name, x)| {
            let (_, y) = g.iter().find(|(other, _)| other == name)?;
            combine(x, y).map(|t| (name.clone(), t))
        })
        .collect()
}

/// `{`, a key or `}` on the abstract stack, as the builder runs
/// (`interpreter::builder`): a List keeps each position's type as `COLLECT`'s
/// does, a Record each key's.
pub(super) fn build(
    name: &str,
    builders: &mut Vec<(usize, Vec<(String, usize)>)>,
    stack: &mut Vec<Ty>,
) -> Outcome<()> {
    match name {
        "{" => builders.push((stack.len(), Vec::new())),
        "}" => {
            let (base, keys) = builders.pop().ok_or("an unopened `}`")?;
            if stack.len() < base {
                return Err("the code inside `{ }` takes values from before it".into());
            }
            let items = stack
                .drain(base..)
                .map(|t| data(&t))
                .collect::<Outcome<Vec<_>>>()?;
            if keys.is_empty() {
                stack.push(Ty::Tuple(items));
                return Ok(());
            }
            let fits_one = keys.first().is_some_and(|(_, at)| *at == base)
                && keys.len() == items.len()
                && keys.windows(2).all(|pair| pair[1].1 == pair[0].1 + 1);
            if !fits_one {
                return Err("in `{ }` each key takes one value".into());
            }
            stack.push(Ty::Rec(
                keys.into_iter().map(|(key, _)| key).zip(items).collect(),
            ));
        }
        key => {
            let (_, keys) = builders.last_mut().ok_or("a key outside `{ }`")?;
            keys.push((key.trim_end_matches(':').to_string(), stack.len()));
        }
    }
    Ok(())
}
