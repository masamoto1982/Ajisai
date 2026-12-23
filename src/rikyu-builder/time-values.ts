// Rikyu Builder's dates and times (src/rikyu-builder/SPECIFICATION.md), the same
// whatever language the formulas are in. There are four kinds, and none of
// them holds a time zone:
//
//   { timestamp: s }  an instant: seconds since 1970-01-01 00:00:00 UTC
//   { datetime: s }   a date and a time of day on no zone's clock: seconds
//                     since 1970-01-01 00:00:00 as a calendar names it
//   { date: n }       a date on no zone's calendar: days since 1970-01-01
//   { time: s }       a time of day on no date: seconds since midnight
//
// A time zone is what turns an instant into a calendar's name for it and
// back, so it is never part of a value: it is a value of its own, read from
// a shape where its name is typed (`Asia/Tokyo`), and handed to each
// conversion. Its rules are the browser's (Intl), written out as the
// instants its offset from UTC changes at, so every guest language converts
// with the same arithmetic and none needs a time zone database:
//
//   { zone: 'Asia/Tokyo', from: [ s … ], offset: [ s … ] }
//
// Seconds are exact numbers, so an instant carries any fraction of a
// second there is (a third of one, in a language that holds it exactly).

import type { GuestValue } from './guest-language';

/** The four kinds of date and time value, by the key each is kept under. */
export const TIME_KINDS = ['timestamp', 'datetime', 'date', 'time'] as const;
export type TimeKind = (typeof TIME_KINDS)[number];

const SECONDS_PER_DAY = 86_400n;

/** Floor division of whole numbers. */
const floorDiv = (a: number, b: number): number => Math.floor(a / b);

/** The days from 1970-01-01 to `year-month-day` (proleptic Gregorian). */
export const daysFromCivil = (year: number, month: number, day: number): number => {
    const y = year - (month <= 2 ? 1 : 0);
    const era = floorDiv(y, 400);
    const yoe = y - era * 400;
    const mp = month > 2 ? month - 3 : month + 9;
    const doy = floorDiv(153 * mp + 2, 5) + day - 1;
    const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
    return era * 146_097 + doe - 719_468;
};

/** The calendar date `days` after 1970-01-01, as `[year, month, day]`. */
export const civilFromDays = (days: number): [number, number, number] => {
    const z = days + 719_468;
    const era = floorDiv(z, 146_097);
    const doe = z - era * 146_097;
    const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36_524) - floorDiv(doe, 146_096), 365);
    const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
    const mp = floorDiv(5 * doy + 2, 153);
    const day = doy - floorDiv(153 * mp + 2, 5) + 1;
    const month = mp < 10 ? mp + 3 : mp - 9;
    return [yoe + era * 400 + (month <= 2 ? 1 : 0), month, day];
};

const daysInMonth = (year: number, month: number): number =>
    daysFromCivil(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1) - daysFromCivil(year, month, 1);

// ---------------------------------------------------------------- values

type Rational = readonly [bigint, bigint];

const num = ([n, d]: Rational): GuestValue => {
    const g = gcd(n, d);
    return { t: 'num', n: String(n / g), d: String(d / g) };
};

const abs = (n: bigint): bigint => (n < 0n ? -n : n);
/** ⌊a / b⌋ for a positive `b`. */
const floorDivBig = (a: bigint, b: bigint): bigint => (a >= 0n ? a / b : -((-a + b - 1n) / b));
const gcd = (a: bigint, b: bigint): bigint => {
    let [x, y] = [abs(a), abs(b)];
    while (y !== 0n) [x, y] = [y, x % y];
    return x === 0n ? 1n : x;
};

const str = (v: string): GuestValue => ({ t: 'str', v });

/** A value of one of the four kinds. */
export const timeValue = (kind: TimeKind, amount: Rational): GuestValue => ({ t: 'record', entries: [[str(kind), num(amount)]] });

/** The exact rational a number value is, or null for any other value (or a point over zero). */
const rationalOf = (value: GuestValue): Rational | null => {
    if (value.t === 'num') {
        const d = BigInt(value.d);
        if (d === 0n) return null;
        return d < 0n ? [-BigInt(value.n), -d] : [BigInt(value.n), d];
    }
    if (value.t === 'float' && Number.isFinite(value.v)) return floatRational(value.v);
    return null;
};

