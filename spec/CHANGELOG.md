# Ajisai specification changelog

Status: canonical record of how the specification version moved. Each
`## <version>` section names what changed between it and the version below
it. Every entry is one bullet that opens with its kind in bold:

| Kind | Meaning | Version |
| --- | --- | --- |
| `breaking` | Some program's answer, or something a host receives, changes | Takes a new version |
| `compatible` | Something is added; no existing program's answer changes | Takes a new version when the machine-read sources change |
| `editorial` | The text changes and the language does not | No new version |

After the kind come the clause (`LANG.*`), one line of the change, and where
it applies a program with its answer before and after. `npm run
check:spec-version` holds this file, `spec/version-lock.json` and the
specification to each other (scripts/lib/spec-version.mjs states the rule).

## 1.0.0-beta.18

- **compatible** Presentation Profile — The Sheet's cards are arranged as shapes are in a drawing program: a box dragged over the empty canvas with either button, or Ctrl+click, chooses several cards, which then move together; a right-click opens a menu (also the menu bar's Arrange) that aligns them by an edge or centre, spaces them evenly across or down, and brings them to the front or sends them back. Cards may now lie over one another, in a front-to-back order the sheet keeps, and the red guide lines drawn while a card snaps are gone; snapping to the grid stays. No program's answer changes. (2026-12-04)
- **compatible** Presentation Profile — On a phone the Sheet follows a spreadsheet's phone layout: a slim title bar with ⋮ for all the menus' commands, one row of tools that scrolls sideways, the formula bar only while a cell is selected, and the sheet tabs at the foot in place of the footer. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — The Sheet has undo and redo: every change to the workbook steps back and forth from Edit, the toolbar's first two tools, or `Ctrl+Z` and `Ctrl+Y` outside a text field, and an undo shows the sheet it changed. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — The Sheet is a workbook of sheets, each a canvas of cards shown by its tab under the canvas: a sheet is added, listed, renamed and deleted there (and added from Insert). Card names are unique across the workbook, so `calculator.B3` reads the same card from any sheet. A session saved before sheets comes back as one sheet, `Sheet1`. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — The selected card, not the selected cells, takes the header's moving gradient (移ろい); its selected cells show as plain paper on it. The canvas no longer draws its grid, and a moved card still comes to rest on it. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — The Sheet is laid out as a spreadsheet: a menu bar under the title (File, Edit, Insert, Format, Extensions, Help), a toolbar of icons with the selected card's name and size, then the name box and formula. It is the page the Playground opens on every time, and it fills the window. Input, Output, Stack and Dictionary are the Ajisai editor, opened from Extensions → Ajisai editor and left by Back to sheet; the header's Sheet control and the Sheet's Console control are gone, and which page was left open is no longer saved. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — A card is moved by taking any of its cells and dragging, as a shape is in a drawing program; the edge band is gone, and a range is selected by dragging with `Shift` held or by `Shift`+click. The selected cells are shown by the header's moving hydrangea gradient (移ろい) instead of an outline. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — The canvas is ruled in the cards' own squares, and a moved card comes to rest on its grid, so every card's squares line up; snapping no longer depends on how close an edge comes, and `Alt` no longer places a card off the grid. Cards never overlap: a card let go over another goes back where it was, a card cannot grow over another, and saved cards come back on the grid and apart. No program's answer changes. (2026-12-03)
- **compatible** Presentation Profile — A card no longer turns over: the selected card's name, rows and columns are edited in fields above the canvas, beside its delete control, so a card carries nothing but its grid paper. The tab above a card is gone too: a card is moved and selected by its edge, a thin band just outside its grid. A new card is two squares by two. No program's answer changes. (2026-12-02)
- **breaking** Presentation Profile — The Sheet is a page of its own: a canvas of cards of grid paper, placed freely and snapping edge to edge, each card a named sheet whose squares merge into cells and whose back holds its name and size. A cell holds Ajisai — a value (`120`) or a formula (`B2 B3 MUL`) — and reads other cells by address (`B3`, `B2:B10`, `calculator.B3`); cells are worked out in the order their references need, apart from the session. The Dictionary is a list of Words again: the User Words are no longer shown as cells, `T.c` tables and the Wide control are gone, and the host's `describe_sheet_cell` and `evaluate_sheet_cell` give way to `evaluate_book`. No program's answer changes. (2026-12-02)

