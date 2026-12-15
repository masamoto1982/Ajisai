//! The type rules of the order, text and absence Words in a typed body
//! (LANG.CONTRACT.TYPES): each one the Word's own domain read at the level of
//! types, lifted over Vectors where the Word itself lifts.

use super::{data, join, zip_fields, Outcome, Ty, Walk};
use crate::interpreter::word_types::{fits_dec, MAX_SCALE};
use crate::types::Token;

fn str_like(t: &Ty) -> bool {
    matches!(t, Ty::Str(_) | Ty::Empty)
}

fn scalar_like(t: &Ty) -> bool {
    numeric(t) || str_like(t) || matches!(t, Ty::Bool)
}

fn pop(stack: &mut Vec<Ty>, word: &str) -> Outcome<Ty> {
    data(
        &stack
            .pop()
            .ok_or_else(|| format!("{word} would find the stack empty"))?,
    )
}

/// The stack words move types as they move values (LANG.STACK.CONSUMPTION):
/// `3 DUP` of an `int` leaves two `int`, `SWAP` exchanges two types. `true`
/// when `w` is one of them and its rule was applied.
pub(super) fn stack_rule(w: &str, stack: &mut Vec<Ty>) -> Outcome<bool> {
    let takes = match w {
        "DUP" | "DROP" => 1,
        "SWAP" | "OVER" => 2,
        "ROT" => 3,
        _ => return Ok(false),
    };
    let base = stack
        .len()
        .checked_sub(takes)
        .ok_or_else(|| format!("{w} would find too few values on the stack"))?;
    let top: Vec<Ty> = stack.split_off(base);
    let order: &[usize] = match w {
        "DUP" => &[0, 0],
        "DROP" => &[],
        "SWAP" => &[1, 0],
        "OVER" => &[0, 1, 0],
        _ => &[1, 2, 0],
    };
    stack.extend(order.iter().map(|&i| top[i].clone()));
    Ok(true)
}

/// A Core Word of fixed arity given an `any` operand: nothing is known
/// of what it leaves but how many, so it takes its operands and leaves
/// that many `any`.
pub(super) fn reads_any(w: &str, stack: &mut Vec<Ty>) -> bool {
    use crate::kernel::generated::{generated_word, Arity};
    let Some((Arity::Fixed(takes), Arity::Fixed(leaves))) =
        generated_word(w).map(|word| (word.stack_inputs, word.stack_outputs))
    else {
        return false;
    };
    let takes = usize::from(takes);
    if stack.len() < takes || !stack[stack.len() - takes..].contains(&Ty::Any) {
        return false;
    }
    stack.truncate(stack.len() - takes);
    stack.extend(std::iter::repeat_n(Ty::Any, usize::from(leaves)));
    true
}

/// A Core Word with no rule of its own whose answer the data decides
/// (`FILL`, `RESHAPE`, `TALLY`, `GROUP`, `JSON-DECODE`, `CONTRACT`), or that
/// answers nothing (`PRINT`, `FAIL`, `DEF`, `DEL`): it takes its operands and
/// leaves that many `any`. `false` for a Word of variable arity (`EXEC`,
/// `COLLECT`), whose effect on the stack the data decides.
pub(super) fn fixed_arity_rule(w: &str, stack: &mut Vec<Ty>) -> Outcome<bool> {
    use crate::kernel::generated::{generated_word, Arity};
    let Some(word) = generated_word(w) else {
        return Ok(false);
    };
    let (Arity::Fixed(takes), Arity::Fixed(leaves)) = (word.stack_inputs, word.stack_outputs)
    else {
        return Err(format!(
            "{w} leaves as many values as its data decides, so a typed body cannot write it"
        ));
    };
    let base = stack
        .len()
        .checked_sub(usize::from(takes))
        .ok_or_else(|| format!("{w} would find too few values on the stack"))?;
    stack.truncate(base);
    stack.extend(std::iter::repeat_n(Ty::Any, usize::from(leaves)));
    Ok(true)
}

