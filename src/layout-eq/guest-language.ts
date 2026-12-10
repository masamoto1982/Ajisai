// What Layout Eq asks of the language its formulas are written in
// (spec/gui-semantics.md, Sheet). Layout Eq keeps everything a sheet is —
// its shapes' names, the order they are worked out in, circular references,
// labels, and how a value is written — the same whatever the language; a
// guest language answers the four things only it can, and its values cross
// in one form every language shares.
//
// Nothing here knows any one language. A guest is handed to Layout Eq from
// outside (`src/gui/ajisai-guest.ts` for Ajisai).

/**
 * A value in the form every guest language shares. A number held exactly
 * crosses as its numerator and denominator (a denominator of 0 is one of
 * the two points over zero); an exact irrational as its sign, its decimal
 * exponent (`⌊log10 |x|⌋`, null when too small to find) and its leading
 * digits cut, not rounded; a binary float as itself.
 *
 * A value a guest made may carry `own`, its lossless form in that guest
 * (handed back untouched when a formula reads it), `exact`, how that guest
 * writes it exactly, and `scale`, the digits after the point its declared
 * type writes its numbers with.
 */
export type GuestValue = GuestData & {
    readonly own?: string;
    readonly exact?: string;
    readonly scale?: number;
};

export type GuestData =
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
    /** Each name it writes that the language does not itself define, as written. */
    readonly names: readonly string[];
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
     * value of each name it refers to (by the name as written).
     */
    evaluate(text: string, values: Readonly<Record<string, GuestValue>>): GuestValue | GuestError;
    /** `text` with the name `from` written `to` (and, in `Sheet1.from`, that part), quoted text left alone. */
    rename(text: string, from: string, to: string): string;
    /** Whether `name` already means something in the language, so no shape may take it. */
    reserved(name: string): boolean;
}

export const isGuestError = (value: unknown): value is GuestError =>
    value !== null && typeof value === 'object' && typeof (value as { error?: unknown }).error === 'string';