## 1.0.0-beta.17

- **compatible** Presentation Profile — Words named `T.c` stand together on the sheet as table `T`: a member leaving a flat Vector is a column, any other its footer. A data column (a literal Vector) is typed into in place, the empty row under the table adds a row to every data column and a row's delete control removes it from every one, each as `DEF` of the columns, all or none; a formula column follows. The sheet cell value of a flat Vector carries its elements as cells write them (`items`, `itemCount`). No program's answer changes. (2026-12-01)
- **compatible** Presentation Profile — The sheet is grid paper: each User Word stands on a rectangle of small squares merged into one cell (`B2:G3`), sized to its value until it is sized by hand, moved and sized by dragging or with `Alt`+arrow keys, never over another Word; a table is laid out on the grid one row of squares per row. On desktop the Dictionary can fill the page, with Input and Output behind a Console control, and the Playground opens on the User sheet. No program's answer changes. (2026-12-01)
- **compatible** Presentation Profile — A sheet cell writes a number so its text is exactly the number or starts with `≈`: a finite decimal in full (`1433/20` is `71.65`), any other number rounded to ten significant digits (`1/3` is `≈0.3333333333`), a typed Word's number as its type writes it, and a table's columns by their declared field types. A number past nineteen digits says how many it has, and the formula bar writes the exact value beside the cell's text. No program's answer changes. (2026-12-01)
- **breaking** LANG.RECORDS.STRUCTURE — Every Word that walks a Vector walks a Record as the Vector of its values, in key order, as `MAP` already did. `FILTER` keeps the keys whose value the predicate holds for, `FOLD` answers its accumulator, `SCAN` keeps the keys, and `LENGTH` counts the keys. With `R` the Record `[ 'a' 'b' ] [ 1 2 ] RECORD`, `R [ 1 GT ] FILTER`, `R 0 [ ADD ] FOLD`, `R 0 [ ADD ] SCAN` and `R LENGTH` were `error:nonVector` and are `[ 'b' ] [ 2 ] RECORD`, `3`, `[ 'a' 'b' ] [ 1 3 ] RECORD` and `2`. (2026-12-01)
- **breaking** LANG.CONTRACT.TYPES — The type check reads `FOLD`, `SCAN` and `LENGTH` over a typed Record as they run, and refuses `FILTER` of one, since a Record type names its keys and `FILTER` leaves the data to decide them. It no longer accepts `LENGTH` of a `str`, which the run refuses as `nonVector`: `#:contract Q str -> int [ LENGTH ] 'Q' DEF` was verified and is `contractViolation`. (2026-12-01)
- **compatible** LANG.CONTRACT.TYPES — Every Core Word of fixed arity may be written in a typed body. `GCD`, `POW`, `SQRT`, `RATIO`, `NUM`, `BSEARCH`, `ZIP`, `SHAPE`, `JSON-ENCODE`, `DIGEST`, `NIL-REASON`, `ABSENT` and `RECONCILE` have rules of their own (`POW` to an `int` is a `rat`; `SQRT` is an `any`), and the rest leave an `any` per result. `#:contract S int -> any [ SQRT ] 'S' DEF` was `contractViolation` ("SQRT has no type rule") and is verified. Only `EXEC`, and `COLLECT` without a count written before it, stay out. (2026-12-01)
- **breaking** LANG.CONTRACT.REGISTRY — `CONTRACT` answers in the vocabulary of a `#:contract` signature: its Record is keyed `takes` `leaves` `field`, and `takes` and `leaves` are Vectors of one type name per value (`'any'` where no type is declared, the declared type where a signature names one) or `'variable'`. `'SQRT' CONTRACT 'inputs' GET` was `1`; `'SQRT' CONTRACT 'takes' GET` is `[ 'any' ]`, and its count is `'SQRT' CONTRACT 'takes' GET LENGTH`. `infer-contracts` reports `takes` and `leaves` the same way, in envelope schemaVersion 6. (2026-12-01)

## 1.0.0-beta.16

