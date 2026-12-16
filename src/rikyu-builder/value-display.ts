// How Rikyu Builder writes a shape's value (spec/gui-semantics.md, Sheet), the
// same whatever language worked it out. The text is either exactly the
// value or starts with `≈`: a number whose denominator has no prime factor
// but 2 and 5 is written as its decimal in full while that takes at most
// fifteen significant digits, and every other number is rounded to ten, a
// tie away from zero (`1/3` is `≈0.3333333333`), or to fewer where the shape
// is too narrow for ten. A binary float is written as its language writes
// it, the shortest decimal that reads back as that float, while that takes
// at most fifteen significant digits; else rounded to fifteen and marked
// (`≈518.4` for 518.4000000000001). Lists, records, NIL and truth values
// are written in the notation of the language the formulas are in. Nothing
// here is part of the value: what a formula reads is the value itself.

import type { GuestValue, Notation } from './guest-language';
import { timeText } from './time-values';

const SIGNIFICANT = 10;
const EXACT_DIGITS = 15;
const MIN_EXPONENT = -6;
const MAX_EXPONENT = 14;
/** How far below one a number's first digit is looked for before it is written `≈0`. */
const SMALLEST_EXPONENT = -400;

const abs = (n: bigint): bigint => (n < 0n ? -n : n);
const pow10 = (k: number): bigint => 10n ** BigInt(k);

/** Whether `n / d` ≥ 10^e, for positive `n` and `d`. */
const atLeast = (n: bigint, d: bigint, e: number): boolean =>
    e >= 0 ? n >= d * pow10(e) : n * pow10(-e) >= d;

/** `⌊log10 (n / d)⌋` for positive `n` and `d`, or null below the smallest exponent looked at. */
const exponentOf = (n: bigint, d: bigint): number | null => {
    let e = n.toString().length - d.toString().length;
    while (!atLeast(n, d, e)) e -= 1;
    while (atLeast(n, d, e + 1)) e += 1;
    return e < SMALLEST_EXPONENT ? null : e;
};

/** The first `count` digits of `n / d` (positive) whose exponent is `e`, cut. */
const leadingDigits = (n: bigint, d: bigint, e: number, count: number): string => {
    const shift = count - 1 - e;
    const cut = shift >= 0 ? (n * pow10(shift)) / d : n / (d * pow10(-shift));
    return cut.toString();
};

const trimZeros = (text: string): string =>
    text.includes('.') ? text.replace(/0+$/u, '').replace(/\.$/u, '') : text;

/** `n / 10^places` in decimal, at least one digit before the point. */
const spell = (n: bigint, places: number): string => {
    const digits = n.toString().padStart(places + 1, '0');
    return places === 0 ? digits : `${digits.slice(0, -places)}.${digits.slice(-places)}`;
};

/** The first `count` of `digits` as a number, rounded by the digit after it (away from zero). */
const roundDigits = (digits: string, count: number): bigint => {
    const kept = BigInt(digits.slice(0, count).padEnd(count, '0') || '0');
    return Number(digits[count] ?? '0') >= 5 ? kept + 1n : kept;
};

/**
 * A number given by its sign, exponent and leading digits (at least
 * seventeen, cut), rounded and marked: ten significant digits, fixed while
 * the exponent is from -6 to 14, else scientific (`≈1.2676506e30`).
 */
const approximate = (sign: string, exponent: number | null, digits: string, significant = SIGNIFICANT): string => {
    if (exponent === null) return '≈0';
    if (exponent >= MIN_EXPONENT && exponent <= MAX_EXPONENT) {
        const places = Math.max(0, significant - 1 - exponent);
        const kept = roundDigits(digits, exponent + 1 + places);
        return `≈${sign}${trimZeros(spell(kept, places))}`;
    }
    let mantissa = roundDigits(digits, significant);
    let e = exponent;
    if (mantissa >= pow10(significant)) {
        mantissa /= 10n;
        e += 1;
    }
    return `≈${sign}${trimZeros(spell(mantissa, significant - 1))}e${e}`;
};

const strip = (n: bigint, factor: bigint): [number, bigint] => {
    let count = 0;
    let rest = n;
    while (rest % factor === 0n) {
        rest /= factor;
        count += 1;
    }
    return [count, rest];
};

