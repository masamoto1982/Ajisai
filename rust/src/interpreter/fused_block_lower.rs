//! Lowering a block's compiled code (`engine`) to the register form of a
//! column walk (`fused_block`), User Word calls inlined.

use std::collections::HashMap;

use crate::interpreter::arithmetic::ExactArithmeticSchema;
use crate::interpreter::engine::{Code, Op as CodeOp};
use crate::interpreter::fused_block::{one_lane_of, Branch, Compare, Instr, Op, Plain, Src};
use crate::interpreter::interpreter_core::MAX_CALL_DEPTH;
use crate::interpreter::Interpreter;
use crate::kernel::generated::WordId;
use crate::types::fraction::Fraction;
use crate::types::Value;

/// The instruction a Core Word compiles to, when it has one.
pub(crate) fn word_op(id: WordId) -> Option<Op> {
    Some(match id {
        WordId::Add => Op::Arith(ExactArithmeticSchema::Add),
        WordId::Sub => Op::Arith(ExactArithmeticSchema::Sub),
        WordId::Mul => Op::Arith(ExactArithmeticSchema::Mul),
        WordId::Div => Op::Arith(ExactArithmeticSchema::Div),
        WordId::Lt => Op::Compare(Compare::Lt),
        WordId::Gt => Op::Compare(Compare::Gt),
        WordId::Eq => Op::Compare(Compare::Eq),
        WordId::Min => Op::Extremum { max: false },
        WordId::Max => Op::Extremum { max: true },
        WordId::Floor => Op::Floor,
        WordId::Round => Op::Round,
        WordId::Not => Op::Not,
        WordId::And => Op::And,
        WordId::Select => Op::Select,
        WordId::Pow => Op::Pow,
        WordId::Gcd => Op::Gcd,
        _ => return None,
    })
}

fn is_shuffle(id: WordId) -> bool {
    matches!(
        id,
        WordId::Dup | WordId::Drop | WordId::Swap | WordId::Over | WordId::Rot
    )
}

/// `DUP` `DROP` `SWAP` `OVER` `ROT` on the register stack, or `None`, having
/// moved nothing, for any other Word or too few registers (the ordinary
/// walk's to refuse).
fn shuffle(stack: &mut Vec<Src>, id: WordId) -> Option<()> {
    let n = stack.len();
    match id {
        WordId::Dup => stack.push(*stack.last()?),
        WordId::Drop => {
            stack.pop()?;
        }
        WordId::Swap if n >= 2 => stack.swap(n - 2, n - 1),
        WordId::Over if n >= 2 => stack.push(stack[n - 2]),
        WordId::Rot if n >= 3 => stack[n - 3..].rotate_left(1),
        _ => return None,
    }
    Some(())
}

/// The one name a `BIND` of `value` would make, when it makes exactly one
/// name it may make.
fn bindable_name(interp: &Interpreter, value: &Value) -> Option<String> {
    let names = crate::interpreter::bindings::binding_names(value).ok()?;
    let [name] = names.as_slice() else {
        return None;
    };
    interp.check_bindable_name(name).ok()?;
    Some(name.to_uppercase())
}

/// Lowering a block's code to register form, User Word calls inlined.
///
/// A User Word called from the block is lowered in place, in a frame of its
/// own, and the call costs the one step the engine charges for it. A Word
/// body is a barrier frame: it reads only the names it binds itself, so a
/// name it did not bind is the ordinary walk's to report, and the call depth
/// is bounded exactly as `call_user_word` bounds it.
pub(crate) struct Lowering<'a> {
    interp: &'a Interpreter,
    pub(crate) stack: Vec<Src>,
    pub(crate) instrs: Vec<Instr>,
    pub(crate) consts: Vec<Plain>,
    pub(crate) lane_consts: Vec<bool>,
    inputs: usize,
    pub(crate) words: u64,
    pub(crate) reads_outer: bool,
    pub(crate) branches: Vec<Branch>,
    pub(crate) guards: Vec<Option<(usize, bool)>>,
    /// The branch being lowered, if any: an `IF` inside one declines.
    in_branch: Option<(usize, bool)>,
}

