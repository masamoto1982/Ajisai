//! A run of a dense tensor's lanes as a tensor of its own: a row of a
//! higher-rank tensor, copied from the columns directly.

use super::{Absent, Column, DenseTensor};

impl DenseTensor {
    /// Lanes `start..start + len` as a tensor of `shape`: a row of a
    /// higher-rank tensor.
    pub fn lanes(&self, start: usize, len: usize, shape: &[usize]) -> Self {
        let end = start + len;
        let absent = match self.absent.0 {
            None => Absent::default(),
            Some(_) => Absent::new(
                self.absent
                    .lanes()
                    .iter()
                    .filter(|(i, _)| (start..end).contains(i))
                    .map(|(i, nil)| (i - start, nil.clone()))
                    .collect(),
            ),
        };
        let run = match &self.truths {
            Some(codes) => Self::from_truth_codes(codes[start..end].to_vec(), shape),
            None => {
                let denominators = &self.denominators[start..end];
                // A slice of a pure tensor is pure, so the scan is only for the rest.
                let integer = self.is_pure_integer || denominators.iter().all(|&d| d == 1);
                Self::from_columns(
                    Column::from_slice(&self.numerators[start..end]),
                    Column::from_slice(denominators),
                    shape,
                    integer,
                )
            }
        };
        run.with_absent(absent)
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
                let mut numerators = Column::with_capacity(offset + other.len());
                numerators.extend_from_slice(&self.numerators);
                numerators.extend_from_slice(&other.numerators);
                let mut denominators = Column::with_capacity(offset + other.len());
                denominators.extend_from_slice(&self.denominators);
                denominators.extend_from_slice(&other.denominators);
                let integer = self.is_pure_integer && other.is_pure_integer;
                Self::from_columns(numerators, denominators, shape, integer)
            }
        };
        Some(joined.with_absent(absent))
    }
}
