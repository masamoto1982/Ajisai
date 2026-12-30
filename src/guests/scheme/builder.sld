;; Rikyu Builder's library for formulas written in Scheme: NIL and the
;; Record, the values Rikyu Builder shares with every language that Scheme
;; has no word for, and Rikyu Builder's common functions under the names
;; every language is given them by. Written into the engine's files when
;; it starts (src/guests/scheme/scheme-guest.ts), then imported by every
;; formula; the names beginning with % are the guest's own, never a formula's.
(define-library (rikyu builder)
  (import (except (scheme base) make-vector make-string make-list apply expt)
          (prefix (only (scheme base) make-vector make-string make-list apply expt) %base-)
          (prefix (only (srfi 1) iota) %base-)
          (scheme char) (scheme cxr) (scheme inexact) (except (srfi 1) iota make-list) (srfi 95))
  (export nil nil? record record? record-ref record-keys record-values record-set
          record->alist alist->record
          make-vector make-string make-list iota apply expt random exact->inexact inexact->exact
          cell coalesce pressed choose latest number-text
          as-date as-time as-datetime to-datetime to-timestamp time-parts
          add-seconds add-days add-months seconds-between days-between day-of-week
          earlier sort-dates date-text
          %export %set-random! %key %biggest)
  (include "builder.scm"))