- **breaking** LANG.CONTRACT.CHECK — A `#:contract` line declares its counts with a signature alone: the keys `inputs=` and `outputs=` are retired and make the directive malformed. `any`, a type every value fits, declares a count and nothing more, so `#:contract DOUBLE inputs=1 outputs=1 field=closed` is now `#:contract DOUBLE any -> any field=closed`, and `inputs=0 outputs=1` is `-> any`. A Word whose signature is all `any` stays untyped at run time. A finding names counts as `takes N` and `leaves N`, and the `suggested` line of `infer-contracts` is written the new way. (2026-12-01)
- **compatible** LANG.CONTRACT.TYPES — `any` joins the types: every value fits it, and a typed Word may write it where a value's type is not promised; a Word of fixed arity reading an `any` leaves `any`. (2026-12-01)

## 1.0.0-beta.15

- **breaking** LANG.COLLECTIONS.LIFT — A Record inside a Vector lifts like one at the top, for every Word family and whether the other operand is a leaf or a Vector, as the clause's one rule says. With `R` the Record `[ 'a' ] [ 1 ] RECORD`, `R 1 COLLECT 2 ADD` and `R 1 COLLECT 2 MIN` were operand ERRORs and are `[ R 2 ADD ]`, and `R 1 COLLECT [ 2 ] LT` was an ERROR and is `[ R 2 LT ]`; `R 1 COLLECT 2 LT` already answered so. (2026-12-01)

## 1.0.0-beta.14

- **breaking** LANG.VALUES.VECTOR — `SLICE` takes the places of `TAKE`, `DROP` and `REVERSE`: `V [ start end ] SLICE` is the elements from `start` up to but not including `end`, `V [ start end step ] SLICE` every `step`-th of them, a negative bound counts from the end and a NIL bound is an open end. `[ 1 2 3 4 5 ] 3 TAKE` is now `[ 1 2 3 4 5 ] [ 0 3 ] SLICE`, `-2 TAKE` is `[ -2 NIL ] SLICE`, `2 DROP` is `[ 2 NIL ] SLICE`, `-2 DROP` is `[ 0 -2 ] SLICE` and `REVERSE` is `[ NIL NIL -1 ] SLICE`; the old names are `error:unknownWord` with the phrase in their place. A bound past either end projects NIL(indexOutOfBounds) as before; bounds that are not two or three integers or NILs, or a step of zero, are `error:invalidInteger`. (2026-11-30)
- **breaking** LANG.RECORDS.STRUCTURE — A Record holds no NIL: a pair whose value is NIL is left out of `RECORD`, `PUT` of a NIL removes the key, a value `MAP` or a lifted Word answers NIL takes its key with it, and a JSON object's `null` member is left out. `[ 'x' 'y' ] [ 1 NIL ] RECORD` was a Record of two keys and is `[ 'x' ] [ 1 ] RECORD`. (2026-11-30)
- **breaking** LANG.RECORDS.STRUCTURE — `ENTRIES` takes the places of `KEYS`, `VALUES`, `WITHOUT` and `HAS?`: `R ENTRIES` is `[ keys values ]`, so `KEYS` is `ENTRIES 0 GET` and `VALUES` is `ENTRIES 1 GET`; `R 'x' WITHOUT` is `R 'x' NIL PUT`, which changes nothing when the key is absent where `WITHOUT` projected `notFound`; and `R 'x' HAS?` is `R 'x' GET NIL? NOT`. The vocabulary goes from 77 Words to 72. (2026-11-30)
- **compatible** LANG.CONTRACT.TYPES — The type check reads `SLICE` over `[int]` bounds as the Vector it slices, `ENTRIES` as its two Vectors with their own types, a position written right before `GET` on them as that Vector's type, and `PUT` of NIL as removing the field. (2026-11-30)

## 1.0.0-beta.13