impl Lowering<'_> {
    fn constant(&mut self, value: Plain, lane: bool) {
        self.consts.push(value);
        self.lane_consts.push(lane);
        self.stack.push(Src::Const(self.consts.len() - 1));
    }

    fn emit(&mut self, op: Op) -> Option<()> {
        if op.arity() > 3 {
            return None;
        }
        let at = self.stack.len().checked_sub(op.arity())?;
        let mut operands = [Src::Const(0); 3];
        operands[..op.arity()].copy_from_slice(&self.stack[at..]);
        self.stack.truncate(at);
        // SELECT is written `mask whenTrue whenFalse SELECT`; its
        // instruction holds the candidates first and the mask last.
        let [a, b, c] = if matches!(op, Op::Select) {
            [operands[1], operands[2], operands[0]]
        } else {
            operands
        };
        let out = self.instr(op, a, b, c);
        self.stack.push(out);
        Some(())
    }

    /// Append one instruction, belonging to the branch being lowered, and
    /// answer its register.
    fn instr(&mut self, op: Op, a: Src, b: Src, c: Src) -> Src {
        self.instrs.push(Instr { op, a, b, c });
        self.guards.push(self.in_branch);
        Src::Reg(self.inputs + self.instrs.len() - 1)
    }

    /// `truth [ then ] [ else ] IF`, the truth on top of the stack: both
    /// branches lowered on the values below it, in frames of their own as
    /// `IF` runs them, and a `SELECT` on the truth wherever they leave
    /// different values. Each branch's steps are kept apart (`Branch`), so a
    /// run is charged what the branch it took charges. A branch that leaves a
    /// different number of values, or an `IF` inside a branch, declines.
    fn branch(
        &mut self,
        blocks: [&Value; 2],
        frame: &HashMap<String, Src>,
        sees_outer: bool,
        call_depth: usize,
    ) -> Option<()> {
        if self.in_branch.is_some() || call_depth + 1 > MAX_CALL_DEPTH {
            return None;
        }
        let truth = self.stack.pop()?;
        // The `IF` itself.
        self.words += 1;
        let index = self.branches.len();
        let below = self.stack.clone();
        let words = self.words;
        let mut steps = [0u64; 2];
        let mut ends: [Vec<Src>; 2] = Default::default();
        for (side, block) in blocks.into_iter().enumerate() {
            let elements = block.as_vector_view()?;
            let tokens =
                crate::interpreter::value_as_code::value_elements_to_tokens(&elements).ok()?;
            let code = crate::interpreter::engine::compile(&tokens, self.interp);
            self.stack = below.clone();
            self.in_branch = Some((index, side == 0));
            let lowered = self.line(&code.ops, &mut frame.clone(), sees_outer, call_depth + 1);
            self.in_branch = None;
            lowered?;
            steps[side] = self.words - words;
            self.words = words;
            ends[side] = std::mem::take(&mut self.stack);
        }
        if ends[0].len() != ends[1].len() {
            return None;
        }
        self.branches.push(Branch { truth, steps });
        let mut chose = false;
        for (&then, &otherwise) in ends[0].iter().zip(&ends[1]) {
            let kept = if then == otherwise {
                then
            } else {
                chose = true;
                self.instr(Op::Select, then, otherwise, truth)
            };
            self.stack.push(kept);
        }
        // `IF` asks for a truth whichever branch it takes: when no value
        // differs, a `NOT` asks for it in the walk (`FusedBlock::types`).
        if !chose {
            self.instr(Op::Not, truth, Src::Const(0), Src::Const(0));
        }
        Some(())
    }

    fn line(
        &mut self,
        source: &[CodeOp],
        frame: &mut HashMap<String, Src>,
        sees_outer: bool,
        call_depth: usize,
    ) -> Option<()> {
        // A chain in a block is its ops as written, read on into what
        // follows it (`DIV` then `FLOOR`).
        if source.iter().any(|op| matches!(op, CodeOp::Chain(_))) {
            let written: Vec<CodeOp> = source
                .iter()
                .flat_map(|op| match op {
                    CodeOp::Chain(chain) => chain.ops.clone(),
                    op => vec![op.clone()],
                })
                .collect();
            return self.line(&written, frame, sees_outer, call_depth);
        }
        let mut i = 0;
        while i < source.len() {
            let next_is = |id: WordId| matches!(source.get(i + 1), Some(CodeOp::Word(w) | CodeOp::Scalar(_, w)) if w.id == id);
            match &source[i] {
                CodeOp::Push(value) => match Plain::of(value) {
                    Some(plain) => self.constant(plain, false),
                    None if next_is(WordId::Bind) => {
                        let name = bindable_name(self.interp, value)?;
                        frame.insert(name, self.stack.pop()?);
                        self.words += 1;
                        i += 1;
                    }
                    None => return None,
                },
                CodeOp::Bracket { value, .. } if matches!(source.get(i + 2), Some(CodeOp::Word(w)) if w.id == WordId::If) =>
                {
                    let Some(CodeOp::Bracket {
                        value: otherwise, ..
                    }) = source.get(i + 1)
                    else {
                        return None;
                    };
                    self.branch([value, otherwise], frame, sees_outer, call_depth)?;
                    i += 2;
                }
                CodeOp::Bracket { value, .. } if next_is(WordId::Length) => {
                    if !value.is_vector() {
                        return None;
                    }
                    self.constant(Plain::Num(Fraction::from(value.len() as i64)), false);
                    self.words += 1;
                    i += 1;
                }
                CodeOp::Bracket { value, .. } => self.constant(one_lane_of(value)?, true),
                CodeOp::Constant(value, _) => match value.as_truth() {
                    Some(b) => {
                        self.constant(Plain::Bool(b), false);
                        self.words += 1;
                    }
                    _ => return None,
                },
                CodeOp::Bind { name, .. } => {
                    let name = bindable_name(self.interp, name)?;
                    frame.insert(name, self.stack.pop()?);
                    self.words += 1;
                }
                // A plain value is never NIL and has no depth: `NIL?` is FALSE
                // and `DEPTH` is 0, each one step.
                CodeOp::Word(word) | CodeOp::Scalar(_, word)
                    if matches!(word.id, WordId::NilCheck | WordId::Depth) =>
                {
                    self.stack.pop()?;
                    self.words += 1;
                    let constant = match word.id {
                        WordId::NilCheck => Plain::Bool(false),
                        _ => Plain::Num(Fraction::from(0)),
                    };
                    self.constant(constant, false);
                }
                // A stack word moves registers and computes nothing: one
                // step, as its dispatch charges.
                CodeOp::Word(word) if is_shuffle(word.id) => {
                    shuffle(&mut self.stack, word.id)?;
                    self.words += 1;
                }
                CodeOp::Word(word) | CodeOp::Scalar(_, word) => {
                    let mut op = word_op(word.id)?;
                    self.words += 1;
                    if matches!(op, Op::Arith(ExactArithmeticSchema::Div)) && next_is(WordId::Floor)
                    {
                        op = Op::FloorDiv;
                        self.words += 1;
                        i += 1;
                    }
                    self.emit(op)?;
                }
                CodeOp::Name(name) | CodeOp::Load { key: name, .. } => {
                    let name = crate::word_name::canonical_word_name(name);
                    if let Some(src) = frame.get(name.as_ref()) {
                        self.stack.push(*src);
                    } else {
                        match self.interp.lookup_binding(name.as_ref()) {
                            Some(value) if sees_outer => {
                                self.reads_outer = true;
                                self.constant(Plain::of(&value)?, false);
                            }
                            Some(_) => return None,
                            None => self.call(name.as_ref(), call_depth)?,
                        }
                    }
                }
                CodeOp::Raise(_) | CodeOp::Chain(_) => return None,
            }
            i += 1;
        }
        Some(())
    }

    fn call(&mut self, name: &str, call_depth: usize) -> Option<()> {
        if call_depth + 1 > MAX_CALL_DEPTH {
            return None;
        }
        let def = self.interp.user_words.get(name)?.clone();
        if def.body.is_empty() {
            return None;
        }
        let code = self.interp.body_code(&def);
        self.words += 1;
        self.line(&code.ops, &mut HashMap::new(), false, call_depth + 1)
    }
}

/// The block's code lowered for a walk that starts it on `inputs` values.
pub(crate) fn lower<'a>(
    code: &Code,
    interp: &'a Interpreter,
    inputs: usize,
) -> Option<Lowering<'a>> {
    let mut lowering = Lowering {
        interp,
        stack: (0..inputs).map(Src::Reg).collect(),
        instrs: Vec::with_capacity(code.ops.len()),
        consts: Vec::new(),
        lane_consts: Vec::new(),
        inputs,
        words: 0,
        reads_outer: false,
        branches: Vec::new(),
        guards: Vec::new(),
        in_branch: None,
    };
    lowering.line(&code.ops, &mut HashMap::new(), true, interp.call_depth)?;
    Some(lowering)
}
