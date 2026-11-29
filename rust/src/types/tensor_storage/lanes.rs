//! A run of a dense tensor's lanes as a tensor of its own: a row of a
//! higher-rank tensor, copied from the columns directly.

use super::{Absent, Column, DenseTensor};

impl DenseTensor {
    /// Lanes `start..start + len` as a tensor of `shape`: a row of a
    /// higher-rank tensor.
    pub fn lanes(&self, start: usize, len: usize, shape: &[usize]) -> Self {
        self.pick(start..start + len, shape)
    }

    /// This tensor's lanes followed by `other`'s, under `shape`; `None` when
    /// one holds numbers and the other truth values.
    pub fn concatenated(&self, other: &Self, shape: Vec<usize>) -> Option<Self> {
        if self.truths.is_some() != other.truths.is_some() {
            return None;
        }
        let offset = self.len();
        let absent = Absent::new(
            self.absent
                .lanes()
                .iter()
                .cloned()
                .chain(
                    other
                        .absent
                        .lanes()
                        .iter()
                        .map(|(i, nil)| (i + offset, nil.clone())),
                )
                .collect(),
        );
        let joined = match (&self.truths, &other.truths) {
            (Some(a), Some(b)) => Self::from_truth_codes([&a[..], &b[..]].concat(), shape),
            _ => {
                let numerators: Column = self
                    .numerators
                    .iter()
                    .chain(&other.numerators)
                    .copied()
                    .collect();
                let denominators: Column = self
                    .denominators
                    .iter()
                    .chain(&other.denominators)
                    .copied()
                    .collect();
                let integer = self.is_pure_integer && other.is_pure_integer;
                Self::from_columns(numerators, denominators, shape, integer)
            }
        };
        Some(joined.with_absent(absent))
    }
}