- **breaking** LANG.MACHINE.LIMITS — An exhausted step limit names the outermost walk it stopped, the elements it walks, the steps used before it began and, for a block of plain Words, the steps one element costs. With a limit of 1500, `1 1000 RANGE [ 3 MUL 7 ADD ] MAP` said `Execution step limit (1500) exceeded` and says `Execution step limit (1500) exceeded in MAP over 1000 elements, which began after 2 steps; its block costs 2 steps per element, 2000 for the walk`. The category and where the run stops are unchanged. (2026-11-29)
- **breaking** LANG.CONTRACT.TYPES — A number outside `int`, `decS` or `rat` says why: too many digits after the point, a fraction part, or the range the type holds. With `#:contract ID dec18 -> dec18`, `10 ID` said `10/1 is not dec18` and says `10/1 is not dec18; dec18 holds -9.223372036854775808 to 9.223372036854775807`. (2026-11-29)
- **compatible** Presentation Profile — A typed Word's result is written on the Stack and in the User sheet as its type promises while it stays where the Word left it: `int` without `/1`, `decS` with S digits after the point, so a `dec2` total reads `71.65` rather than `1433/20`. On a touch screen a long press on a word button shows its summary without writing it, and a swipe that starts on something that can still scroll sideways scrolls it. Every text a program or host reads is unchanged. (2026-11-29)

## 1.0.0-beta.12

- **compatible** LANG.CONTRACT.TYPES — A signature may write a decimal type, `dec1` to `dec18`: a number with at most that many digits after the point whose value times that power of ten fits 64 bits, so money is `dec2`. The check joins scales to the larger under `ADD`, adds them under `MUL` and answers `rat` for `DIV`. With `#:contract TAX dec2 -> dec3` written over `[ 1.1 MUL ]`, `19.99 TAX` is `21989/1000` and `19.999 TAX` is `error:typeViolation`. (2026-11-29)
- **breaking** LANG.CONTRACT.TYPES — The User sheet suggests the fewest digits after the point a number needs: a cell holding `[ 19.99 5 ]` was offered `[rat]` and is offered `[dec2]`. (2026-11-29)

## 1.0.0-beta.11

- **breaking** LANG.COLLECTIONS.LIFT — `GET` of a Vector by a Vector of truths as long as it keeps the elements marked TRUE, in order, so a table's rows are kept by a mask: `T [ M GET ] MAP`. `[ 10 20 30 ] [ TRUE FALSE TRUE ] GET` was `error:invalidInteger` and is `[ 10 30 ]`; a NIL in the mask keeps nothing, a mask of another length is `error:shapeMismatch`, and a Vector of NILs alone still lifts. The type check reads `[T] [bool] GET` as `[T]`. (2026-11-28)

## 1.0.0-beta.10

- **breaking** LANG.COLLECTIONS.LIFT — Two Records combine key by key when they hold the same keys in any order, the answer in the left Record's order. `[ 'x' 'y' ] [ 1 2 ] RECORD [ 'y' 'x' ] [ 10 20 ] RECORD ADD` was `error:shapeMismatch` and is `[ 'x' 'y' ] [ 21 12 ] RECORD`; Records with different keys are still `shapeMismatch`. (2026-11-28)
- **breaking** LANG.RECORDS.STRUCTURE — `MAP` takes a Record, runs its block on each value and keeps the keys, so a table's rows are read through its columns. `[ 'a' 'b' ] [ 1 2 ] RECORD [ 10 MUL ] MAP` was `error:nonVector` and is `[ 'a' 'b' ] [ 10 20 ] RECORD`. (2026-11-28)
- **breaking** LANG.CONTRACT.TYPES — A Record type is a set of keys: a Record holding them in another order fits it. With `#:contract SUBTOTALS {price:[int] qty:[int]} -> [int]`, `[ 'qty' 'price' ] [ [ 2 ] [ 120 ] ] RECORD SUBTOTALS` was `error:typeViolation` and is `[ 240 ]`. (2026-11-28)
- **compatible** LANG.CONTRACT.TYPES — A signature may write a table type, `table{price:int qty:int}`: a Record of exactly those keys, each a Vector of its type, every Vector of one length, checked where the Word is entered and returns. `MAP` over a typed Record types its block per field, so `[ IDX GET ] MAP` of a table is its row. The User sheet offers a table type for a table. (2026-11-28)

## 1.0.0-beta.9

