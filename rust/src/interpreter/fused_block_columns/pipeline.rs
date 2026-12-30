//! A run of `MAP`s and `FILTER`s, and the `FOLD` or `SCAN` it may feed, as
//! one walk a chunk at a time (`chain_walk`, LANG.AUTHORITY.FREEDOM): each
//! chunk of elements passes through every block in turn, so no Vector between
//! two of the Words is ever built.
//!
//! Every Word here is the walk this tier would run for it alone: the same
//! kernels on the same lanes, so the same answer. What a `FILTER` keeps is
//! all the next block sees, so each block's charges are its own walk's over
//! the elements that reached it, as the Words written one after another
//! would charge them. A chain whose every walk could not be taken on this tier
//! declines before anything is touched, and so does one whose charges, for
//! every element reaching every block, could cross a ceiling: the Words then
//! run as written, and stop where they stop.

use super::*;

/// One `MAP` or `FILTER` of a pipeline.
pub(crate) struct Stage<'b> {
    pub(crate) block: &'b FusedBlock,
    pub(crate) walk: FusedWalk,
    /// Arithmetic Words written on the Vector itself (`xs 2 MUL 1 ADD`)
    /// rather than a block: each Word is one step whatever the length, and
    /// charges the work of its lanes, which is the work the block's run
    /// charges per element.
    pub(crate) per_word: bool,
}

/// The `FOLD` or `SCAN` a pipeline ends in: its block, its seed, and the
/// seed as written, which a walk that meets no element answers.
pub(crate) struct Terminal<'b> {
    pub(crate) block: &'b FusedBlock,
    pub(crate) seed: &'b Value,
    pub(crate) scan: bool,
}

/// A stage and what its block is prepared with.
struct Planned<'b> {
    stage: &'b Stage<'b>,
    prepared: std::sync::Arc<Prepared>,
}