/** `n / d`'s decimal in full, when `d` has no prime factor but 2 and 5. */
const decimalSpelling = (n: bigint, d: bigint): string | null => {
    const [twos, afterTwos] = strip(d, 2n);
    const [fives, rest] = strip(afterTwos, 5n);
    if (rest !== 1n) return null;
    const places = Math.max(twos, fives);
    const scaled = (abs(n) * pow10(places)) / d;
    return `${n < 0n ? '-' : ''}${trimZeros(spell(scaled, places))}`;
};

const significantDigits = (text: string): number => text.replace(/[^0-9]/gu, '').replace(/^0+/u, '').length;

const gcd = (a: bigint, b: bigint): bigint => {
    let [x, y] = [abs(a), abs(b)];
    while (y !== 0n) [x, y] = [y, x % y];
    return x;
};

/** A number `n / d` as Rikyu Builder writes it, an approximation to `significant` digits. */
export const showRational = (numerator: bigint, denominator: bigint, significant = SIGNIFICANT): string => {
    if (denominator === 0n) return `${numerator === 0n ? 0 : 1}/0`;
    const divisor = gcd(numerator, denominator);
    const sign = numerator < 0n !== denominator < 0n ? -1n : 1n;
    const n = (abs(numerator) / divisor) * sign;
    const d = abs(denominator) / divisor;
    if (n === 0n) return '0';
    const exponent = exponentOf(abs(n), d);
    const exact = decimalSpelling(n, d);
    if (exact !== null && significantDigits(exact) <= EXACT_DIGITS
        && exponent !== null && exponent >= MIN_EXPONENT && exponent <= MAX_EXPONENT) {
        return exact;
    }
    return approximate(n < 0n ? '-' : '', exponent, exponent === null ? '' : leadingDigits(abs(n), d, exponent, 17), significant);
};

/** A decimal numeral (`518.4`, `1e+21`, `-2.5e-7`) as the rational it names. */
const rationalOfDecimal = (text: string): [bigint, bigint] => {
    const [mantissa = '0', power = '0'] = text.toLowerCase().split('e');
    const [whole = '0', part = ''] = mantissa.split('.');
    const n = BigInt(`${whole}${part}`.replace(/^(-?)$/u, '$10'));
    const e = Number(power) - part.length;
    return e >= 0 ? [n * pow10(e), 1n] : [n, pow10(-e)];
};

const FLOAT_DIGITS = 15;

/**
 * A finite float as Rikyu Builder writes it: the shortest decimal that reads
 * back as it, while that has at most fifteen significant digits; any other
 * float is rounded as a number that is no decimal is, and marked.
 */
const showFloat = (v: number, significant: number): string => {
    const [n, d] = Number(v.toPrecision(FLOAT_DIGITS)) === v ? rationalOfDecimal(String(v)) : rationalOfFloat(v);
    return showRational(n, d, significant);
};

/** The exact rational a binary float is; NaN is `0/0` and either infinity `1/0`. */
export const rationalOfFloat = (v: number): [bigint, bigint] => {
    if (Number.isNaN(v)) return [0n, 0n];
    if (!Number.isFinite(v)) return [1n, 0n];
    if (v === 0) return [0n, 1n];
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, v);
    const bits = view.getBigUint64(0);
    const negative = bits >> 63n === 1n;
    const biased = Number((bits >> 52n) & 0x7ffn);
    const fraction = bits & ((1n << 52n) - 1n);
    const [mantissa, exponent] = biased === 0 ? [fraction, -1074] : [fraction | (1n << 52n), biased - 1075];
    const signed = negative ? -mantissa : mantissa;
    if (exponent >= 0) return [signed << BigInt(exponent), 1n];
    // In lowest terms: the denominator is a power of two.
    let [n, shift] = [signed, -exponent];
    while (shift > 0 && (n & 1n) === 0n) {
        n >>= 1n;
        shift -= 1;
    }
    return [n, 1n << BigInt(shift)];
};

/** `n / d` with `scale` digits after the point, when `d` divides 10^scale. */
const scaled = (n: bigint, d: bigint, scale: number): string | null => {
    const unit = pow10(scale);
    if (d === 0n || unit % abs(d) !== 0n) return null;
    const value = (n * (unit / abs(d))) * (d < 0n ? -1n : 1n);
    return `${value < 0n ? '-' : ''}${spell(abs(value), scale)}`;
};

