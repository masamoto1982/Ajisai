//! The walk on rationals past a machine word (`FusedBlock::wide_walk`), for
//! a block of `ADD` `SUB` `MUL` `DIV` alone.

use crate::interpreter::fused_block::{Charges, FusedBlock, FusedWalk, Op, Plain, Src};
use crate::interpreter::runtime_limits::{
    binary_numeric_work, fraction_result_bits, fraction_work_bits,
};
use crate::interpreter::Interpreter;
use crate::types::fraction::Fraction;
use crate::types::{Value, ValueData};

impl FusedBlock {
    /// The walk on rationals of any width, for a block made only of
    /// `ADD` `SUB` `MUL` `DIV`, names and number literals: the column tier
    /// stops where a lane leaves a machine word, and an exact sum, product or
    /// compound of many terms leaves one quickly (`1 X DIV 0 [ ADD ] FOLD`,
    /// `[ 'E' BIND 'X' BIND X 1.005 MUL ] FOLD`). Each Word is charged as the
    /// dispatch charges it on two scalars — `binary_numeric_work` of the
    /// operands' widths, then the size ceiling on the result — so this
    /// answers what the ordinary walk answers, or `None` with nothing touched.
    pub(super) fn wide_walk(
        &self,
        interp: &Interpreter,
        walk: FusedWalk,
        target: &Value,
        seed: Option<&Plain>,
    ) -> Option<(Value, Charges)> {
        if walk == FusedWalk::Filter || self.instrs.iter().any(|i| !matches!(i.op, Op::Arith(_))) {
            return None;
        }
        let num = |p: &Plain| match p {
            Plain::Num(f) => Some(f.clone()),
            Plain::Bool(_) => None,
        };
        let consts: Vec<Fraction> = self.consts.iter().map(num).collect::<Option<_>>()?;
        let n = target.len();
        let steps = self.steps_within_ceiling(interp, n as u64)?;
        let budget = interp
            .runtime_limits
            .max_numeric_work
            .checked_sub(interp.numeric_work_used)?;
        let mut acc = match seed {
            Some(seed) => Some(num(seed)?),
            None => None,
        };
        let (mut work, mut answers) = (0u64, Vec::new());
        let mut regs: Vec<Fraction> = Vec::with_capacity(self.inputs + self.instrs.len());
        for i in 0..n {
            let ValueData::Scalar(x) = target.child(i)?.data else {
                return None;
            };
            regs.clear();
            regs.extend(acc.take());
            regs.push(x);
            for ins in &self.instrs {
                let Op::Arith(schema) = ins.op else {
                    return None;
                };
                let read = |s: Src| match s {
                    Src::Reg(r) => &regs[r],
                    Src::Const(k) => &consts[k],
                };
                let (a, b) = (read(ins.a), read(ins.b));
                work = work.saturating_add(binary_numeric_work(
                    fraction_work_bits(a),
                    fraction_work_bits(b),
                ));
                if work > budget {
                    return None;
                }
                let r = schema.fraction(a, b);
                interp
                    .runtime_limits
                    .check_algebraic_size(0, fraction_result_bits(&r))
                    .ok()?;
                regs.push(r);
            }
            let out = match self.out {
                Src::Reg(r) => regs.swap_remove(r),
                Src::Const(k) => consts[k].clone(),
            };
            match walk {
                FusedWalk::Map => answers.push(Value::from_fraction(out)),
                FusedWalk::Scan => {
                    answers.push(Value::from_fraction(out.clone()));
                    acc = Some(out);
                }
                _ => acc = Some(out),
            }
        }
        let value = match walk {
            FusedWalk::Map => Value::from_vector_promoted(answers),
            FusedWalk::Scan => Value::from_vector(answers),
            _ => Value::from_fraction(acc?),
        };
        Some((value, Charges { steps, work }))
    }
}