const floatRational = (v: number): Rational => {
    if (Number.isInteger(v)) return [BigInt(v), 1n];
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, v);
    const bits = view.getBigUint64(0);
    const biased = Number((bits >> 52n) & 0x7ffn);
    const fraction = bits & ((1n << 52n) - 1n);
    const [mantissa, exponent] = biased === 0 ? [fraction, -1074] : [fraction | (1n << 52n), biased - 1075];
    const signed = bits >> 63n === 1n ? -mantissa : mantissa;
    return exponent >= 0 ? [signed << BigInt(exponent), 1n] : [signed, 1n << BigInt(-exponent)];
};

/** Which kind of date or time `value` is, and its amount, or null if it is none. */
export const timeOf = (value: GuestValue): { readonly kind: TimeKind; readonly amount: Rational } | null => {
    if (value.t !== 'record' || value.entries.length !== 1) return null;
    const [key, amount] = value.entries[0]!;
    if (key.t !== 'str' || !(TIME_KINDS as readonly string[]).includes(key.v)) return null;
    const rational = rationalOf(amount);
    return rational === null ? null : { kind: key.v as TimeKind, amount: rational };
};

/** The name of the time zone `value` is, or null if it is none. */
export const zoneNameOf = (value: GuestValue): string | null => {
    if (value.t !== 'record' || value.entries.length !== 3) return null;
    const entry = (key: string): GuestValue | undefined => value.entries.find(([k]) => k.t === 'str' && k.v === key)?.[1];
    const [name, from, offset] = [entry('zone'), entry('from'), entry('offset')];
    return name?.t === 'str' && from?.t === 'list' && offset?.t === 'list' ? name.v : null;
};

// --------------------------------------------------------------- writing

const pad = (n: number, width = 2): string => String(Math.abs(n)).padStart(width, '0');

/** A year as ISO 8601 writes it: four digits, or a sign and more outside 0000 to 9999. */
const yearText = (year: number): string => (year >= 0 && year <= 9999 ? pad(year, 4) : `${year < 0 ? '-' : '+'}${pad(year, 4)}`);

/** The most digits after the point a second is written with before it is rounded. */
const SECOND_DIGITS = 9;

/**
 * Seconds as a whole count and the digits after the point, exactly when
 * they have at most nine, else rounded to nine and marked approximate.
 */
const splitSeconds = ([n, d]: Rational): { whole: bigint; digits: string; approximate: boolean } => {
    const unit = 10n ** BigInt(SECOND_DIGITS);
    const exact = (n * unit) % d === 0n;
    // The nearest count of billionths, a half rounded up: ⌊(2·n·unit + d) / 2d⌋.
    const scaled = floorDivBig(2n * n * unit + d, 2n * d);
    let whole = scaled / unit;
    let part = scaled % unit;
    if (part < 0n) {
        part += unit;
        whole -= 1n;
    }
    return { whole, digits: part === 0n ? '' : String(part).padStart(SECOND_DIGITS, '0').replace(/0+$/u, ''), approximate: !exact };
};

const clockText = (secondOfDay: number, digits: string): string =>
    `${pad(Math.floor(secondOfDay / 3600))}:${pad(Math.floor(secondOfDay / 60) % 60)}:${pad(secondOfDay % 60)}${digits === '' ? '' : `.${digits}`}`;

/**
 * How a shape shows a date or time value (ISO 8601), or null if `value`
 * is none: `2023-12-02T03:00:00Z` (an instant, named in UTC, the one name
 * that needs no zone chosen), `2023-12-02 12:00:00`, `2023-12-02`,
 * `12:00:00`; a time zone shows its name. A second with more than nine
 * digits after the point is rounded to nine and the whole marked `≈`.
 */
export const timeText = (value: GuestValue): string | null => {
    const zone = zoneNameOf(value);
    if (zone !== null) return zone;
    const time = timeOf(value);
    if (time === null) return null;
    if (time.kind === 'date') {
        const [n, d] = time.amount;
        if (n % d !== 0n) return null;
        const [y, m, day] = civilFromDays(Number(n / d));
        return `${yearText(y)}-${pad(m)}-${pad(day)}`;
    }
    const { whole, digits, approximate } = splitSeconds(time.amount);
    const mark = approximate ? '≈' : '';
    if (time.kind === 'time') {
        if (whole < 0n || whole >= SECONDS_PER_DAY) return null;
        return `${mark}${clockText(Number(whole), digits)}`;
    }
    let days = whole / SECONDS_PER_DAY;
    let second = whole % SECONDS_PER_DAY;
    if (second < 0n) {
        second += SECONDS_PER_DAY;
        days -= 1n;
    }
    const [y, m, day] = civilFromDays(Number(days));
    const date = `${yearText(y)}-${pad(m)}-${pad(day)}`;
    return time.kind === 'timestamp'
        ? `${mark}${date}T${clockText(Number(second), digits)}Z`
        : `${mark}${date} ${clockText(Number(second), digits)}`;
};

