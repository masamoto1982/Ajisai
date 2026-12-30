//! A run of `MAP`s and `FILTER`s, and the `FOLD` or `SCAN` it may feed, run
//! as one walk (LANG.AUTHORITY.FREEDOM).
//!
//! In compiled code — a program, a User Word's body, a block — the ops of
//! `[ f ] MAP [ p ] FILTER … seed [ g ] FOLD` (any run of `MAP`s and
//! `FILTER`s, then optionally a seed and a `FOLD` or `SCAN`) are compiled to
//! one [`Chain`] when there are two Words or more. The seed is a literal or a
//! name the code has bound. When every block is in the fused subset and the
//! column tier takes every walk, the chain runs them together a chunk at a
//! time, so no Vector between two of the Words is built; it charges the
//! Words' steps and exactly what their walks would. Whenever any walk alone
//! would decline — a value past 64 bits part way, a block outside the subset,
//! a limit — nothing has been touched, and the ops run as written. So which
//! route ran is unobservable: the chain answers the same values and meters as
//! the ops written.

use super::engine::{is_word, next_op, Code, Op};
use super::fused_block::{FusedBlock, FusedWalk, Plain};
use super::fused_block_columns::{run_chain, run_pipeline, Stage, Terminal};
use super::higher_order::extract_executable_code;
use super::Interpreter;
use crate::kernel::generated::WordId;
use crate::types::{Name, Token};

#[derive(Debug, Clone)]
pub(crate) struct Chain {
    /// The ops as written: a block and its Word per stage, then the seed, a
    /// block and `FOLD` or `SCAN` when the chain ends in one.
    pub(crate) ops: Vec<Op>,
    /// `MAP` or `FILTER`, per stage.
    stages: Vec<FusedWalk>,
    /// Whether the chain ends in `FOLD` (`Some(false)`) or `SCAN`.
    end: Option<bool>,
    /// How many `scalar ADD`-like pairs open the chain: arithmetic Words a
    /// Vector meets one after another, walked as one `MAP` would walk them.
    elementwise: usize,
    /// Those pairs lowered, once.
    elementwise_block: std::sync::OnceLock<Option<std::sync::Arc<FusedBlock>>>,
}

/// The shape of a chain: its leading arithmetic pairs, its stages, its end,
/// and how many ops it spans.
type Shape = (usize, Vec<FusedWalk>, Option<bool>, usize);

/// The shape of the chain `ops` starts with.
fn chain_at(ops: &[Option<Op>]) -> Option<Shape> {
    let word = |k: usize| match ops.get(k) {
        Some(Some(Op::Word(word))) => Some(word.id),
        _ => None,
    };
    let bracket = |k: usize| matches!(ops.get(k), Some(Some(Op::Bracket { .. })));
    let arithmetic = |k: usize| match ops.get(k) {
        Some(Some(Op::Word(word) | Op::Scalar(_, word))) => matches!(
            word.id,
            WordId::Add | WordId::Sub | WordId::Mul | WordId::Div
        ),
        _ => false,
    };
    let number = |k: usize| matches!(ops.get(k), Some(Some(Op::Push(v))) if matches!(Plain::of(v), Some(Plain::Num(_))));
    let mut at = 0;
    while number(at) && arithmetic(at + 1) {
        at += 2;
    }
    let elementwise = at / 2;
    let mut stages = Vec::new();
    while bracket(at) {
        match word(at + 1) {
            Some(WordId::Map) => stages.push(FusedWalk::Map),
            Some(WordId::Filter) => stages.push(FusedWalk::Filter),
            _ => break,
        }
        at += 2;
    }
    let seed = matches!(ops.get(at), Some(Some(Op::Push(_) | Op::Load { .. })));
    let end = if seed && bracket(at + 1) {
        match word(at + 2) {
            Some(WordId::Fold) => Some(false),
            Some(WordId::Scan) => Some(true),
            _ => None,
        }
    } else {
        None
    };
    if end.is_some() {
        at += 3;
    }
    let words = elementwise + stages.len() + usize::from(end.is_some());
    (words >= 2 && elementwise + stages.len() > 0).then_some((elementwise, stages, end, at))
}

/// Compiled ops with each chain folded into one op.
pub(crate) fn chain_walks(ops: Vec<Op>) -> Vec<Op> {
    let mut slots: Vec<Option<Op>> = ops.into_iter().map(Some).collect();
    let mut out = Vec::with_capacity(slots.len());
    let mut i = 0;
    while i < slots.len() {
        match chain_at(&slots[i..]) {
            Some(shape) => {
                let len = shape.3;
                let ops = slots[i..i + len]
                    .iter_mut()
                    .map(|op| op.take().expect("matched above"))
                    .collect();
                out.push(Op::Chain(Box::new(Chain::new(ops, shape))));
                i += len;
            }
            None => {
                out.push(slots[i].take().expect("each op is taken once"));
                i += 1;
            }
        }
    }
    out
}

