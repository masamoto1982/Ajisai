# Traceability Matrix

Requirement → implementation → verification evidence, as
`QUALITY_POLICY.md` §2 requires, `VERIFICATION_PLAN.md` asks QL-A and QL-B
changes to update, and `RELEASE_VERIFICATION_CHECKLIST.md` asks to be free of
unresolved high-criticality gaps.

Seven source files cite this document by path as their trace target. It did not
exist until this commit, so each of those citations was a dangling reference:
the matrix the quality process is built around had never been written down.

## On the requirement text below

Only **AQ-REQ-007** was ever written out, inline in
`rust/src/coreword_registry.rs`. The text for AQ-REQ-001 through
AQ-REQ-004 appears nowhere in the repository, so the statements below are
**reconstructed from what each verification suite says it covers** — they
record what is actually verified today, not an original requirement anyone
authored. Treat them as descriptive until an owner replaces them; a
reconstruction that disagrees with intent should be corrected here rather than
worked around in the suites.

## Matrix

| Requirement | Statement | Implementation | Verification | QL |
|---|---|---|---|---|
| **AQ-REQ-001** | Exact rational arithmetic and comparison are correct at every boolean decision in the numeric core, including the big-integer and sign-normalization paths. | `rust/src/types/fraction.rs`, `rust/src/types/fraction_arithmetic.rs`, `rust/src/types/fraction_order.rs`; the integer kernels its reduction calls, `rust/src/types/small_divisor.rs` (remainder and gcd by a one-word divisor) and `rust/src/types/lehmer_gcd.rs` (gcd of wide pairs) | `rust/src/types/fraction_mcdc_tests.rs` — **AQ-VER-001**, MC/DC tables `AQ-VER-001-A` `AQ-VER-001-B` `AQ-VER-001-C` `AQ-VER-001-D` `AQ-VER-001-E` `AQ-VER-001-G` `AQ-VER-001-H` `AQ-VER-001-I`; `rust/src/types/fraction_mcdc_tests/repr.rs` — `AQ-VER-001-J` (128-bit gcd dispatch) `AQ-VER-001-K` (machine-word normalizer) `AQ-VER-001-L` (integer reads) `AQ-VER-001-M` (exponent guard) `AQ-VER-001-N` (mixed-representation order and equality, `rust/src/types/fraction_order.rs`); `rust/src/types/fraction_mcdc_tests/arithmetic.rs` — `AQ-VER-001-O` (machine-integer fast path, `sub`) `AQ-VER-001-P` (`BigInt` sums and Henrici's reduction) `AQ-VER-001-Q` (`mul`/`div` `BigInt` arms and `div`'s guards) `AQ-VER-001-R` (`floor`'s remainder row, `round`, `neg`/`abs`) `AQ-VER-001-S` (`balanced_bigint_gcd` dispatch); the two kernels held equal to `num-bigint`'s operators by property tests, `rust/src/types/small_divisor_tests.rs` and `rust/src/types/lehmer_gcd_tests.rs`; `rust/src/types/small_rational_proofs.rs` — `AQ-VER-001-T`, Kani proofs of the machine-word rational kernels (`rust/src/types/small_rational.rs`) over every `i64` where they have no loop and over every small pair where they do (`docs/quality/FORMAL_VERIFICATION.md`); `rust/src/types/small_divisor_proofs.rs` — `AQ-VER-001-U`, a Kani proof over every normalized machine word that the reciprocal `small_divisor` divides by is Möller and Granlund's (the division step itself stays with the property tests) | QL-A |
| **AQ-REQ-002** | Tokenization produces the correct token stream: no token-count drift, no wrong token kind, no mis-classified whitespace or comment. | `rust/src/tokenizer.rs` | `rust/src/tokenizer_mcdc_tests.rs` — **AQ-VER-002**, MC/DC tables `AQ-VER-002-A` `AQ-VER-002-D` `AQ-VER-002-E` `AQ-VER-002-F`; `rust/src/tokenizer_number_mcdc_tests.rs` — `AQ-VER-002-G` (numeric grammar past the sign) `AQ-VER-002-H` (structural gate and string boundaries) `AQ-VER-002-I` (the digit count the numeric-literal ceiling reads); regression suites `rust/src/tokenizer_regression_tests.rs`, `rust/src/tokenizer_regression_tests_2.rs` (literals over zero are the nested module in `rust/src/tokenizer_mcdc_tests.rs`); `rust/src/tokenizer_proofs.rs` — `AQ-VER-002-J`, Kani proofs that the numeric grammar is `spec/grammar.json`'s on every byte string up to six bytes, and that the string literal's close rule and the cuts `value_as_code` writes literals at are the grammar's on every text up to four characters (`docs/quality/FORMAL_VERIFICATION.md`) | QL-B |
| **AQ-REQ-003** | The `(Value, hint)` → wire-format decision that crosses the host boundary is correct for every value domain, and the same decision survives the real `wasm-bindgen` glue. | `rust/src/types/value_protocol.rs`; `rust/src/wasm_interpreter_bindings/mod.rs` (mechanical `JsValue` shim over it) | `rust/src/types/value_protocol_tests.rs` — **AQ-VER-003-C**, native MC/DC and property coverage of the mapping; `rust/wasm-tests/tests/boundary.rs` — end-to-end on `wasm32` via `wasm-pack test --node` | QL-A |
| **AQ-REQ-004** | The host runtime kind (web vs Tauri) is classified correctly from the build-time injection and the runtime DOM fallback. | `src/platform/index.ts` (`detectRuntimeKind`) | `src/platform/index.test.ts` — **AQ-VER-004-A**; configuration in `vitest.config.ts`, which cites the suite as **AQ-VER-004** | QL-A |
| **AQ-REQ-007** | Built-in word purity classification is self-consistent with the effects and determinism each Word declares. (It also covered a derived `safe_preview` flag; no feature read the flag and no specification declared it, so it was removed.) | `rust/src/coreword_registry.rs`, projected from `spec/words.json` via `rust/src/kernel/generated/word_registry.rs` | `rust/src/coreword_registry.rs` (its `tests` module) — **AQ-VER-007**, cases **A**, **B**, **B2**, **C**, **D** (run the subset with `cargo test aq_ver_007`) | QL-B |

## Verification without a requirement ID

`rust/src/interpreter/nil_conformance_tests.rs` cites this document for "NIL
projection conformance" without naming a requirement. It drives the
interpreter and asserts the runtime honors each Word's declared `nil_policy`
and the NIL Projection Rule (`LANG.FAILURE.PROJECT`,
`LANG.FAILURE.PASSTHROUGH`), with registry-driven completeness so a newly
declared passthrough or projecting Word without a behavioral probe fails the
suite.

It is listed here rather than given an ID because assigning one is an owner's
call: the conformance corpus in `tests/conformance/`, not a requirement row, is
what `PORTABILITY.md` makes the definition of Ajisai's behavior.

Three gates added on 2026-10-15 verify specification-level promises and are
listed here for the same reason:

| Promise | Verification |
|---|---|
| A breaking change raises the specification version (`LANG.AUTHORITY.SOURCES`, `spec/README.md`) | `scripts/check-spec-version.mjs` against the pull request's base, with the rule's own tests in `scripts/check-spec-version.test.mjs` |
| A cost axis says when its charge grows with an algebraic value (`LANG.MACHINE.LIMITS`) | `scripts/check-value-dependent-cost.mjs`, which measures every Word that can take a number |
| The corpus reaches every outcome a program can reach (`LANG.CONFORMANCE.CORPUS`) | `scripts/check-conformance-coverage.mjs`, which runs every case and exempts two error categories with their reasons |
| Erasing a signature never changes an answer, a typed body is held to its signature before anything runs, and a value outside a declared range is `typeViolation` (`LANG.CONTRACT.TYPES`) | `rust/src/agent/type_check_tests.rs` (static check: `rust/src/agent/type_check.rs`; boundary check: `rust/src/interpreter/word_types.rs`) |
| A typed body's `MAP` feeding a `FOLD` or `SCAN` runs as one walk that answers and charges as the written Words, declining to them part way; a typed Word called inside a walked block keeps its boundary check (`LANG.CONTRACT.TYPES`, `LANG.AUTHORITY.FREEDOM`) | `rust/src/interpreter/typed_chain_tests.rs` (`rust/src/interpreter/typed_chain.rs`, `run_chain` in `rust/src/interpreter/fused_block_columns.rs`) |
| A Word other Words call may be redefined to a body of the same fixed stack effect, its callers then calling the new body; any other such redefinition is `definitionConflict` (`LANG.DICTIONARY.MUTATION`) | `rust/src/interpreter/redefinition_tests.rs`, `tests/conformance/index.html` (`core-def-referenced-word-*`) (`rust/src/interpreter/execute_def.rs`, `stack_effects_of_redefinition` in `rust/src/interpreter/word_contract.rs`) |
| The Sheet is a canvas of named cards of grid paper: squares merge into cells, cards move freely and snap edge to edge, a new card is two squares by two, the selected card's name and size are edited above the canvas, and renaming a card rewrites the references to it; the workbook is kept in Rikyu Builder's own store (`RikyuBuilderDB`, or `rikyu-builder-workbook.json` in the desktop app) apart from the session, carried there once from a session that kept it, and saved to and opened from a workbook file on a sheet's back (Presentation Profile); shapes are grouped, fixed to the canvas, turned and flipped, and joined into one shape (union, overlap, cut, leave out the overlaps; the others deleted), and lines are drawn freehand or point by point, closing into a shape of their outline or staying lines with arrowheads whose ends stay on shapes | `src/rikyu-builder/card-model.test.ts`, `src/rikyu-builder/drawing.test.ts`, `src/rikyu-builder/book-store.test.ts`, `src/gui/interpreter-state-persistence-book.test.ts` (`src/rikyu-builder/card-model.ts`, `src/rikyu-builder/drawing.ts`, `src/rikyu-builder/card-canvas.ts`, `src/rikyu-builder/book-store.ts`, `src/gui/interpreter-state-persistence.ts`, `src/gui/gui-application.ts`, `src/platform/index.ts`, `src/platform/tauri.ts`) |
| Rikyu Builder works the workbook out the same whatever its formulas' language: a shape's name in a formula is a reference (or `Sheet1.price` through its sheet), shapes are worked out in the order their references need, a cycle is a circular reference, an error is carried to the shapes that read it, text is told from a formula once when typed, a name a language uses is refused, a change works out again only the shapes it reaches and comes out as working everything out afresh would, and a value is written exactly or marked `≈`; it reaches the language only through four guest calls, and Ajisai answers them apart from the session, a shape holding one value and unable to change the dictionary (Presentation Profile) | `src/rikyu-builder/sheet-engine.test.ts`, `src/rikyu-builder/value-display.test.ts`, `rust/src/interpreter/guest_tests.rs` (`src/rikyu-builder/sheet-engine.ts`, `src/rikyu-builder/value-display.ts`, `src/rikyu-builder/guest-language.ts`, `src/gui/ajisai-guest.ts`, `rust/src/interpreter/guest.rs`, `rust/src/interpreter/guest_value.rs`, `execute_rewritten` in `rust/src/interpreter/execution_loop.rs`, `rust/src/wasm_interpreter_bindings/wasm_guest.rs`) |
| A workbook's formulas are written in one language, Ajisai or Lua 5.4, chosen on a sheet's back and saved with the workbook; a Lua formula is an expression or a returning chunk run in an environment of its own (no clock, file or random number, ten million steps), integers exact, tables as Lists or Records, Lua's own names refused as shape names, and the back names Lua and wasmoon with their notices and a link to their licenses (Presentation Profile) | `src/guests/lua/lua-guest.test.ts` (`src/guests/lua/lua-guest.ts`, `src/guests/lua/lua-lexer.ts`, `src/guests/lua/lua-runtime.ts`, `src/guests/lua/start-lua.ts`, `useLanguage` in `src/rikyu-builder/card-canvas.ts`, `savedLanguage` in `src/rikyu-builder/card-model.ts`, `public/vendor/wasmoon/LICENSE.txt`, `THIRD-PARTY-LICENSES.md`) |
| A signature may write a Record type `{name:T …}` (a table is a Record of Vector columns); the Record Words have type rules over keys written right there, arithmetic reaches each field, and a Record type is a key set, so a Record with other keys or a missing key is `typeViolation` and one holding them in another order fits; a `table{name:T …}` type also holds its columns to one length (`LANG.CONTRACT.TYPES`, Presentation Profile) | `rust/src/agent/record_type_tests.rs`, `tests/conformance/index.html` (`core-typed-record-table`, `core-typed-record-keys-out-of-order`) (`rust/src/interpreter/word_types.rs`, `rust/src/agent/type_check.rs`, `rust/src/agent/type_check_records.rs`) |
| `DEF` refuses a name some User Word's body binds, and a body that binds a User Word's name (`LANG.SOURCE.FRAME`, `nameConflict`) | `rust/src/agent/type_rule_tests.rs`, `tests/conformance/index.html` (`core-def-name-a-word-binds`, `core-def-body-binds-a-word`) (`rust/src/interpreter/binding_conflict.rs`, `rust/src/interpreter/execute_def.rs`) |
| A typed body may call an untyped User Word, walked with the types it is given; `COLLECT` after a literal count keeps each value's type and has a fixed inferred contract; type rules for the order and text Words (`LANG.CONTRACT.TYPES`, `LANG.CONTRACT.REGISTRY`) | `rust/src/agent/type_rule_tests.rs`, `rust/src/interpreter/word_contract_tests.rs`, `tests/conformance/index.html` (`core-typed-collect-row`, `core-typed-calls-untyped`) (`rust/src/agent/type_check.rs`, `rust/src/agent/type_check_words.rs`, `collect_flow` in `rust/src/interpreter/word_contract.rs`) |
| `SHAPE` of a Record is a Record of shapes; `MAP` over a Record runs its block per value and keeps the keys; two Records lift key by key in the left one's order (`LANG.RECORDS.STRUCTURE`, `LANG.COLLECTIONS.LIFT`) | `rust/src/agent/type_rule_tests.rs`, `rust/src/interpreter/record_words_tests.rs`, `tests/conformance/index.html` (`core-shape-of-record`, `core-map-over-record`, `core-record-lift-by-key`) (`rust/src/interpreter/shape_words.rs`, `op_map` in `rust/src/interpreter/higher_order.rs`, `RecordData::aligned` in `rust/src/types/record.rs`) |
| `GET` of a Vector by a truth mask as long as it keeps the elements marked TRUE; `T [ M GET ] MAP` keeps a table's rows; `[T] [bool] GET` types as `[T]` (`LANG.COLLECTIONS.LIFT`, `LANG.CONTRACT.TYPES`) | `rust/src/agent/type_rule_tests.rs`, `tests/conformance/index.html` (`core-get-by-mask`, `core-get-by-mask-rows`, `core-get-by-mask-length`) (`rust/src/interpreter/vector_ops/mask_get.rs`, `apply_declared_lift_or_mask` in `rust/src/interpreter/execute_builtin.rs`) |
| A signature may write a decimal type `dec1`…`dec18` (at most that many digits after the point, scaled value within 64 bits); the check joins scales under `ADD`, adds them under `MUL`, answers `rat` for `DIV`; the boundary holds a value to its digits and range; the sheet suggests the fewest digits (`LANG.CONTRACT.TYPES`) | `rust/src/agent/decimal_type_tests.rs`, `tests/conformance/index.html` (`core-typed-decimal`, `core-typed-decimal-digits`) (`fits_dec` in `rust/src/interpreter/word_types.rs`, `rust/src/agent/type_check.rs`, `rust/src/agent/type_check_words.rs`) |
| An exhausted step limit names the outermost walk, its elements, the steps used before it and the steps per element of a plain block, alike on every route (`LANG.MACHINE.LIMITS`) | `rust/src/interpreter/step_limit_walk_tests.rs` (`in_walk_frame` in `rust/src/interpreter/execute_builtin.rs`, `WalkAtLimit` in `rust/src/error.rs`) |
| A number outside `int`, `decS` or `rat` says whether it has too many digits after the point, a fraction part, or is outside the range the type holds (`LANG.CONTRACT.TYPES`) | `rust/src/agent/decimal_type_tests.rs` (`number_misfit` in `rust/src/interpreter/word_types.rs`) |
| A typed Word's result is written on the Stack and in a Sheet cell as its type promises (`int` without `/1`, `decS` at S digits) while it stays where the Word left it; a long press on a word button shows its summary; a swipe yields to something that can still scroll sideways (Presentation Profile) | `rust/src/interpreter/display_hints.rs`, `rust/src/interpreter/guest_tests.rs`, `src/rikyu-builder/value-display.test.ts`, `src/gui/output-display-renderer.test.ts`, `src/gui/word-long-press.test.ts`, `src/gui/gui-layout-state.test.ts` (`rust/src/interpreter/display_hints.rs`, `showValue` in `src/rikyu-builder/value-display.ts`, `formatScaledNumber` in `src/gui/output-display-renderer.ts`, `attachLongPress` in `src/gui/vocabulary-state-controller.ts`, `canScrollToward` in `src/gui/gui-layout-state.ts`) |
| In the WebAssembly build, a typed `[ f ] MAP seed [ g ] FOLD` or `SCAN` over integers or fractions such as `decS` columns (`ADD`, `SUB`, `MUL`, `MIN`, `MAX`, `FLOOR`, `ROUND`, and `DIV FLOOR` by a divisor kept off zero) may run as a WebAssembly function generated from its two register programs, lowered to integer programs over a power of the common denominator of the column's lanes, the constants and the seed (worked out once per tensor, which the `decS` boundary check also reads), compiled once the chain's walks pass 65 536 elements and then run on any walk of 1 024 or more, unchecked, only where an interval analysis from the column's bounds proves no value leaves 64 bits; answers and meters are those of the column tier (`LANG.CONTRACT.TYPES`, `LANG.AUTHORITY.FREEDOM`) | `rust/src/interpreter/wasm_kernel/tests.rs` (the emitted code on an evaluator, against the interpreter), `scripts/check-wasm-kernels.mjs` (route off and on, fixed and random chains over integers and decimals) (`rust/src/interpreter/wasm_kernel/`, `run_chain` in `rust/src/interpreter/fused_block_columns/accumulate.rs`, `LaneMemo` in `rust/src/types/tensor_storage.rs`, `dec_column_fits` in `rust/src/interpreter/word_types.rs`) |
| `SLICE` walks a Vector from `start` towards `end` by `step` (negative bounds from the end, NIL an open end), projecting a bound past either end as `GET` does and refusing bounds that are not a walk; it takes the places of `TAKE`, `DROP` and `REVERSE` (`LANG.VALUES.VECTOR`) | `rust/src/interpreter/vector_ops/tests.rs`, `rust/src/interpreter/index_projection_tests.rs`, `rust/src/interpreter/dense_slice_route_tests.rs`, `rust/tests/structural_laws.rs` (`op_slice`, `slice_positions` in `rust/src/interpreter/vector_ops/mod.rs`, `children_stepped` in `rust/src/types/value_children.rs`; Kani: `rust/src/interpreter/vector_ops/slice_proofs.rs`) |
| A Record holds no NIL (`RECORD` leaves a NIL pair out, `PUT` of NIL removes the key, `MAP` drops a key whose value becomes NIL, a JSON `null` member is left out), and `ENTRIES` answers its keys and values, taking the places of `KEYS`, `VALUES`, `WITHOUT` and `HAS?` (`LANG.RECORDS.STRUCTURE`) | `rust/src/interpreter/record_words_tests.rs`, `rust/src/agent/record_type_tests.rs` (`RecordData::new`, `with`, `map_values` in `rust/src/types/record.rs`, `op_entries` in `rust/src/interpreter/record_ops.rs`) |

The strong Kleene lane tables behind `AND` and `NOT` (`LANG.VALUES.TRUTH`)
are proved over all three lane codes by the Kani harnesses in
`rust/src/interpreter/truth_ops_proofs.rs` (`docs/quality/FORMAL_VERIFICATION.md`):
`AND` is the meet of the truth order, `NOT` the involution reversing it.

The placement rule `SORT` and `ORDER` answer (`LANG.VALUES.ORDER`,
`nulls_last_order` in `rust/src/interpreter/value_order.rs`) is proved by the
Kani harness in `rust/src/interpreter/value_order_proofs.rs`: on every Vector
of up to four elements and every pattern of NILs, the present elements come
first, ascending and stable, and every NIL after them in its own order.

The broadcast every element-wise binary Word performs over two Tensors
(`LANG.COLLECTIONS.LIFT`, `rust/src/interpreter/tensor_ops.rs`) is proved by
the Kani harnesses in `rust/src/interpreter/tensor_ops_proofs.rs` on every rank
up to 2 and every length up to 3: the shapes meet by NumPy's rule, a refusal
names the first aligned axis that does not meet, each operand's lane is found
in bounds, and the flat and the multi-dimensional index are inverse. The work
meter (`LANG.MACHINE.LIMITS`, `rust/src/interpreter/runtime_limits.rs`) is
proved never to undercharge by those in
`rust/src/interpreter/runtime_limits_proofs.rs`, which also prove that every
ceiling allows its limit and refuses one past it. The alignment the lift and
the truth connectives share (`common_extent` and `vector_extent` in
`rust/src/interpreter/lane_lift.rs`) is proved by
`rust/src/interpreter/lane_lift_proofs.rs`; when two or more of a lifted
Word's operands are vectors, `aligned_ranks` meets their shapes through the
same `broadcast_shape` the Tensor harnesses prove.

Three rules the interpreter's positional and search Words read through are
proved by Kani harnesses as well: the index rule (`normalize_index`,
`rust/src/interpreter/value_extraction_helpers_proofs.rs`), the walk `SLICE`
takes (`rust/src/interpreter/vector_ops/slice_proofs.rs`), and
`BSEARCH`'s halving (`partition_point`,
`rust/src/interpreter/search_ops_proofs.rs`).