// --------------------------------------------------------------- reading

const DATE = String.raw`(\d{4})-(\d{2})-(\d{2})`;
const CLOCK = String.raw`(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?`;
const OFFSET = String.raw`(Z|[+-]\d{2}:\d{2})`;
const DATE_ONLY = new RegExp(`^${DATE}$`, 'u');
const CLOCK_ONLY = new RegExp(`^${CLOCK}$`, 'u');
const DATE_AND_CLOCK = new RegExp(`^${DATE}[T ]${CLOCK}$`, 'u');
const INSTANT = new RegExp(`^${DATE}[T ]${CLOCK}${OFFSET}$`, 'u');
const FIXED_OFFSET = /^([+-])(\d{2}):(\d{2})$/u;
/** An IANA zone's name (`Asia/Tokyo`, `America/Argentina/Buenos_Aires`, `Etc/GMT+9`). */
const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/u;

const validDate = (y: number, m: number, d: number): boolean => m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);

/** Seconds since midnight, exactly, or null if the clock reading is out of range. */
const secondsOfClock = (h: string, mi: string, s: string | undefined, fraction: string | undefined): Rational | null => {
    const [hours, minutes, seconds] = [Number(h), Number(mi), Number(s ?? '0')];
    if (hours > 23 || minutes > 59 || seconds > 59) return null;
    const unit = 10n ** BigInt(fraction?.length ?? 0);
    return [BigInt(hours * 3600 + minutes * 60 + seconds) * unit + BigInt(fraction ?? '0'), unit];
};

/** An offset from UTC (`+09:00`) in seconds, or null if it is out of range. */
const offsetSeconds = (text: string): number | null => {
    if (text === 'Z') return 0;
    const match = FIXED_OFFSET.exec(text);
    if (!match) return null;
    const [hours, minutes] = [Number(match[2]), Number(match[3])];
    if (hours > 18 || minutes > 59) return null;
    return (match[1] === '-' ? -1 : 1) * (hours * 3600 + minutes * 60);
};

/**
 * The value text typed into a shape names, if it is a date, a time or a
 * time zone, as a spreadsheet reads a date typed in: `2023-12-02` (date),
 * `12:00` or `12:00:30.5` (time), `2023-12-02 12:00` (datetime, `T` in
 * place of the space too), `2023-12-02T03:00Z` or `…+09:00` (timestamp: an
 * offset written with it names one instant), and `UTC`, `+09:00` or an IANA
 * name such as `Asia/Tokyo` (time zone). Anything else, a date that is no
 * day of the calendar among it, is null.
 */
export const timeLiteral = (typed: string): GuestValue | null => {
    const text = typed.trim();
    let match = DATE_ONLY.exec(text);
    if (match) {
        const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
        return validDate(y, m, d) ? timeValue('date', [BigInt(daysFromCivil(y, m, d)), 1n]) : null;
    }
    match = CLOCK_ONLY.exec(text);
    if (match) {
        const seconds = secondsOfClock(match[1]!, match[2]!, match[3], match[4]);
        return seconds === null ? null : timeValue('time', seconds);
    }
    match = INSTANT.exec(text) ?? DATE_AND_CLOCK.exec(text);
    if (match) {
        const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
        const clock = secondsOfClock(match[4]!, match[5]!, match[6], match[7]);
        if (!validDate(y, m, d) || clock === null) return null;
        const [n, unit] = clock;
        const local: Rational = [BigInt(daysFromCivil(y, m, d)) * SECONDS_PER_DAY * unit + n, unit];
        if (match[8] === undefined) return timeValue('datetime', local);
        const offset = offsetSeconds(match[8]);
        return offset === null ? null : timeValue('timestamp', [local[0] - BigInt(offset) * unit, unit]);
    }
    return zoneValue(text);
};

/** Text shaped as a date or a time of day, whether or not it names one. */
const DATE_LIKE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](.*))?$/u;
const CLOCK_LIKE = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d*)?)?(?:Z|[+-]\d{1,2}:\d{2})?$/u;

/**
 * Why `typed`, which looks like a date or a time, is kept as text rather
 * than read as one (`2027-02-29`: 2027 has no 29 February); null when it
 * is read as one, or does not look like one at all.
 */
