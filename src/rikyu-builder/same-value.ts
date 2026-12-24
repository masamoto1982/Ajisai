// Whether two values a shape holds or shows are the same, however each
// guest keeps them (src/rikyu-builder/SPECIFICATION.md: a state moves by
// change, a shape's readers are worked out again only when its value changes).

import type { GuestValue } from './guest-language';

/**
 * Whether `a` and `b` hold the same data, read field by field and never
 * through a guest's own lossless form or its writing of the value (`own`,
 * `exact`), which a guest may work out only when they are read (Ajisai
 * does, for a value it keeps): `irrational` notes an exact irrational met,
 * whose data is only its leading digits.
 */
const sameData = (a: GuestValue, b: GuestValue, met: { irrational: boolean }): boolean => {
    if (a === b) return true;
    switch (a.t) {
        case 'num':
            return b.t === 'num' && a.n === b.n && a.d === b.d;
        case 'float':
            // As JSON writes them: an infinity and NaN alike.
            return b.t === 'float' && (a.v === b.v || (!Number.isFinite(a.v) && !Number.isFinite(b.v)));
        case 'real':
            met.irrational = true;
            return b.t === 'real' && a.sign === b.sign && a.exponent === b.exponent && a.digits === b.digits && plainOwn(a) === plainOwn(b);
        case 'str':
        case 'sym':
            return b.t === a.t && a.v === b.v;
        case 'bool':
            return b.t === 'bool' && a.v === b.v;
        case 'nil':
            return b.t === 'nil';
        case 'list':
            return b.t === 'list' && a.items.length === b.items.length && a.items.every((item, index) => sameData(item, b.items[index]!, met));
        case 'record':
            return b.t === 'record' && a.entries.length === b.entries.length
                && a.entries.every(([key, item], index) => sameData(key, b.entries[index]![0], met) && sameData(item, b.entries[index]![1], met));
        default:
            return false;
    }
};

/** `value`'s own lossless form when it is written on it as data, not worked out when read. */
const plainOwn = (value: GuestValue): string | undefined => {
    const field = Object.getOwnPropertyDescriptor(value, 'own');
    return field && 'value' in field ? (field.value as string | undefined) : undefined;
};

/**
 * Whether `a` and `b` are the same value, however each guest keeps it: the
 * very same value at once, else by their data. Two values whose data
 * holds an exact irrational, known by its leading digits only, are the
 * same only if their lossless forms are too.
 */
export const sameValue = (a: GuestValue, b: GuestValue): boolean => {
    if (a === b) return true;
    const met = { irrational: false };
    if (!sameData(a, b, met)) return false;
    return !met.irrational || a.own === undefined || b.own === undefined || a.own === b.own;
};