The termination argument (`LANG.DICTIONARY.ACYCLIC`, `LANG.SOURCE.CODE`,
`spec/termination.json`) is verified by `rust/tests/termination_laws.rs`:
every witness runs as the argument says, and a property over random programs
built from block-copying pieces finds no run a ceiling ends (with the
`nestedDataBlock` check taken out, it finds the self-applying block at once).
`rust/src/runtime_limits_tests.rs` pins that such a block is refused before
the `callDepth` ceiling, with nothing left counted.

## Unassigned requirement IDs

Requirement IDs are not dense. `AQ-REQ-005` and `AQ-REQ-006` are unused: no
evidence survives of what they were meant to be, so they are left unassigned
rather than backfilled with something invented. Nothing in the source may claim
them until someone decides what they are.

## Retired verification IDs

These were live and are not, so that finding them in history is not confusing.
Each went when the code it was the sole verification of went — a verification
ID outlives its subject only as a dangling claim.

| ID | Subject | Retired |
|---|---|---|
| `AQ-VER-003-A` | `resolve_effective_hint` (arena → JS hint resolution) | with the arena value representation |
| `AQ-VER-003-B` | `build_bracket_structure_from_shape` (`#[cfg(test)]` bracket rendering) | with the arena value representation |
| `AQ-VER-007-E` | `is_safe_preview_word` decision truth table | with that function, whose only caller was a WASM export nothing called |

`AQ-VER-003-C` keeps its letter rather than being renumbered: the letters are
identifiers, not an ordering, and renaming a live ID to close a gap would break
every citation of it for no gain.

## Keeping this true

`scripts/check-traceability-matrix.mjs` (`npm run check:traceability`, run in
CI) enforces both directions this document can drift in:

- every `AQ-VER-*` / `AQ-REQ-*` ID in the source has a row here, so adding a
  suite without recording it fails;
- every live ID and every file path this document names exists in the tree, so
  a row cannot outlive its subject — and an ID listed above as retired or
  unassigned must stay absent from the source.

The gate exists because that drift had already happened before it was written:
the three retired IDs above went with their subjects in the two commits before
this one, and nothing noticed. A name-reachability check cannot tell whether a
row *describes* its suite correctly, only whether both ends still exist; the
statements themselves are a reviewer's job.