/// `true` when `w` is one of these Words and its rule was applied.
pub(super) fn word_rule(w: &str, stack: &mut Vec<Ty>) -> Outcome<bool> {
    let text = || Ty::Str(None);
    let result = match w {
        "UPPER" | "LOWER" | "TRIM" => {
            let a = pop(stack, w)?;
            lift1(&a, w, |x| str_like(x).then(text))?
        }
        "STR" => {
            let a = pop(stack, w)?;
            lift1(&a, w, |x| scalar_like(x).then(text))?
        }
        "CHARS" => {
            let a = pop(stack, w)?;
            lift1(&a, w, |x| str_like(x).then(|| Ty::Vec(Box::new(text()))))?
        }
        "FORMAT" => {
            let digits = pop(stack, w)?;
            if !matches!(digits, Ty::Int) {
                return Err(format!(
                    "FORMAT takes an int count of digits, not {}",
                    digits.show()
                ));
            }
            let a = pop(stack, w)?;
            lift1(&a, w, |x| numeric(x).then(text))?
        }
        "SEARCH" | "TOKENIZE" => {
            let b = pop(stack, w)?;
            let a = pop(stack, w)?;
            let answer = if w == "SEARCH" {
                Ty::Int
            } else {
                Ty::Vec(Box::new(text()))
            };
            lift2(&a, &b, w, |x, y| {
                (str_like(x) && str_like(y)).then(|| answer.clone())
            })?
        }
        "REPLACE" => {
            let by = pop(stack, w)?;
            let what = pop(stack, w)?;
            let a = pop(stack, w)?;
            if !(str_like(&by) && str_like(&what)) {
                return Err("REPLACE takes two str to replace one by the other".to_string());
            }
            lift1(&a, w, |x| str_like(x).then(text))?
        }
        "JOIN" => match pop(stack, w)? {
            Ty::Vec(element) if str_like(&element) => text(),
            other => return Err(format!("JOIN takes [str], not {}", other.show())),
        },
        "ORDER" => match pop(stack, w)? {
            Ty::Vec(_) => Ty::Vec(Box::new(Ty::Int)),
            other => return Err(format!("ORDER takes a Vector, not {}", other.show())),
        },
        "FLATTEN" => match pop(stack, w)? {
            vector @ Ty::Vec(_) => Ty::Vec(Box::new(vector.split().0.clone())),
            other => return Err(format!("FLATTEN takes a Vector, not {}", other.show())),
        },
        "GET" => {
            let index = pop(stack, w)?;
            let many = matches!(&index, Ty::Vec(i) if numeric(i) || **i == Ty::Bool);
            if !(matches!(index, Ty::Int) || many) {
                return Err(format!("GET takes an int position, not {}", index.show()));
            }
            match pop(stack, w)? {
                Ty::Vec(element) if !many => *element,
                vector @ Ty::Vec(_) => vector,
                other => return Err(format!("GET takes a Vector, not {}", other.show())),
            }
        }
        "SLICE" => {
            let bounds = pop(stack, w)?;
            if !matches!(&bounds, Ty::Vec(b) if matches!(**b, Ty::Int | Ty::Empty)) {
                return Err(format!("SLICE takes [int] bounds, not {}", bounds.show()));
            }
            match pop(stack, w)? {
                vector @ Ty::Vec(_) => vector,
                other => return Err(format!("SLICE takes a Vector, not {}", other.show())),
            }
        }
        "DEPTH" => {
            pop(stack, w)?;
            Ty::Int
        }
        "NIL?" => {
            pop(stack, w)?;
            Ty::Bool
        }
        "GCD" => {
            let b = pop(stack, w)?;
            let a = pop(stack, w)?;
            let int = |t: &Ty| matches!(t, Ty::Int | Ty::Empty);
            lift2(&a, &b, w, |x, y| (int(x) && int(y)).then_some(Ty::Int))?
        }
        "POW" => {
            // An int exponent keeps the result rational; any other may make
            // it irrational, which no declared type but `any` holds.
            let b = pop(stack, w)?;
            let a = pop(stack, w)?;
            lift2(&a, &b, w, |x, y| {
                (numeric(x) && numeric(y)).then(|| {
                    if matches!(y, Ty::Int | Ty::Empty) {
                        Ty::Rat
                    } else {
                        Ty::Any
                    }
                })
            })?
        }
        "SQRT" => {
            let a = pop(stack, w)?;
            lift1(&a, w, |x| numeric(x).then_some(Ty::Any))?
        }
        "RATIO" => {
            let a = pop(stack, w)?;
            lift1(&a, w, |x| numeric(x).then(|| Ty::Vec(Box::new(Ty::Int))))?
        }
        "NUM" => {
            let a = pop(stack, w)?;
            lift1(&a, w, |x| str_like(x).then_some(Ty::Rat))?
        }
        "BSEARCH" => {
            let key = pop(stack, w)?;
            match pop(stack, w)? {
                Ty::Vec(_) if matches!(key, Ty::Vec(_)) => Ty::Vec(Box::new(Ty::Int)),
                Ty::Vec(_) => Ty::Int,
                other => return Err(format!("BSEARCH takes a Vector, not {}", other.show())),
            }
        }
        "ZIP" => match pop(stack, w)? {
            rows @ Ty::Vec(_) if matches!(&rows, Ty::Vec(row) if matches!(**row, Ty::Vec(_))) => {
                rows
            }
            other => {
                return Err(format!(
                    "ZIP takes a Vector of Vectors, not {}",
                    other.show()
                ))
            }
        },
        "SHAPE" => match pop(stack, w)? {
            Ty::Rec(fields) => Ty::Rec(
                fields
                    .into_iter()
                    .map(|(k, _)| (k, Ty::Vec(Box::new(Ty::Int))))
                    .collect(),
            ),
            _ => Ty::Vec(Box::new(Ty::Int)),
        },
        "JSON-ENCODE" | "DIGEST" | "NIL-REASON" => {
            pop(stack, w)?;
            text()
        }
        "ABSENT" => {
            if !str_like(&pop(stack, w)?) {
                return Err("ABSENT takes a str reason".into());
            }
            Ty::Empty
        }
        "RECONCILE" => {
            let b = pop(stack, w)?;
            let a = pop(stack, w)?;
            join(&a, &b).unwrap_or(Ty::Any)
        }
        _ => return Ok(false),
    };
    stack.push(result);
    Ok(true)
}