- **breaking** LANG.DICTIONARY.RESOLUTION — A name is a Word or a binding across the whole dictionary, not only in the running frame: `DEF` refuses a name some User Word's body binds with `BIND`, and a body that binds the name of a User Word. `[ 'K' BIND K 1 ADD ] 'F' DEF [ 5 ] 'K' DEF` was accepted, after which `3 F` stopped with `error:nameConflict` and `K` could not be deleted; it is now `error:nameConflict` at the second `DEF`. (2026-11-28)
- **breaking** LANG.RECORDS.STRUCTURE — `SHAPE` of a Record answers the shape of each value under the same keys. `[ 'a' 'b' ] [ [ 1 2 ] [ 3 ] ] RECORD SHAPE` was `[ ]` and is `[ 'a' 'b' ] [ [ 2 ] [ 1 ] ] RECORD`. (2026-11-28)
- **breaking** LANG.CONTRACT.REGISTRY — The inferred contract of `n COLLECT` with the count written right before it is fixed: `[ 2 COLLECT ] CONTRACT 'inputs' GET` was `'variable'` and is `2`. A count computed by the body stays `'variable'`. (2026-11-28)
- **compatible** LANG.CONTRACT.TYPES — A typed body may call an untyped User Word, whose body is walked with the types it is given; `COLLECT` after a count written right before it keeps each value's type, so `[ 'p' 'q' ] P Q 2 COLLECT RECORD` types each field; and the type rules now cover `ORDER`, `GET` at an `[int]` of positions, `FLATTEN`, `DEPTH`, `UPPER`, `LOWER`, `TRIM`, `STR`, `FORMAT`, `CHARS`, `JOIN`, `TOKENIZE`, `SEARCH`, `REPLACE` and `NIL?`. A body that was refused for calling these may now be verified; no program's answer changes. (2026-11-28)

## 1.0.0-beta.8

- **breaking** LANG.CONTRACT.TYPES — A signature may write a Record type, `{name:T …}`: a Record whose keys are exactly the Strings named, in that order, each holding a value of its type. A table is a Record of Vector columns. The type rules now cover `RECORD`, `PUT`, `KEYS`, `VALUES`, `HAS?`, `WITHOUT` and `MERGE`, and `GET`, `PUT`, `HAS?` and `WITHOUT` on a typed Record take their key written right there, so the field is known before anything runs; arithmetic reaches each field. `#:contract SUBTOTALS {price:[int] qty:[int]} -> [int]` over `[ 'T' BIND T 'price' GET T 'qty' GET MUL ]` was `error:contractViolation` (a malformed signature) and is verified, and `[ 'price' 'qty' ] [ [ 120 80 ] [ 2 1 ] ] RECORD SUBTOTALS` is `[ 240 80 ]`; with the keys in another order it is `error:typeViolation`. Programs without a Record type are unchanged. (2026-11-28)
- **compatible** Presentation Profile — A sheet cell whose value is a table (a Record of Vector columns of one length) shows its columns and row count, and the formula bar lays it out as a table; a Record with String keys is offered its Record type. No program's answer changes. (2026-11-28)

## 1.0.0-beta.7

- **breaking** LANG.DICTIONARY.MUTATION — `DEF` of a User Word that other User Words still call replaces it when the new body has the same stack effect as the old one, the inputs and outputs `CONTRACT` infers, both fixed; its callers call the new body from then on, so a value other definitions read can be edited in place, as a cell is in a spreadsheet. A redefinition that changes the stack effect, or whose effect cannot be inferred, is still `error:definitionConflict`. `[ 120 ] 'PRICE' DEF [ PRICE 3 MUL ] 'TOTAL' DEF [ 150 ] 'PRICE' DEF TOTAL` was `error:definitionConflict` and is `450`; `[ 2 3 ] 'PRICE' DEF` in its place is still refused. The new body is held to LANG.DICTIONARY.ACYCLIC, so `[ TOTAL ] 'PRICE' DEF` is `error:selfReferentialDefinition`. (2026-11-28)
- **compatible** Presentation Profile — The Dictionary surface's User sheet can show its Words as a sheet of named cells: name, formula (the body), the value a Word that takes nothing leaves, and its type, with the narrowest type the value fits offered as a `#:contract` line. Editing a cell is a `DEF`. No program's answer changes. (2026-11-28)
- **compatible** Presentation Profile — The User sheet is a grid of cells addressed `A1`, `B2`, … with a formula bar: a formula typed into an empty cell is a `DEF` of the cell's address or the name given, renaming a cell is `DEF` then `DEL`, and cells can be moved. Where each cell stands and which view is shown are saved with the session and are not dictionary state. No program's answer changes. (2026-11-28)
- **compatible** LANG.CONTRACT.TYPES — In a session that keeps its dictionary from run to run, a typed body may call a typed Word the dictionary already holds, as it may call one its own source declares: with `#:contract PRICE -> [int]` defined in an earlier run, `#:contract TOTAL -> [int]` over `[ PRICE 3 MUL ]` is verified where it was `error:contractViolation`. (2026-11-28)