const showNumber = (value: GuestValue, scale: number | undefined, significant: number): string | null => {
    switch (value.t) {
        case 'num': {
            const [n, d] = [BigInt(value.n), BigInt(value.d)];
            return (scale === undefined ? null : scaled(n, d, scale)) ?? showRational(n, d, significant);
        }
        case 'float': {
            const [n, d] = rationalOfFloat(value.v);
            if (scale !== undefined) {
                const fixed = scaled(n, d, scale);
                if (fixed !== null) return fixed;
            }
            return Number.isFinite(value.v) ? showFloat(value.v, significant) : showRational(n, d, significant);
        }
        case 'real':
            return approximate(value.sign, value.exponent, value.digits, significant);
        default:
            return null;
    }
};

/**
 * Rikyu Builder's own notation, in which every shape shows its value whatever
 * language its formulas are in: `[ 1 2 ]`, `{ key: value }`, NIL, TRUE.
 * It is also how Ajisai writes a value, so what a shape shows can be
 * written back into an Ajisai formula as it stands.
 */
export const LAYOUT_EQ_NOTATION: Notation = {
    nil: 'NIL',
    true: 'TRUE',
    false: 'FALSE',
    // The brackets stay with their first and last elements, so a narrow shape breaks a List between elements only.
    list: (items) => (items.length === 0 ? '[ ]' : `[\u00a0${items.join(' ')}\u00a0]`),
    record: (entries) => (entries.length === 0 ? '{ }' : `{\u00a0${entries.map(([key, item]) => `${key}: ${item}`).join(' ')}\u00a0}`),
    quote: (text) => `'${text}'`,
    bareKey: (text) => /^[^\s'[\]{}:.#][^\s'[\]{}:#]*$/u.test(text)
};

/** Ajisai's notation for writing a value into a formula: Rikyu Builder's own. */
export const AJISAI_NOTATION: Notation = LAYOUT_EQ_NOTATION;

/** How a value is written: its notation, and the most significant digits an approximation may have. */
export interface ShowOptions {
    readonly notation?: Notation;
    readonly significant?: number;
}

/** A value inside a List or Record: a String in quotes, as a program writes it. */
const showInside = (value: GuestValue, scale: number | undefined, options: ShowOptions): string =>
    value.t === 'str' ? (options.notation ?? LAYOUT_EQ_NOTATION).quote(value.v) : showValue(value, scale, options);

/**
 * `value` as a shape shows it: a String as its text, a number by the rule
 * above (or with its declared type's digits), a List, a Record, NIL and a
 * truth value in Rikyu Builder's notation (`[ … ]`, `{ key: value … }`,
 * NIL, TRUE), whatever the formulas' language, a date, a time or a time
 * zone as ISO 8601 writes it (`time-values.ts`); `options.notation` is
 * for writing a value into a formula in that language instead.
 */
export const showValue = (value: GuestValue, scale: number | undefined = value.scale, options: ShowOptions = {}): string => {
    const notation = options.notation ?? LAYOUT_EQ_NOTATION;
    if (value.t === 'record' && options.notation === undefined) {
        const time = timeText(value);
        if (time !== null) return time;
    }
    const number = showNumber(value, scale, options.significant ?? SIGNIFICANT);
    if (number !== null) return number;
    switch (value.t) {
        case 'str':
            return value.v;
        case 'bool':
            return value.v ? notation.true : notation.false;
        case 'nil':
            return notation.nil;
        case 'sym':
            return value.v;
        case 'list':
            return notation.list(value.items.map((item) => showInside(item, scale, options)));
        case 'record':
            return notation.record(value.entries.map(([key, item]) => [
                key.t === 'str' && notation.bareKey(key.v) ? key.v : showInside(key, undefined, options),
                showInside(item, scale, options)
            ] as const));
        default:
            return '';
    }
};

/**
 * Which of the two points over zero `value` is, if it is one: `1/0`, a
 * number divided by zero, or `0/0`, zero divided by zero (from a float,
 * an infinity or NaN). A shape marks them, as they read as numbers and
 * are not.
 */
export const overZero = (value: GuestValue): '1/0' | '0/0' | null => {
    if (value.t === 'num' && BigInt(value.d) === 0n) return BigInt(value.n) === 0n ? '0/0' : '1/0';
    if (value.t === 'float' && !Number.isFinite(value.v)) return Number.isNaN(value.v) ? '0/0' : '1/0';
    return null;
};

/** Whether `value` is a number of any kind. */
export const isNumber = (value: GuestValue): boolean => value.t === 'num' || value.t === 'float' || value.t === 'real';

/** `value` written exactly, as its language writes it where it says, else as shown. */
export const exactText = (value: GuestValue): string =>
    // A float's shortest decimal reads back as that very float.
    value.exact ?? (value.t === 'float' ? String(value.v) : showValue(value));