impl Chain {
    fn new(ops: Vec<Op>, (elementwise, stages, end, _): Shape) -> Self {
        Chain {
            ops,
            stages,
            end,
            elementwise,
            elementwise_block: std::sync::OnceLock::new(),
        }
    }

    /// The leading arithmetic pairs as the block `[ 2 MUL 1 ADD ]` they
    /// compute lane by lane.
    fn elementwise_block(&self, interp: &Interpreter) -> Option<std::sync::Arc<FusedBlock>> {
        self.elementwise_block
            .get_or_init(|| {
                let code = Code {
                    ops: self.ops[..2 * self.elementwise].to_vec(),
                    slots: Default::default(),
                };
                FusedBlock::compile(&code, interp, 1).map(std::sync::Arc::new)
            })
            .clone()
    }
}

/// Where the `[ ... ]` literal opening at `tokens[at]` ends, without
/// building it.
fn bracket_end(tokens: &[Token], at: usize) -> Option<usize> {
    let mut depth = 0usize;
    for (k, token) in tokens.iter().enumerate().skip(at) {
        match token {
            Token::VectorStart => depth += 1,
            Token::VectorEnd => {
                depth = depth.checked_sub(1)?;
                if depth == 0 {
                    return Some(k + 1);
                }
            }
            _ => {}
        }
    }
    None
}

impl Interpreter {
    /// A program is compiled and run an op at a time, so a chain in it is
    /// found here: when the tokens at `at` open one, it runs as one walk and
    /// this answers where its tokens end. When there is none, or the walk
    /// declines, nothing has run and the ops run one by one as written, each
    /// reported at its own token.
    pub(crate) fn program_chain_at(
        &mut self,
        tokens: &[Token],
        at: usize,
        slots: &[Name],
    ) -> Option<usize> {
        let is_stage = |k: usize| {
            is_word(tokens.get(k), WordId::Map) || is_word(tokens.get(k), WordId::Filter)
        };
        let is_arithmetic = |k: usize| {
            [WordId::Add, WordId::Sub, WordId::Mul, WordId::Div]
                .into_iter()
                .any(|id| is_word(tokens.get(k), id))
        };
        let is_pair =
            |k: usize| matches!(tokens.get(k), Some(Token::Number(_))) && is_arithmetic(k + 1);
        let opens = match tokens.get(at) {
            Some(Token::VectorStart) => is_stage(bracket_end(tokens, at)?),
            Some(Token::Number(_)) => is_pair(at) && self.stack.last().is_some_and(is_full_column),
            _ => false,
        };
        if !opens {
            return None;
        }
        let mut scratch = slots.to_vec();
        let limits = self.runtime_limits;
        let mut next = |k: &mut usize| next_op(tokens, k, &limits, &mut scratch);
        let mut ops = Vec::new();
        let mut i = at;
        while is_pair(i) {
            ops.push(next(&mut i));
            ops.push(next(&mut i));
        }
        while matches!(tokens.get(i), Some(Token::VectorStart)) && is_stage(bracket_end(tokens, i)?)
        {
            ops.push(next(&mut i));
            ops.push(next(&mut i));
        }
        let save = i;
        if i < tokens.len() {
            let seed = next(&mut i);
            let folds = matches!(seed, Op::Push(_) | Op::Load { .. })
                && matches!(tokens.get(i), Some(Token::VectorStart))
                && bracket_end(tokens, i).is_some_and(|e| {
                    is_word(tokens.get(e), WordId::Fold) || is_word(tokens.get(e), WordId::Scan)
                });
            if folds {
                ops.push(seed);
                ops.push(next(&mut i));
                ops.push(next(&mut i));
            } else {
                i = save;
            }
        }
        let slots: Vec<Option<Op>> = ops.into_iter().map(Some).collect();
        let shape = chain_at(&slots)?;
        if shape.3 != slots.len() {
            return None;
        }
        let ops = slots.into_iter().flatten().collect();
        self.chain_in_place(&Chain::new(ops, shape)).then_some(i)
    }

