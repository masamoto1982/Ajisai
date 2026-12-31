// What Rikyu Builder asks of the language its formulas are written in
// (src/rikyu-builder/SPECIFICATION.md). Rikyu Builder keeps everything a sheet is —
// its shapes' names, the order they are worked out in, circular references,
// labels, and how a value is written — the same whatever the language; a
// guest language answers the four things only it can, and its values cross
// in one form every language shares.
//
// Nothing here knows any one language. A guest is handed to Rikyu Builder from
// outside (`src/guests/ajisai/ajisai-guest.ts` for Ajisai).

/**
 * A value in the form every guest language shares. A number held exactly
 * crosses as its numerator and denominator (a denominator of 0 is one of
 * the two points over zero); an exact irrational as its sign, its decimal
 * exponent (`⌊log10 |x|⌋`, null when too small to find) and its leading
 * digits cut, not rounded; a binary float as itself.
 *
 * A value a guest made may carry `own`, its lossless form in that guest
 * (handed back untouched when a formula reads it) and `exact`, how that
 * guest writes it exactly. A guest may work either out only when it is
 * read, and may keep a large value on its side, so that handed back it
 * crosses as the guest's own and not as this form read afresh (Ajisai does).
 */
export type GuestValue = GuestData & {
    readonly own?: string;
    readonly exact?: string;
};

export type GuestData =
    /**
     * An exact number `n / d` in lowest terms, `d` not negative: Rikyu
     * Builder writes a number whose denominator passes 10^20 rounded at
     * once, without reducing it (`showRational`), so every guest and every
     * reader of typed or saved text gives it reduced. `1/0` and `0/0` are
     * the two points over zero.
     */
    | { readonly t: 'num'; readonly n: string; readonly d: string }
    | { readonly t: 'real'; readonly sign: '' | '-'; readonly exponent: number | null; readonly digits: string }
    | { readonly t: 'float'; readonly v: number }
    | { readonly t: 'str'; readonly v: string }
    | { readonly t: 'bool'; readonly v: boolean }
    | { readonly t: 'nil' }
    | { readonly t: 'sym'; readonly v: string }
    | { readonly t: 'list'; readonly items: readonly GuestValue[] }
    | { readonly t: 'record'; readonly entries: readonly (readonly [GuestValue, GuestValue])[] };

/** What a guest answers when it cannot do what was asked. */
export interface GuestError {
    readonly error: string;
}

/** What a formula refers to. */
export interface FormulaRead {
    /** Each name it writes that the language does not itself define, nor the formula itself, as written. */
    readonly names: readonly string[];
    /**
     * Each name the formula defines for itself (Ajisai's `'N' BIND`, Lua's
     * `local n`), as written: its own wherever it stands, never a shape's,
     * even when a shape has the name.
     */
    readonly bound?: readonly string[];
    /** Whether it is plain words rather than code (`Unit price`). */
    readonly plain: boolean;
}