/// An element-wise Word over operands of any depth (LANG.COLLECTIONS.LIFT):
/// a Record lifts first, field by field, then a Vector element by element,
/// so the deeper operand decides the result's shape.
pub(super) fn lift2(
    a: &Ty,
    b: &Ty,
    word: &str,
    scalar: impl Fn(&Ty, &Ty) -> Option<Ty>,
) -> Outcome<Ty> {
    lifted2(a, b, &scalar)
        .ok_or_else(|| format!("{word} has no rule for {} and {}", a.show(), b.show()))
}

fn lifted2(a: &Ty, b: &Ty, scalar: &dyn Fn(&Ty, &Ty) -> Option<Ty>) -> Option<Ty> {
    let each = |fields: &[(String, Ty)], f: &dyn Fn(&Ty) -> Option<Ty>| {
        fields
            .iter()
            .map(|(name, ty)| f(ty).map(|t| (name.clone(), t)))
            .collect::<Option<Vec<_>>>()
            .map(Ty::Rec)
    };
    match (a, b) {
        (Ty::Rec(f), Ty::Rec(g)) => zip_fields(f, g, |x, y| lifted2(x, y, scalar)).map(Ty::Rec),
        (Ty::Rec(f), other) => each(f, &|x| lifted2(x, other, scalar)),
        (other, Ty::Rec(g)) => each(g, &|y| lifted2(other, y, scalar)),
        (Ty::Vec(x), Ty::Vec(y)) => lifted2(x, y, scalar).map(|t| Ty::Vec(Box::new(t))),
        (Ty::Vec(x), other) => lifted2(x, other, scalar).map(|t| Ty::Vec(Box::new(t))),
        (other, Ty::Vec(y)) => lifted2(other, y, scalar).map(|t| Ty::Vec(Box::new(t))),
        _ => scalar(a, b),
    }
}

pub(super) fn lift1(a: &Ty, word: &str, scalar: impl Fn(&Ty) -> Option<Ty>) -> Outcome<Ty> {
    lift2(a, &Ty::Empty, word, |x, _| scalar(x))
        .map_err(|_| format!("{word} has no rule for {}", a.show()))
}

pub(super) fn numeric(t: &Ty) -> bool {
    matches!(t, Ty::Int | Ty::Dec(_) | Ty::Rat | Ty::Empty)
}

pub(super) fn arith(a: &Ty, b: &Ty) -> Option<Ty> {
    (numeric(a) && numeric(b)).then(|| join(a, b).unwrap_or(Ty::Rat))
}