## 1.0.0-beta.6

- **breaking** LANG.CONTRACT.TYPES — A `#:contract` line may write a signature after the Word's name, and a Word with one is typed: `#:contract SUMSQ [int] -> int`. A type promises a range, never a precision, so erasing every signature answers the same values unless the typed program stopped. A value outside a typed Word's input or output type is `error:typeViolation`, a new error category; a body the type rules cannot fit is `error:contractViolation` before anything runs. A line such as `#:contract ID int -> int` was malformed (`error:contractViolation`) and now declares a type: with `[ 0 ADD ] 'ID' DEF`, `5 ID` was `error:contractViolation` and is `5`, and `1/2 ID` is `error:typeViolation`. Programs without a signature are unchanged. (2026-11-28)
- **editorial** LANG.CONTRACT.TYPES — The clause states what a signature lets an implementation do: run a typed body on machine words, a `MAP` feeding a `FOLD` or `SCAN` as one walk, answering and charging as the written Words do. A value that outgrows a machine word inside the body is still checked only where the Word returns. No program's answer changes. (2026-11-28)

## 1.0.0-beta.5

- **breaking** LANG.VALUES.TRUTH — `SELECT` answers NIL again when its truth is UNKNOWN, as it did in 1.0.0-beta.3: 1.0.0-beta.4's alignment with the sister language Arare is withdrawn. `'yes' 'no' NIL SELECT` was `'no'` and is `NIL`; `[ 'big' 'big' ] [ 'small' 'small' ] [ TRUE NIL ] SELECT` was `[ 'big' 'small' ]` and is `[ 'big' NIL ]`. (2026-11-27)
- **breaking** LANG.VALUES.ORDER — `SUM` is no longer a Standard Word; the vocabulary returns to its 1.0.0-beta.3 size. `[ 1 NIL 2 ] SUM` was `3` and is `error:unknownWord`, and a program may define its own `SUM` with `DEF` again. (2026-11-27)

## 1.0.0-beta.4

- **breaking** LANG.VALUES.TRUTH — `SELECT` takes its second candidate when its truth is UNKNOWN, as FALSE does, the way SQL's `CASE WHEN` takes ELSE when its condition is UNKNOWN. The sister language Arare branches the same way, so the two differ only in rounding. `'yes' 'no' NIL SELECT` was `NIL` and is `'no'`; `[ 'big' 'big' ] [ 'small' 'small' ] [ TRUE NIL ] SELECT` was `[ 'big' NIL ]` and is `[ 'big' 'small' ]`. The recovery phrase `fallback S S NIL? SELECT` is unchanged, since `NIL?` never answers UNKNOWN. (2026-11-11)
- **breaking** LANG.VALUES.ORDER — `SUM` is a Standard Word: SQL's SUM, the present elements of a Vector added by `ADD`, every NIL skipped, and NIL(domainMiss) when no element is present. It is the sister language Arare's SUM. `[ 1 NIL 2 ] SUM` was `error:unknownWord` and is `3`; a program that defined its own `SUM` with `DEF`, as the phrasebook did, is now refused as `error:protectedWord`. The vocabulary is 78 Words. (2026-11-11)

## 1.0.0-beta.3

