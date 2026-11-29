//! Generated WebAssembly for a typed Word's `MAP` feeding a `FOLD`
//! (LANG.CONTRACT.TYPES, LANG.AUTHORITY.FREEDOM).
//!
//! The chain `[ f ] MAP seed [ g ] FOLD` in a typed body is already lowered
//! to two register programs (`fused_block`) and run a chunk at a time by the
//! column tier (`typed_chain`). In the WebAssembly build, when the elements
//! are integers, both programs are emitted as one WebAssembly function — one
//! loop over the column, every register a machine-word local — and the host
//! compiles and runs it on the Core's own memory, so nothing is copied.
//!
//! The function has no overflow checks. It runs only when an interval
//! analysis (`range`) proves, from the column's least and greatest element
//! and the constants, that no value the two programs make — no element's
//! mapped value and no accumulator — can leave 64 bits. Whenever that is not
//! proved, or the programs use an instruction the emitter does not know, the
//! column tier runs as before. The function computes exactly what the column
//! tier computes, and the walk charges what it charges (the charges are fixed
//! by the programs and the length, `run_chain`), so which route ran is
//! unobservable. Erasing the signature leaves the two Words, as ever.

// Natively nothing runs a generated function; the emitter and the analysis
// are still built, and tested on an evaluator of their own (`tests`).
#![cfg_attr(not(all(feature = "wasm", target_arch = "wasm32")), allow(dead_code))]

mod emit;
mod range;

#[cfg(all(feature = "wasm", target_arch = "wasm32"))]
mod host;

#[cfg(test)]
mod tests;

use crate::interpreter::fused_block::{FusedBlock, Prepared};
use crate::types::LaneBounds;

/// The elements a chain must have walked, over all its walks, before its
/// function is compiled: compiling costs about a millisecond the first time,
/// which shorter walks do not win back. Once compiled, it runs on any walk
/// of at least [`MIN_ELEMENTS`].
pub(crate) const COMPILE_AFTER: u64 = 1 << 16;

/// The fewest elements a walk must have to take a compiled function: below
/// it, the column tier is as quick as crossing to the host and back.
pub(crate) const MIN_ELEMENTS: usize = 1 << 10;

/// The chain a function is generated for: `[ f ] MAP seed [ g ] FOLD`, or
/// `SCAN`, its two programs prepared for integers.
pub(crate) struct Chain<'a> {
    pub(crate) map: &'a FusedBlock,
    pub(crate) mapped: &'a Prepared,
    pub(crate) fold: &'a FusedBlock,
    pub(crate) folded: &'a Prepared,
    pub(crate) scan: bool,
}

/// What a generated function answers: the last accumulator, or every one.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Answer {
    Folded(i64),
    Scanned(Vec<i64>),
}

/// The function for this chain over `n` elements between `lo` and `hi`, when
/// the analysis proves that it cannot overflow on them.
#[cfg(test)]
pub(crate) fn kernel_for(
    chain: &Chain,
    (lo, hi): (i64, i64),
    n: usize,
    seed: i64,
) -> Option<Vec<u8>> {
    range::proves_no_overflow(chain, (lo, hi), seed, n)?;
    emit::chain(chain)
}

/// The least and greatest element, eight lanes at a time so the compares
/// do not wait on each other.
pub(crate) fn scan_bounds(column: &[i64]) -> Option<(i64, i64)> {
    let first = *column.first()?;
    let (mut lo, mut hi) = ([first; 8], [first; 8]);
    let (chunks, rest) = column.as_chunks::<8>();
    for chunk in chunks {
        for k in 0..8 {
            lo[k] = lo[k].min(chunk[k]);
            hi[k] = hi[k].max(chunk[k]);
        }
    }
    let rest = rest.iter();
    let lo = lo.iter().chain(rest.clone()).copied().min()?;
    let hi = hi.iter().chain(rest).copied().max()?;
    Some((lo, hi))
}

/// Run the chain's generated function over an integer column, or `None` to
/// leave the walk to the column tier. Always `None` outside the WebAssembly
/// build, and whenever the host has switched the route off. `cached` keeps a
/// tensor's bounds for the next walk over it.
#[allow(unused_variables)]
pub(crate) fn run(
    chain: &Chain,
    column: &[i64],
    cached: Option<&LaneBounds>,
    seed: i64,
) -> Option<Answer> {
    #[cfg(all(feature = "wasm", target_arch = "wasm32"))]
    {
        if column.len() < MIN_ELEMENTS || !host::enabled() {
            return None;
        }
        // A chain the emitter or the analysis turns down whatever the
        // elements are is turned down before they are read.
        range::proves_no_overflow(chain, (0, 0), seed, 1)?;
        let bytes = emit::chain(chain)?;
        if !host::ready(&bytes, column.len()) {
            return None;
        }
        let decide = || host::bounds(column).or_else(|| scan_bounds(column));
        let bounds = match cached {
            Some(cache) => cache.get_or_init(decide),
            None => decide(),
        }?;
        range::proves_no_overflow(chain, bounds, seed, column.len())?;
        host::run(&bytes, column, seed, chain.scan)
    }
    #[cfg(not(all(feature = "wasm", target_arch = "wasm32")))]
    None
}

/// Switch the generated route on or off (on by default), so a host can run
/// one program both ways and hold the answers to each other.
#[allow(unused_variables)]
pub fn set_enabled(on: bool) {
    #[cfg(all(feature = "wasm", target_arch = "wasm32"))]
    host::set_enabled(on);
}

/// How many walks a generated function has run since the Core was loaded,
/// so a check can tell that the route it compares was taken.
pub fn runs() -> u32 {
    #[cfg(all(feature = "wasm", target_arch = "wasm32"))]
    return host::runs();
    #[cfg(not(all(feature = "wasm", target_arch = "wasm32")))]
    0
}
