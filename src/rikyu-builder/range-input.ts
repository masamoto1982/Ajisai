// Rikyu Builder: sliders and knobs.
//
// A slider and a knob are one input drawn two ways: a number within a
// range, set by a drag. Its range is a formula, `[min max]` or
// `[min max step]` (step 1 when left out; 0 to 100 when the formula is
// empty). What the shape keeps is not the number but how many steps it
// stands above the least (its notch), so its value is always
// `min + notch × step`: worked out exactly from exact bounds (a step of
// 1/100 never drifts), in floating point from a float among them.

import type { GuestValue } from './guest-language';

/** The range a slider or a knob takes when its formula is empty. */
export const DEFAULT_RANGE = { min: 0, max: 100, step: 1 } as const;
/** The most steps a range may hold: more could not be told apart by a drag. */
export const MAX_STEPS = 1_000_000;

interface Fraction {
    readonly n: bigint;
    readonly d: bigint;
}

/** A range read: its least value, its step, and how many steps it holds above the least. */
export type Range =
    | { readonly exact: true; readonly min: Fraction; readonly step: Fraction; readonly steps: number }
    | {
        readonly exact: false;
        readonly min: number;
        readonly step: number;
        readonly steps: number;
        /** The least value and the step as the decimals they were written as, when each is a short one: the values are worked out from these. */
        readonly decimal?: { readonly min: Fraction; readonly step: Fraction };
    };

const gcd = (a: bigint, b: bigint): bigint => {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) [x, y] = [y, x % y];
    return x;
};

const reduced = (n: bigint, d: bigint): Fraction => {
    const sign = d < 0n ? -1n : 1n;
    const g = gcd(n, d) || 1n;
    return { n: (sign * n) / g, d: (sign * d) / g };
};

/**
 * A float as the decimal it is written as at its shortest (`0.7` is 7/10,
 * not the binary fraction a hair above it), when that decimal has at most
 * 12 significant digits; null otherwise (1/3 as a float has 16, and is
 * worked out in floating point, so that 3 steps of it still reach 1).
 */
export const decimalOf = (v: number): Fraction | null => {
    const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/u.exec(String(v));
    if (!m) return null;
    const digits = (m[2]! + (m[3] ?? '')).replace(/^0+/u, '');
    if (digits.replace(/0+$/u, '').length > 12) return null;
    const e = Number(m[4] ?? 0) - (m[3]?.length ?? 0);
    if (Math.abs(e) > 15) return null;
    const n = BigInt(m[1]! + (digits || '0'));
    return e < 0 ? reduced(n, 10n ** BigInt(-e)) : reduced(n * 10n ** BigInt(e), 1n);
};

/** A range of exact bounds and step: its least value, its step (1 when none) and its count of whole steps, or why there is none. */
const exactRange = (min: Fraction, max: Fraction, step: Fraction | undefined): { min: Fraction; step: Fraction; steps: number } | { problem: string } => {
    const by = step ?? { n: 1n, d: 1n };
    if (by.n <= 0n) return { problem: 'The step must be more than 0' };
    if (max.n * min.d < min.n * max.d) return { problem: 'The greatest value must not be less than the least' };
    // How many whole steps fit between the two: ((max - min) / step), rounded down.
    const span = reduced(max.n * min.d - min.n * max.d, max.d * min.d);
    const steps = (span.n * by.d) / (span.d * by.n);
    if (steps > BigInt(MAX_STEPS)) return { problem: `The range holds more than ${MAX_STEPS.toLocaleString('en')} steps: take a larger step` };
    return { min, step: by, steps: Number(steps) };
};

/** `min + k × step`, exactly. */
const exactAt = (min: Fraction, step: Fraction, k: number): Fraction => reduced(min.n * step.d + BigInt(k) * step.n * min.d, min.d * step.d);

const PROBLEM = 'The range must be a List of numbers: [min max] or [min max step]';

/**
 * What the range formula's `result` gives a slider or a knob, or why it
 * gives none; no result at all (an empty formula) is 0 to 100 by 1.
 */