- **editorial** Presentation Profile — The Current GUI contract states that Run and Step format the Input surface before reading it, so a bracket glued to other text, `[1 2 3]`, runs in the Playground as `[ 1 2 3 ]` while `ajisai` answers the source error. The Playground already did this; the language does not change. (2026-11-08)
- **editorial** LANG.COLLECTIONS.BUDGET — `CHARS` and `TOKENIZE` are named among the Words that honor the materialization ceiling. Their parts were already a generated collection, which LANG.MACHINE.LIMITS bounds; the implementation now refuses them by that ceiling before cutting, where it used to build every part. (2026-10-22)
- **breaking** LANG.SOURCE.CODE — A block run as code is written (a Vector literal of the code running it, a Vector inside one, or a block naming no Word) or built from data, and a block built from data is refused as `error:nestedDataBlock` while another runs. `[ 1 COLLECT [ 0 0 ] GET EXEC EXEC ] 1 COLLECT [ 0 0 ] GET EXEC EXEC` was `error:resourceLimitExceeded` (`callDepth`) and is `error:nestedDataBlock`. A block that chose its own base case with `SELECT` and printed `3 2 1 0` now prints `3 2` and is refused. Code that runs a block it is given cannot be given a block that does the same: with `[ 'F' BIND 1 F EXEC ] 'APPLY' DEF`, `[ [ 2 ADD ] APPLY ] APPLY` was `3` and is refused; a chain of blocks bound in one frame and run from inside each other is refused at its second link. The error category `nestedDataBlock` is new. (2026-10-15)
- **editorial** LANG.DICTIONARY.ACYCLIC — Termination rests on the dictionary's acyclicity and on LANG.SOURCE.CODE's rule together; the claim that Ajisai is total, false in 1.0.0-beta.2 because a block could run a copy of itself, holds again. `spec/termination.json` states the measure. (2026-10-15)
- **editorial** LANG.MACHINE.LIMITS — The call-depth ceiling no longer names self-application among what reaches it. (2026-10-15)

## 1.0.0-beta.2

Recorded after the fact for the changes made between 2026-10-08 and
2026-10-15. Through that week the specification version stayed
1.0.0-beta.1 while the language changed under it; the entries below state
the net change from 1.0.0-beta.1 as labelled on 2026-10-08. Two designs
were adopted and withdrawn inside the week without reaching a release —
Belnap four-valued truth with a `BOTH` Word (2026-10-10 to 2026-10-12) and
a signed point `-1/0` (2026-10-09 to 2026-10-12) — and are not entries.