/// MUL's number type: scales add, so dec2 times dec2 is dec4.
pub(super) fn product(a: &Ty, b: &Ty) -> Option<Ty> {
    match (scale(a), scale(b)) {
        (Some(s), Some(t)) => Some(decimal(s.saturating_add(t))),
        _ => arith(a, b),
    }
}

/// A number written right before `GET`, on a Vector whose positions keep
/// their own types.
pub(super) fn gets(body: &[Token], at: usize, stack: &[Ty]) -> bool {
    matches!(body.get(at + 1), Some(Token::Symbol(name))
        if crate::word_name::canonical_word_name(name.as_str()) == "GET")
        && matches!(stack.last(), Some(Ty::Tuple(_)))
}

/// The type at the position `literal` names in a gathered Vector.
pub(super) fn position_of(literal: &crate::types::NumberLiteral, top: Option<Ty>) -> Outcome<Ty> {
    let Some(Ty::Tuple(mut items)) = top else {
        unreachable!("`gets` saw a gathered Vector on top")
    };
    literal
        .value()
        .and_then(|f| f.extract_i64_pair())
        .filter(|&(_, d)| d == 1)
        .and_then(|(n, _)| usize::try_from(n).ok())
        .filter(|&n| n < items.len())
        .map(|n| items.swap_remove(n))
        .ok_or_else(|| "GET of a gathered Vector takes a position it holds".to_string())
}

pub(super) fn closing(tokens: &[Token], open: usize) -> Outcome<usize> {
    let mut depth = 0usize;
    for (index, token) in tokens.iter().enumerate().skip(open) {
        match token {
            Token::VectorStart => depth += 1,
            Token::VectorEnd => {
                depth -= 1;
                if depth == 0 {
                    return Ok(index);
                }
            }
            _ => {}
        }
    }
    Err("an unclosed `[`".to_string())
}

pub(super) fn show_token(token: &Token) -> String {
    match token {
        Token::Number(literal) => literal.lexeme().to_string(),
        Token::String(text) => format!("'{text}'"),
        Token::Symbol(name) => name.as_str().to_string(),
        Token::VectorStart => "[".into(),
        Token::VectorEnd => "]".into(),
        Token::Value(_) => "a value".into(),
    }
}

impl Walk<'_> {
    /// An untyped User Word called from a typed body, walked with the types
    /// it is given in a frame of its own. The dictionary is acyclic
    /// (LANG.DICTIONARY.ACYCLIC), so the walk ends.
    pub(super) fn untyped_call(&mut self, w: &str, stack: &mut Vec<Ty>) -> Outcome<()> {
        let Some(body) = (self.bodies)(w) else {
            return Err(format!(
                "{w} has no type rule yet; call it from an untyped Word instead"
            ));
        };
        let saved = std::mem::take(&mut self.locals);
        let left = self.run(&body, std::mem::take(stack));
        self.locals = saved;
        *stack = left.map_err(|why| format!("{w}, walked with the types it is given: {why}"))?;
        Ok(())
    }
}

/// The digits after the point a number type promises, or `None` for `rat`.
pub(super) fn scale(t: &Ty) -> Option<u8> {
    match t {
        Ty::Int => Some(0),
        Ty::Dec(scale) => Some(*scale),
        _ => None,
    }
}

/// The number type of `scale` digits after the point.
pub(super) fn decimal(scale: u8) -> Ty {
    match scale {
        0 => Ty::Int,
        s if s <= MAX_SCALE => Ty::Dec(s),
        _ => Ty::Rat,
    }
}

/// A number written in the body: the fewest digits after the point that
/// hold it exactly, or `rat`.
pub(super) fn number(literal: &crate::types::NumberLiteral) -> Ty {
    let pair = literal.value().and_then(|f| f.extract_i64_pair());
    (0..=MAX_SCALE)
        .find(|&s| fits_dec(pair, s))
        .map_or(Ty::Rat, decimal)
}

/// A `decS` widened to `rat`, through Vectors and Records: where an
/// accumulator's scale keeps growing, as a product of decimals does.
pub(super) fn widen(t: &Ty) -> Ty {
    match t {
        Ty::Dec(_) => Ty::Rat,
        Ty::Vec(element) => Ty::Vec(Box::new(widen(element))),
        Ty::Rec(fields) => Ty::Rec(fields.iter().map(|(n, t)| (n.clone(), widen(t))).collect()),
        other => other.clone(),
    }
}
