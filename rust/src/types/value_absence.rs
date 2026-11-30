//! Operational absence and the truth observation for [`Value`].

use super::{Value, ValueData};
use crate::error::NilReason;
use crate::semantic::AbsenceMetadata;

impl Value {
    #[inline]
    pub fn nil() -> Self {
        Self::new(
            ValueData::Nil(crate::semantic::NilAbsence::None),
            Some(AbsenceMetadata::literal()),
        )
    }

    /// An absence, with `absence` for why.
    #[inline]
    pub fn nil_with_absence(absence: AbsenceMetadata) -> Self {
        Self::new(
            ValueData::Nil(crate::semantic::NilAbsence::None),
            Some(absence),
        )
    }

    /// The observable `truthValue` axis (LANG.VALUES.TRUTH,
    /// LANG.OBSERVATION.PROTOCOL): `Some("true")` or `Some("false")` for a
    /// Boolean, `None` for every other value. It is read off the value's
    /// domain alone. UNKNOWN is a NIL (LANG.VALUES.TRUTH) and is observed as
    /// one, with its reason, so it has no entry on this axis.
    pub fn truth_value(&self) -> Option<&'static str> {
        match &self.data {
            ValueData::Boolean(b) => Some(if *b { "true" } else { "false" }),
            _ => None,
        }
    }

    /// The absent `source` carried whole — its reason and the rest of its
    /// absence — for a Word that passes it through
    /// (LANG.FAILURE.PASSTHROUGH). A present `source` gives a written NIL.
    #[inline]
    pub fn nil_inheriting_absence_from(source: &Self) -> Self {
        match source.normalized_absence_metadata() {
            Some(absence) => Self::nil_with_absence(absence),
            None => Self::nil(),
        }
    }

    /// A reasoned NIL for the NIL Projection Rule (LANG.FAILURE.PROJECT): a
    /// well-formed operation that cannot produce a value answers its reason.
    #[inline]
    pub fn nil_with_reason(reason: NilReason) -> Self {
        Self::nil_with_absence(AbsenceMetadata::with_reason(reason))
    }

    /// The NIL `ABSENT` produces: reason `userDeclared`, carrying `detail`.
    #[inline]
    pub fn nil_user_declared(detail: &str) -> Self {
        Self::nil_with_absence(AbsenceMetadata::user_declared(detail))
    }

    #[inline]
    pub fn absence_metadata(&self) -> Option<&AbsenceMetadata> {
        match &self.data {
            ValueData::Nil(absence) => absence.metadata(),
            _ => None,
        }
    }

    /// The text a `userDeclared` absence carries beside its reason.
    #[inline]
    pub fn absence_detail(&self) -> Option<&str> {
        self.absence_metadata()
            .and_then(AbsenceMetadata::detail_text)
    }

    #[inline]
    pub fn normalized_absence_metadata(&self) -> Option<AbsenceMetadata> {
        if !self.is_nil() {
            return None;
        }
        Some(
            self.absence_metadata()
                .cloned()
                .unwrap_or_else(AbsenceMetadata::with_reasonless_unknown),
        )
    }

    #[inline]
    pub fn nil_reason(&self) -> Option<&NilReason> {
        self.absence_metadata()
            .and_then(|absence| absence.reason.as_ref())
    }
}