export const readRange = (result?: { readonly value?: GuestValue; readonly error?: string }): Range | { problem: string } => {
    if (!result) return { exact: true, min: { n: 0n, d: 1n }, step: { n: 1n, d: 1n }, steps: DEFAULT_RANGE.max };
    if (result.error !== undefined) return { problem: `The range formula has an error: ${result.error}` };
    const value = result.value;
    if (value?.t !== 'list' || value.items.length < 2 || value.items.length > 3) return { problem: PROBLEM };
    const items = value.items;
    if (!items.every((item) => item.t === 'num' || item.t === 'float')) return { problem: PROBLEM };
    const exact = items.every((item) => item.t === 'num');
    if (exact) {
        const [min, max, step] = items.map((item) => item.t === 'num' ? reduced(BigInt(item.n), BigInt(item.d)) : { n: 0n, d: 1n }) as Fraction[];
        const range = exactRange(min!, max!, step);
        return 'problem' in range ? range : { exact: true, ...range };
    }
    // Floats written as short decimals are counted and stepped as those
    // decimals, and each value made a float once, at the end: 0.01 seventy
    // times is 0.7, as written, not the float a hair above it.
    const decimals = items.map((item) => item.t === 'num' ? reduced(BigInt(item.n), BigInt(item.d)) : item.t === 'float' && Number.isFinite(item.v) ? decimalOf(item.v) : null);
    if (decimals.every((each) => each !== null)) {
        const [min, max, step] = decimals as Fraction[];
        const range = exactRange(min!, max!, step);
        if ('problem' in range) return range;
        const float = (each: Fraction): number => Number(each.n) / Number(each.d);
        return { exact: false, min: float(range.min), step: float(range.step), steps: range.steps, decimal: { min: range.min, step: range.step } };
    }
    const [min, max, step = 1] = items.map((item) => item.t === 'float' ? item.v : Number(item.t === 'num' ? Number(item.n) / Number(item.d) : NaN));
    if (![min, max, step].every(Number.isFinite)) return { problem: PROBLEM };
    if (step <= 0) return { problem: 'The step must be more than 0' };
    if (max! < min!) return { problem: 'The greatest value must not be less than the least' };
    // A step that lands on the greatest value counts, though floating point falls a hair short of it.
    const steps = Math.floor((max! - min!) / step + 1e-9);
    if (steps > MAX_STEPS) return { problem: `The range holds more than ${MAX_STEPS.toLocaleString('en')} steps: take a larger step` };
    return { exact: false, min: min!, step, steps };
};

/** `notch` kept within the range: from 0 to its steps, a whole number. */
export const clampNotch = (range: Range, notch: number): number =>
    Math.min(Math.max(0, Math.round(Number.isFinite(notch) ? notch : 0)), range.steps);

/** The value at `notch`: `min + notch × step`, the notch kept within the range. */
export const rangeValue = (range: Range, notch: number): GuestValue => {
    const k = clampNotch(range, notch);
    if (!range.exact) {
        if (!range.decimal) return { t: 'float', v: range.min + k * range.step };
        const value = exactAt(range.decimal.min, range.decimal.step, k);
        // Two whole numbers a float holds exactly divide to the float nearest their quotient.
        const safe = (n: bigint): boolean => (n < 0n ? -n : n) <= BigInt(Number.MAX_SAFE_INTEGER);
        if (safe(value.n) && safe(value.d)) return { t: 'float', v: Number(value.n) / Number(value.d) };
        return { t: 'float', v: range.min + k * range.step };
    }
    const value = exactAt(range.min, range.step, k);
    return { t: 'num', n: String(value.n), d: String(value.d) };
};

/** The notch nearest `fraction` of the way from the least value (0) to the greatest (1). */
export const notchAt = (range: Range, fraction: number): number => clampNotch(range, fraction * range.steps);

/** How far `notch` stands from the least value (0) to the greatest (1); 0 for a range of one value. */
export const fractionOf = (range: Range, notch: number): number => range.steps === 0 ? 0 : clampNotch(range, notch) / range.steps;

/** The notch a whole number `value` stands at in the empty formula's range (0 to 100), or 0: what a value made a slider keeps. */
export const defaultNotch = (value: GuestValue | null): number => {
    if (value?.t !== 'num' || value.d !== '1') return 0;
    const n = Number(value.n);
    return Number.isSafeInteger(n) && n >= DEFAULT_RANGE.min && n <= DEFAULT_RANGE.max ? n - DEFAULT_RANGE.min : 0;
};

/** The step of `range`, as a value. */
export const rangeStep = (range: Range): GuestValue =>
    range.exact ? { t: 'num', n: String(range.step.n), d: String(range.step.d) } : { t: 'float', v: range.step };

// ── XY pads ─────────────────────────────────────────────────────────────────
// An XY pad is two ranges at right angles: across (x) and up (y), each kept
// as a notch. Its range formula gives both one range, `[0 1 0.01]`, or each
// its own, `[[20 8000 10] [0 1 0.01]]`. Its value is a Record
// `{x, y, held}`, `held` TRUE while it is pressed, as a keys shape's value
// says which keys are held.

/** An XY pad's two ranges. */
export interface PadRange {
    readonly x: Range;
    readonly y: Range;
}

/** What the range formula's `result` gives an XY pad, or why it gives none; no result at all is 0 to 100 by 1 both ways. */
export const readPadRange = (result?: { readonly value?: GuestValue; readonly error?: string }): PadRange | { problem: string } => {
    const items = result?.value?.t === 'list' ? result.value.items : [];
    if (items.length === 2 && items.every((item) => item.t === 'list')) {
        const x = readRange({ value: items[0]! });
        const y = readRange({ value: items[1]! });
        if ('problem' in x) return { problem: `Across: ${x.problem}` };
        if ('problem' in y) return { problem: `Up: ${y.problem}` };
        return { x, y };
    }
    const both = readRange(result);
    if ('problem' in both) return { problem: `${both.problem}, or a List of two such Lists, across and up` };
    return { x: both, y: both };
};

const key = (name: string): GuestValue => ({ t: 'str', v: name });

/** An XY pad's value: `{x, y, held}`, each notch kept within its range. */
export const padValue = (range: PadRange, x: number, y: number, held: boolean): GuestValue => ({
    t: 'record',
    entries: [[key('x'), rangeValue(range.x, x)], [key('y'), rangeValue(range.y, y)], [key('held'), { t: 'bool', v: held }]]
});
