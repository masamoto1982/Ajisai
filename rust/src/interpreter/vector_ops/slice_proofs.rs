//! The walk `SLICE` takes, proved by bounded model checking.
//!
//! `cargo kani` (docs/quality/FORMAL_VERIFICATION.md) checks each harness for
//! every input its `kani::any()` values can take: here every `i64` bound and
//! step, against every length a Vector can have.

use super::{slice_count, slice_positions, Bounds};

/// Every position the walk visits names an element, so the copy never reads
/// past either end, and the count priced is the count copied.
#[kani::proof]
#[kani::unwind(4)]
fn every_position_the_walk_visits_names_an_element() {
    let len: usize = kani::any();
    kani::assume(len <= isize::MAX as usize);
    let bounds = Bounds {
        start: kani::any(),
        end: kani::any(),
        step: kani::any(),
    };
    kani::assume(bounds.step != 0);
    let Some(walk) = slice_positions(len, bounds) else {
        return;
    };
    let (start, _, step) = walk;
    let count = slice_count(walk) as u64;
    if count > 0 {
        // Kani also checks this product cannot overflow.
        let offset = i128::from((count - 1) * step.unsigned_abs() as u64);
        let last = if step > 0 {
            start + offset
        } else {
            start - offset
        };
        assert!((0..len as i128).contains(&start));
        assert!((0..len as i128).contains(&last));
    }
}