export const notTimeReason = (typed: string): string | null => {
    const text = typed.trim();
    if (timeLiteral(text) !== null) return null;
    const date = DATE_LIKE.exec(text);
    const clock = date ? (date[4] === undefined ? null : CLOCK_LIKE.exec(date[4])) : CLOCK_LIKE.exec(text);
    if (!date && !clock) return null;
    if (date) {
        const [y, m, d] = [Number(date[1]), Number(date[2]), Number(date[3])];
        if (m < 1 || m > 12) return `Kept as text: there is no month ${m}.`;
        if (d < 1 || d > daysInMonth(y, m)) return `Kept as text: ${yearText(y)}-${pad(m)} has no day ${d}.`;
        if (!DATE_ONLY.test(`${date[1]}-${date[2]}-${date[3]}`)) return `Kept as text: a date is written with two-digit months and days, as ${yearText(y)}-${pad(m)}-${pad(d)}.`;
        if (date[4] !== undefined && !clock) return 'Kept as text: the time after the date is not one, such as 09:30 or 09:30:15.';
    }
    if (clock) {
        const [h, mi, s] = [Number(clock[1]), Number(clock[2]), Number(clock[3] ?? '0')];
        if (h > 23) return `Kept as text: an hour is from 0 to 23, not ${h}.`;
        if (mi > 59) return `Kept as text: a minute is from 0 to 59, not ${mi}.`;
        if (s > 59) return `Kept as text: a second is from 0 to 59, not ${s}.`;
    }
    return 'Kept as text: write a date as 2027-01-04, a time as 09:30, or both as 2027-01-04 09:30.';
};

// ----------------------------------------------------------------- zones

/** The first and last instants whose offsets a zone's rules are written out for: 1900 up to 2100. */
const FIRST = Date.UTC(1900, 0, 1) / 1000;
const LAST = Date.UTC(2100, 0, 1) / 1000;
/** How far apart the offset is looked at before a change is narrowed to its second. */
const STEP = 7 * 86_400;

const zones = new Map<string, GuestValue | null>();

/** The offset from UTC, in seconds, that `format`'s zone has at the instant `second`. */
const offsetAt = (format: Intl.DateTimeFormat, second: number): number => {
    const parts: Record<string, number> = {};
    for (const part of format.formatToParts(new Date(second * 1000))) {
        if (part.type !== 'literal') parts[part.type] = Number(part.value);
    }
    const named = Date.UTC(parts['year']!, parts['month']! - 1, parts['day']!, parts['hour']! % 24, parts['minute']!, parts['second']!) / 1000;
    return named - second;
};

const zoneRecord = (name: string, from: readonly number[], offset: readonly number[]): GuestValue => ({
    t: 'record',
    entries: [
        [str('zone'), str(name)],
        [str('from'), { t: 'list', items: from.map((s) => num([BigInt(s), 1n])) }],
        [str('offset'), { t: 'list', items: offset.map((s) => num([BigInt(s), 1n])) }]
    ]
});

/**
 * The time zone `name` names, as a value, or null if it names none:
 * `UTC`, a fixed offset (`+09:00`), or a zone the browser knows by its
 * IANA name, with its offset from UTC written out from 1900 to 2100 (each
 * change found to the second; before 1900 the first offset holds, after
 * 2100 the last).
 */
export const zoneValue = (name: string): GuestValue | null => {
    if (zones.has(name)) return zones.get(name)!;
    let value: GuestValue | null = null;
    if (name === 'UTC') value = zoneRecord(name, [FIRST], [0]);
    else if (FIXED_OFFSET.test(name)) {
        const offset = offsetSeconds(name);
        value = offset === null ? null : zoneRecord(name, [FIRST], [offset]);
    } else if (ZONE_NAME.test(name)) {
        let format: Intl.DateTimeFormat | null = null;
        try {
            format = new Intl.DateTimeFormat('en-US', {
                timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
                hour: 'numeric', minute: 'numeric', second: 'numeric'
            });
        } catch {
            format = null;
        }
        if (format) {
            const from = [FIRST];
            const offsets = [offsetAt(format, FIRST)];
            let before = offsets[0]!;
            for (let at = FIRST + STEP; at < LAST + STEP; at += STEP) {
                const now = offsetAt(format, Math.min(at, LAST));
                if (now === before) continue;
                // The change lies after `at - STEP` and by `at`: narrowed to its second.
                let [low, high] = [at - STEP, Math.min(at, LAST)];
                while (high - low > 1) {
                    const middle = Math.floor((low + high) / 2);
                    if (offsetAt(format, middle) === before) low = middle;
                    else high = middle;
                }
                from.push(high);
                offsets.push(now);
                before = now;
            }
            value = zoneRecord(name, from, offsets);
        }
    }
    zones.set(name, value);
    return value;
};