/// The value the last Word leaves and the charges of every walk, the Words'
/// own steps not included; `None` with nothing touched otherwise.
pub(crate) fn run_pipeline(
    stages: &[Stage],
    terminal: Option<&Terminal>,
    interp: &Interpreter,
    target: &Value,
) -> Option<(Value, Charges)> {
    if interp.runtime_limits.max_bigint_bits < 64 {
        return None;
    }
    let columns = Columns::of(target)?;
    let n = columns.nums.len();
    if n == 0 || columns.ty != Ty::Num {
        return None;
    }
    // Every Vector between two Words is of numbers: a truth column is built
    // as truths, which this tier does not walk.
    let mut planned = Vec::with_capacity(stages.len());
    let mut ty = Ty::Num;
    for (k, stage) in stages.iter().enumerate() {
        if !stage.block.fixed_cost() || stage.block.has_lanes() || ty != Ty::Num {
            return None;
        }
        let prepared = stage.block.preparations.get(stage.block, &[ty])?;
        match stage.walk {
            FusedWalk::Map => ty = prepared.out_ty,
            FusedWalk::Filter if prepared.out_ty == Ty::Bool => {}
            _ => return None,
        }
        if ty != Ty::Num && (k + 1 < stages.len() || terminal.is_some()) {
            return None;
        }
        planned.push(Planned { stage, prepared });
    }
    let folding = match terminal {
        Some(t) => {
            let (seed_ty, seed) = pair_of(&Plain::of(t.seed)?)?;
            if !t.block.fixed_cost() || t.block.has_lanes() {
                return None;
            }
            let prepared = t.block.preparations.get(t.block, &[seed_ty, ty])?;
            if prepared.out_ty != seed_ty {
                return None;
            }
            Some((t, prepared, seed))
        }
        None => None,
    };

    // The most every walk could charge: every element reaching every block.
    let runs = n as u64;
    let mut steps = 0u64;
    let mut work = 0u64;
    let blocks = planned
        .iter()
        .map(|p| (p.stage.block, &p.prepared, p.stage.per_word));
    let folds = folding.iter().map(|(t, p, _)| (t.block, p, false));
    for (block, prepared, per_word) in blocks.chain(folds) {
        let per_run = if per_word { 0 } else { block.steps_per_run };
        steps = steps.checked_add(runs.checked_mul(per_run)?)?;
        work = work.checked_add(runs.checked_mul(prepared.work_per_run)?)?;
    }
    let words = stages.len() + usize::from(terminal.is_some());
    if interp
        .execution_step_count
        .checked_add(usize::try_from(steps).ok()?)?
        .checked_add(words)?
        > interp.max_execution_steps
        || interp.numeric_work_used.checked_add(work)? > interp.runtime_limits.max_numeric_work
    {
        return None;
    }

    let mut regs: Vec<Vec<Out>> = planned
        .iter()
        .map(|p| {
            (0..p.stage.block.instrs.len())
                .map(|_| Out::default())
                .collect()
        })
        .collect();
    // Elements that reached each block, the terminal's last.
    let mut reached = vec![0u64; planned.len() + 1];
    let mut accumulator = folding
        .as_ref()
        .map(|(t, prepared, seed)| Accumulator::new(t.block, prepared, *seed, t.scan, n));
    let mut gathered = Out::with_capacity(if terminal.is_none() { n } else { 0 });
    // A block's answer, or what a `FILTER` kept, is the next one's input:
    // two buffers, the one just written becoming the one read.
    let (mut current, mut next) = (Out::default(), Out::default());
    for (start, end) in chunks(n) {
        let mut len = end - start;
        let mut from_columns = true;
        for (k, plan) in planned.iter().enumerate() {
            if len == 0 {
                break;
            }
            reached[k] += len as u64;
            let input = if from_columns {
                columns.chunk(start, end)
            } else {
                current.lanes()
            };
            let consts = &plan.prepared.consts[..];
            run_chunk(plan.stage.block, consts, &[input], &mut regs[k], &[], len)?;
            let answer = lanes_of(plan.stage.block.out, &[input], &regs[k], consts);
            next.clear();
            if plan.stage.walk == FusedWalk::Map {
                next.extend(answer, len);
            } else {
                let mut buf = Vec::new();
                let keep = answer.nums(len, &mut buf);
                match input {
                    Lanes::Columns {
                        nums,
                        integer: true,
                        ..
                    } => next.nums.extend(
                        nums[..len]
                            .iter()
                            .zip(keep)
                            .filter(|(_, &t)| t != 0)
                            .map(|(&x, _)| x),
                    ),
                    _ => {
                        for (i, &t) in keep.iter().enumerate() {
                            if t != 0 {
                                let (x, d) = input.at(i);
                                next.push(x, d);
                            }
                        }
                    }
                }
                len = next.nums.len();
            }
            std::mem::swap(&mut current, &mut next);
            from_columns = false;
        }
        if len == 0 {
            continue;
        }
        reached[planned.len()] += len as u64;
        let input = if from_columns {
            columns.chunk(start, end)
        } else {
            current.lanes()
        };
        match accumulator.as_mut() {
            Some(acc) => acc.feed(input, len)?,
            None => gathered.extend(input, len),
        }
    }

    let mut steps = 0u64;
    let mut work = 0u64;
    let blocks = planned
        .iter()
        .map(|p| (p.stage.block, &p.prepared, p.stage.per_word));
    let all = blocks.chain(folding.iter().map(|(t, p, _)| (t.block, p, false)));
    for ((block, prepared, per_word), &runs) in all.zip(&reached) {
        let per_run = if per_word { 0 } else { block.steps_per_run };
        steps += runs * per_run;
        work += runs * prepared.work_per_run;
    }
    let steps = usize::try_from(steps).ok()?;
    // A Word that meets no element answers as it does for an empty Vector,
    // and so does every Word after it.
    let emptied = reached.contains(&0);
    let value = match (accumulator, terminal) {
        (_, Some(t)) if emptied && !t.scan => t.seed.clone(),
        _ if emptied => Value::from_vector(Vec::new()),
        (Some(acc), _) => acc.finish(),
        (None, _) => column_value(ty, gathered),
    };
    Some((value, Charges { steps, work }))
}