export interface GuestLanguage {
    /** The language's name, as a message names it. */
    readonly name: string;
    /** The names `text` refers to, or why it cannot be read. */
    read(text: string): FormulaRead | GuestError;
    /**
     * The one value `text` works out to, apart from any session, given the
     * value of each name it refers to (by the name as written). Given
     * `random` (only a state's Next value is), a language with a random
     * function of its own (Lua's `math.random`) draws from it, a number
     * from 0 up to 1 each call, so the same seed gives the same numbers.
     */
    evaluate(text: string, values: Readonly<Record<string, GuestValue>>, random?: () => number): GuestValue | GuestError;
    /**
     * `text` with each reference `replacements` names written as it says:
     * a key is a reference as `read` reports it (`price`, `Sheet1.price`),
     * upper-cased, and its value the whole reference to write instead
     * (`cost`, `Sheet1.cost`); quoted text left alone. Rikyu Builder decides
     * which references a rename reaches (a shape's name is its sheet's
     * own), the language only finds them.
     */
    rename(text: string, replacements: ReadonlyMap<string, string>): string;
    /** Whether `name` already means something in the language, so no shape may take it. */
    reserved(name: string): boolean;
    /**
     * Whether the language tells names apart by case (Lua's and Scheme's
     * do): then a name is the workbook's own value (`RANDOM`, `TRIGGER`)
     * only when spelled exactly so, and `random` stays the language's own.
     * Ajisai's names ignore case, as its Words do (R-3).
     */
    readonly caseSensitive?: boolean;
    /**
     * The words a formula may call, as the language spells them, offered
     * while a formula is typed: its own words and functions, the common
     * functions, and what the workbook's shared code defines.
     */
    words?(): readonly string[];
    /**
     * What the shared code says of the word `name`, shown beside it as it is
     * offered (W-06): the comment written just above its definition, else
     * the names of what it is given, in order; undefined when nothing.
     */
    describe?(name: string): string | undefined;
    /**
     * How the language writes a List, a Record, NIL and the truth values,
     * for writing a value into a formula (Rikyu Builder's own when not given).
     * A shape shows its value in Rikyu Builder's notation whatever the language.
     */
    readonly notation?: Notation;
    /** Formulas offered as examples where one is typed, written in the language (Ajisai's when not given). */
    readonly examples?: GuestExamples;
    /** The notice owed to the language's makers, shown where the language is chosen, and where to read their licenses. */
    readonly credit?: { readonly text: string; readonly href: string };
    /**
     * Sets the workbook's shared code, definitions every formula may use
     * and which read no shape, kept with the workbook so it works out the
     * same wherever it is opened (Lua's functions, Ajisai's Words).
     * Why it cannot be read, or null.
     */
    setLibrary?(code: string): string | null;
    /**
     * A mistake in shared code that reads and is set, but that a formula
     * would meet on calling the Word it is in: a word the language does not
     * know (W-03). Said when the code is applied, with its line, or null.
     */
    checkLibrary?(code: string): string | null;
    /**
     * A function of the shared code (a Word, in Ajisai) named `name` that
     * works out `body`, a formula whose every reference is one of `params`,
     * each then a parameter, in that order (W-04): the code that defines it,
     * and how a formula calls it with the references `args` written in the
     * same order. Absent where the language offers no such definition.
     */
    wordOf?(body: string, name: string, params: readonly string[]): { readonly code: string; readonly call: (args: readonly string[]) => string };
    /**
     * Ready-made chart code (Add chart code, on a sheet's back): NICE-STEP,
     * BAR-CHART, LINE-CHART and METER written in the language, added to
     * the shared code for the workbook's owner to change, with the names it
     * defines and whether shared code already defines one, so none is
     * defined twice.
     */
    readonly chartCode?: ChartCode;
}

/** The examples a panel shows where a formula is typed, each as the language writes it. */
export interface GuestExamples {
    /** Whether `name`'s value is above `n` (`price > 100`). */
    above(name: string, n: number): string;
    /** Whether the checkbox `name` is ticked (`done`). */
    ticked(name: string): string;
    /** `name`'s value and `n` more (`count + 1`). */
    plus(name: string, n: number): string;
    /** Shared code defining a table of values and a function. */
    readonly sharedCode: string;
    /** The language's own random function, which a state's Next value may call as well as RANDOM, if it has one. */
    readonly random?: string;
}

export interface ChartCode {
    readonly code: string;
    readonly names: readonly string[];
    /** The names of `names` that `library` already defines. */
    definedIn(library: string): readonly string[];
}

/** How a notation writes what is not a number or text: Rikyu Builder's, in which shapes show values, or a language's, in which formulas write them. */
export interface Notation {
    readonly nil: string;
    readonly true: string;
    readonly false: string;
    /** A List of the elements, each already written. */
    list(items: readonly string[]): string;
    /** A Record of the entries, each key and value already written (a String key as its bare text when `bareKey` says it can be). */
    record(entries: readonly (readonly [string, string])[]): string;
    /** A String inside a List or Record. */
    quote(text: string): string;
    /** Whether a String key may be written bare. */
    bareKey(text: string): boolean;
}

/** The languages a workbook may be written in, one per workbook. */
export interface GuestCatalog {
    /** Their names, as each guest gives its own; the first is a new workbook's. */
    readonly names: readonly string[];
    /** The language of that name, started if it was not. */
    load(name: string): Promise<GuestLanguage>;
}

export const isGuestError = (value: unknown): value is GuestError =>
    value !== null && typeof value === 'object' && typeof (value as { error?: unknown }).error === 'string';