- **breaking** LANG.VALUES.EXACT — Division is total over the wheel of fractions. A quotient by zero is a number, and every pair over zero reduces to `1/0` or `0/0`. `1 0 DIV` was `NIL(divisionByZero)` and is `1/0`; `-5 0 DIV` is `1/0`; `0 0 DIV` is `0/0`. The NIL reason `divisionByZero` no longer exists. (2026-10-09, 2026-10-12)
- **breaking** LANG.VALUES.EXACT — `0/0` absorbs every operation, `POW` in either operand included: `2 0/0 POW` is `0/0`. An exponent of `1/0` projects `domainMiss`. (2026-10-10)
- **breaking** LANG.VALUES.ORDER — Neither point over zero has an order. A comparison, `MIN`, `MAX`, `SORT`, `ORDER` or `BSEARCH` that reads one projects `domainMiss`: `0/0 1 LT NIL-REASON` is `'domainMiss'`. (2026-10-12)
- **breaking** LANG.VALUES.ORDER — Strings are ordered by Unicode scalar value, and `SORT`, `ORDER`, `LT`, `GT`, `MIN`, `MAX` accept them. `'abc' 'abd' LT` was `error:nonNumeric` and is `TRUE`. (2026-10-13)
- **breaking** LANG.VALUES.ORDER — `SORT` and `ORDER` set every NIL aside and place it last. `[ 3 NIL 1 ] SORT` was `error:nonNumeric` and is `[ 1/1 3/1 NIL ]`. (2026-10-13)
- **breaking** LANG.VALUES.ORDER — `UNIQUE`, `TALLY` and `GROUP` gather every NIL under one key whatever its reason, as SQL's DISTINCT and GROUP BY gather NULLs. `NIL -1 SQRT 2 COLLECT UNIQUE LENGTH` was `2` (two reasons, two keys) and is `1`. Record keys are grouping keys by the same rule. (2026-10-13)
- **breaking** LANG.VALUES.TRUTH — `RECONCILE` is a new Core Word: what two sources agree on, and `NIL(conflict)` for two different values. `TRUE FALSE RECONCILE NIL-REASON` is `'conflict'`. The NIL reason `conflict` is new. A program that defined its own `RECONCILE` no longer runs. (2026-10-10, 2026-10-12)
- **breaking** LANG.MACHINE.LIMITS — A request past a host ceiling is an ERROR naming the ceiling, never a value. `0 100001 RANGE` under the MCP profile was `NIL(spaceExhausted)` and is `error:resourceLimitExceeded` with `resource: materializedElements`. The NIL reason `spaceExhausted` no longer exists. (2026-10-10)
- **breaking** LANG.AUTHORITY.IDENTITY — `INDEX-OF` and `MEMBER?` are retired and are unknown Words; `spec/retired-words.json` gives the phrase that replaces each. (2026-10-10)
- **breaking** LANG.CONTRACT.REGISTRY — `CONTRACT` answers a Record keyed `inputs` `outputs` `field` only. `[ DIV ] 0 GET CONTRACT 'partiality' GET` was `'projecting'` and projects `notFound`. A `#:contract` directive takes only `inputs=` `outputs=` `field=`; any other term is `contractViolation`. (2026-10-12)
- **compatible** LANG.CONTRACT.FIELD — Every contract names `field`: `closed`, or `leaving` with the calls that leave. `[ 0 DIV ] CONTRACT 'field' GET` is `'leaving'`. (2026-10-09)
- **breaking** LANG.CONTRACT.REGISTRY — `CONTRACT` of a Core Word answers its registered arity with the fixed half included, so a Word with a fixed operand and a variable one no longer reads as wholly variable. (2026-10-15)
- **breaking** LANG.CONTRACT.CHECK — The pre-execution check refuses a literal block written right before `MAP`, `FILTER`, `FOLD` or `SCAN` that cannot leave exactly one value, as running it would. `[ 1 2 ] [ 1 2 ] MAP` passed `check` and is refused by it. (2026-10-15)
- **breaking** LANG.OBSERVATION.PROTOCOL — The agent envelope is `schemaVersion` 5. An error carries `message` and `error { category, resource, word, line, column }`; the diagnosis fields, the execution receipt and the observation digest are gone. (2026-10-12, 2026-10-13)
- **breaking** LANG.MACHINE.LIMITS — The call-depth ceiling is a resource ceiling like the others. Past it a run fails as `resourceLimitExceeded` with `resource: callDepth`, and every limit profile publishes `callDepth`. `[ 1 COLLECT [ 0 0 ] GET EXEC EXEC ] 1 COLLECT [ 0 0 ] GET EXEC EXEC` was `error:recursionLimitExceeded` and is `error:resourceLimitExceeded` naming `callDepth`. The error category `recursionLimitExceeded` no longer exists. (2026-10-15)
- **breaking** LANG.CONTRACT.REGISTRY — `CONTRACT` names a Word by a String, as `DEF`, `BIND` and `DEL` do, as well as by a Symbol. `'INC' CONTRACT` was `error:notASymbol` and is the Word's contract Record; a String that names no Word projects `notFound`. The projection condition is renamed `nameNamesNoWord`. (2026-10-15)
- **editorial** LANG.DICTIONARY.MUTATION — `DIGEST` of a String is the digest of the text even when the text spells a Word's name, and the specification now says so: `'INC' DIGEST` is the text's digest, and `[ INC ] 0 GET DIGEST` is the Word's identity. No answer changes. (2026-10-15)
- **compatible** LANG.MACHINE.LIMITS — A cost axis may say `valueDependent: "algebraicTerms"`: its charge also grows with the term count of an algebraic operand, which the class, counted in elements, cannot see. Twenty-seven Words carry it, set by measurement. `MUL` is `const` on the numeric axis, and two 16-term operands charge 262,144 numericWork where two rationals charge 1. (2026-10-15)
- **compatible** LANG.OBSERVATION.PROTOCOL — `resourceUsage.algebraicTerms` reports the largest term count any result of the run reached, when one was an irrational: `2 SQRT 3 SQRT ADD` reports 2. (2026-10-15)
- **compatible** LANG.OBSERVATION.PROTOCOL — The agent envelope carries `specificationVersion`, read from `spec/version-lock.json`. (2026-10-15)
- **compatible** LANG.COLLECTIONS.LIFT — Every Word declares the key and leaf domains it reads in `stack.domains`; no answer changes. (2026-10-15)

## 1.0.0-beta.1

The first beta, labelled on 2026-10-08. Changes before it are in git
history.

- **breaking** LANG.AUTHORITY.SOURCES — The specification and the implementation both begin beta at 1.0.0-beta.1.
