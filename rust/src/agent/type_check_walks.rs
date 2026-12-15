//! The type rules of the higher-order Words in a typed body
//! (LANG.CONTRACT.TYPES): `MAP`, `FILTER`, `FOLD` and `SCAN` over a Vector,
//! and over a Record as the Vector of its values, and `IF` through both of
//! its branches.

use super::{data, fits, join, widen, Outcome, Ty, Walk};
use crate::types::Token;

impl Walk<'_> {
    pub(super) fn walk_rule(&mut self, w: &str, stack: &mut Vec<Ty>) -> Outcome<()> {
        match w {
            "MAP" | "FILTER" => {
                let block = Self::pop_block(stack, w)?;
                let vector = Self::pop_data(stack, w)?;
                if let (Ty::Rec(_), "FILTER") = (&vector, w) {
                    return Err("FILTER of a typed Record keeps keys the data decides, \
                            and a Record type names its keys"
                        .into());
                }
                if let (Ty::Rec(fields), "MAP") = (&vector, w) {
                    let mut mapped = Vec::with_capacity(fields.len());
                    for (name, ty) in fields {
                        mapped.push((name.clone(), self.block(&block, vec![ty.clone()], w)?));
                    }
                    stack.push(Ty::Rec(mapped));
                    return Ok(());
                }
                let element = Self::element_of(&vector, w)?;
                let result = self.block(&block, vec![element], w)?;
                if w == "MAP" {
                    stack.push(Ty::Vec(Box::new(result)));
                } else if matches!(result, Ty::Bool | Ty::Empty) {
                    stack.push(vector);
                } else {
                    return Err(format!(
                        "FILTER's block answers {}, not bool",
                        result.show()
                    ));
                }
            }
            "FOLD" | "SCAN" => {
                let block = Self::pop_block(stack, w)?;
                let mut acc = Self::pop_data(stack, w)?;
                let vector = Self::pop_data(stack, w)?;
                let element = match &vector {
                    // A Record walks its values in key order.
                    Ty::Rec(fields) => fields
                        .iter()
                        .try_fold(Ty::Empty, |all, (_, ty)| join(&all, ty))
                        .ok_or_else(|| format!("{w} of a Record whose values do not join"))?,
                    _ => Self::element_of(&vector, w)?,
                };
                // A scale that keeps growing (a product of decimals) settles
                // on `rat` the third time round.
                for round in 0..3 {
                    let next = self.block(&block, vec![acc.clone(), element.clone()], w)?;
                    if fits(&next, &acc) {
                        break;
                    }
                    acc = join(&acc, &next).ok_or_else(|| {
                        format!("{w}'s block turns {} into {}", acc.show(), next.show())
                    })?;
                    if round == 1 {
                        acc = widen(&acc);
                    }
                }
                let settled = self.block(&block, vec![acc.clone(), element], w)?;
                if !fits(&settled, &acc) {
                    return Err(format!("{w}'s accumulator does not settle on one type"));
                }
                stack.push(if let (Ty::Rec(fields), "SCAN") = (&vector, w) {
                    Ty::Rec(
                        fields
                            .iter()
                            .map(|(k, _)| (k.clone(), acc.clone()))
                            .collect(),
                    )
                } else if w == "SCAN" {
                    Ty::Vec(Box::new(acc))
                } else {
                    acc
                });
            }
            "IF" => {
                let otherwise = Self::pop_block(stack, w)?;
                let then = Self::pop_block(stack, w)?;
                let truth = Self::pop_data(stack, w)?;
                if !matches!(truth, Ty::Bool | Ty::Empty) {
                    return Err(format!("IF's truth is {}, not bool", truth.show()));
                }
                // Both branches run from the same stack and must leave it
                // the same depth, each position the type both fit.
                let mut branch = |tokens: &[Token]| {
                    let saved = self.locals.clone();
                    let left = self.run(tokens, stack.clone());
                    self.locals = saved;
                    left
                };
                let a = branch(&then)?;
                let b = branch(&otherwise)?;
                if a.len() != b.len() {
                    return Err(format!(
                        "IF's branches leave {} and {} value(s); a typed body's branches leave the same",
                        a.len(),
                        b.len()
                    ));
                }
                let mut joined = Vec::with_capacity(a.len());
                for (x, y) in a.iter().zip(&b) {
                    if x == y {
                        joined.push(x.clone());
                        continue;
                    }
                    let (x, y) = (data(x)?, data(y)?);
                    joined.push(join(&x, &y).ok_or_else(|| {
                        format!(
                            "IF's branches leave {} and {}, which do not join",
                            x.show(),
                            y.show()
                        )
                    })?);
                }
                *stack = joined;
            }
            _ => unreachable!("walk_rule is called for the four walking Words and IF"),
        }
        Ok(())
    }
}