    /// Run `chain` as one walk, as its ops would leave the stack and meters,
    /// or answer `false` with nothing touched.
    pub(crate) fn chain_in_place(&mut self, chain: &Chain) -> bool {
        if !self.scalar_fastpath_enabled || !self.fused_block_enabled {
            return false;
        }
        // Arithmetic Words meet a Vector lane by lane only as a dense column
        // with every lane present: anything else — a scalar above all — is
        // the Words' own to answer.
        let lead = 2 * chain.elementwise;
        if lead > 0 && !self.stack.last().is_some_and(is_full_column) {
            return false;
        }
        let bracket = |op: &Op| match op {
            Op::Bracket {
                value, names_words, ..
            } => Some((value.clone(), *names_words)),
            _ => None,
        };
        let mut written = Vec::with_capacity(chain.stages.len() + 1);
        let mut codes = Vec::with_capacity(chain.stages.len() + 1);
        for k in 0..chain.stages.len() {
            let Some((block, names)) = bracket(&chain.ops[lead + 2 * k]) else {
                return false;
            };
            let Ok(code) = extract_executable_code(self, &block) else {
                return false;
            };
            written.push((block, names));
            codes.push(code);
        }
        let mut fold = None;
        if chain.end.is_some() {
            let at = lead + 2 * chain.stages.len();
            let seed = match &chain.ops[at] {
                Op::Push(value) => value.clone(),
                Op::Load { slot, .. } => match self.local(*slot) {
                    Some(value) => value.clone(),
                    None => return false,
                },
                _ => return false,
            };
            let Some((block, names)) = bracket(&chain.ops[at + 1]) else {
                return false;
            };
            let Ok(code) = extract_executable_code(self, &block) else {
                return false;
            };
            written.push((block, names));
            fold = Some((seed, code));
        }
        let mut blocks = Vec::with_capacity(codes.len() + 1);
        if lead > 0 {
            match chain.elementwise_block(self) {
                Some(block) => blocks.push(block),
                None => return false,
            }
        }
        for code in &codes {
            match code.fused(self, 1) {
                Some(block) => blocks.push(block),
                None => return false,
            }
        }
        let folded = match &fold {
            Some((seed, code)) => match code.fused(self, 2) {
                Some(block) => Some((seed, block)),
                None => return false,
            },
            None => None,
        };
        let Some(target) = self.stack.last() else {
            return false;
        };
        let ran = match (&chain.stages[..], &folded) {
            // One `MAP` into a fold: the walk a generated function may run.
            ([FusedWalk::Map], Some((seed, fold))) if lead == 0 => {
                let Some(seed) = Plain::of(seed) else {
                    return false;
                };
                if blocks[0].has_lanes() || fold.has_lanes() {
                    return false;
                }
                let scan = chain.end == Some(true);
                run_chain(&blocks[0], fold, self, target, &seed, scan)
            }
            _ => {
                let walks = (lead > 0).then_some(FusedWalk::Map).into_iter();
                let stages: Vec<Stage> = blocks
                    .iter()
                    .zip(walks.chain(chain.stages.iter().copied()))
                    .enumerate()
                    .map(|(k, (block, walk))| Stage {
                        block,
                        walk,
                        per_word: k == 0 && lead > 0,
                    })
                    .collect();
                let terminal = folded.as_ref().map(|(seed, block)| Terminal {
                    block,
                    seed,
                    scan: chain.end == Some(true),
                });
                run_pipeline(&stages, terminal.as_ref(), self, target)
            }
        };
        let Some((value, charges)) = ran else {
            return false;
        };
        // The Words, then their walks.
        let words = chain.elementwise + chain.stages.len() + usize::from(chain.end.is_some());
        self.execution_step_count += charges.steps + words;
        self.numeric_work_used += charges.work;
        self.stack.pop();
        self.stack.push(value);
        for (block, names) in written {
            if names {
                self.code_literals.push(block);
            }
        }
        self.pending_def_body_tokens = None;
        #[cfg(test)]
        CHAIN_RUNS.with(|c| c.set(c.get() + 1));
        true
    }
}

/// A dense column of numbers, one axis, every lane present: what the
/// arithmetic Words answer lane by lane on the column kernels.
fn is_full_column(value: &crate::types::Value) -> bool {
    match &value.data {
        crate::types::ValueData::Tensor { data, shape } => {
            shape.len() == 1 && !data.is_empty() && data.numbers().is_some()
        }
        _ => false,
    }
}

#[cfg(test)]
thread_local! {
    static CHAIN_RUNS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// Chains run as one walk on this thread, for tests that pin the route.
#[cfg(test)]
pub(crate) fn chain_runs_on_this_thread() -> u64 {
    CHAIN_RUNS.with(|c| c.get())
}
