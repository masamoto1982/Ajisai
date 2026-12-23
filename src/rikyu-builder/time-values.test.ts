import { describe, expect, it } from 'vitest';
import type { GuestValue } from './guest-language';
import { evaluateShapes, isPlainText, type EngineShape } from './sheet-engine';
import { civilFromDays, daysFromCivil, timeLiteral, timeText, zoneValue, notTimeReason } from './time-values';
import { showValue } from './value-display';

const shown = (text: string): string | null => {
    const value = timeLiteral(text);
    return value === null ? null : showValue(value);
};

describe('the calendar', () => {
    it('counts days from 1970-01-01 both ways, across centuries and before 1970', () => {
        for (const [y, m, d, days] of [[1970, 1, 1, 0], [2000, 2, 29, 11016], [1969, 12, 31, -1], [1600, 3, 1, -135080], [2100, 3, 1, 47541]] as const) {
            expect(daysFromCivil(y, m, d)).toBe(days);
            expect(civilFromDays(days)).toEqual([y, m, d]);
        }
    });
});

describe('dates and times typed into a shape', () => {
    it('reads each kind and writes it back in ISO 8601', () => {
        expect(shown('2023-12-02')).toBe('2023-12-02');
        expect(shown('9:05')).toBe('09:05:00');
        expect(shown('12:00:30.25')).toBe('12:00:30.25');
        expect(shown('2023-12-02 12:00')).toBe('2023-12-02 12:00:00');
        expect(shown('2023-12-02T12:00:00')).toBe('2023-12-02 12:00:00');
        expect(shown('2023-12-02T03:00:00Z')).toBe('2023-12-02T03:00:00Z');
        // An offset written with it names one instant, shown in UTC.
        expect(shown('2023-12-02 12:00+09:00')).toBe('2023-12-02T03:00:00Z');
        expect(timeLiteral('2023-12-02T03:00:00Z')).toEqual({ t: 'record', entries: [[{ t: 'str', v: 'timestamp' }, { t: 'num', n: '1701486000', d: '1' }]] });
    });

    it('leaves alone what names no day or time', () => {
        for (const text of ['2023-02-29', '2023-13-01', '24:00', '12:60', 'Unit cost', '2023-12-02T12:00+19:00', 'km/h', 'Foo/Bar', 'utc']) {
            expect(timeLiteral(text), text).toBeNull();
        }
    });

    it('writes a fraction of a second exactly up to nine digits, then rounds and marks it', () => {
        const ts = (n: string, d: string): GuestValue => ({ t: 'record', entries: [[{ t: 'str', v: 'timestamp' }, { t: 'num', n, d }]] });
        expect(timeText(ts('1', '8'))).toBe('1970-01-01T00:00:00.125Z');
        expect(timeText(ts('1', '3'))).toBe('≈1970-01-01T00:00:00.333333333Z');
        expect(timeText(ts('-1', '2'))).toBe('1969-12-31T23:59:59.5Z');
        expect(timeText({ t: 'record', entries: [[{ t: 'str', v: 'datetime' }, { t: 'float', v: 1.5 }]] })).toBe('1970-01-01 00:00:01.5');
    });
});

describe('time zones', () => {
    it('are UTC, a fixed offset or a zone the browser knows, shown by name', () => {
        expect(shown('UTC')).toBe('UTC');
        expect(shown('+09:00')).toBe('+09:00');
        expect(shown('Asia/Tokyo')).toBe('Asia/Tokyo');
    });

    it('write out each change of offset to the second', () => {
        const ny = zoneValue('America/New_York')!;
        if (ny.t !== 'record') throw new Error('not a record');
        const list = (key: string): number[] => {
            const found = ny.entries.find(([k]) => k.t === 'str' && k.v === key)![1];
            return found.t === 'list' ? found.items.map((item) => (item.t === 'num' ? Number(item.n) : NaN)) : [];
        };
        const from = list('from');
        const offset = list('offset');
        const spring = from.indexOf(1678604400);
        expect(spring).toBeGreaterThan(0);
        expect([offset[spring - 1], offset[spring]]).toEqual([-18000, -14400]);
        expect(from[spring + 1]).toBe(1699164000);
        expect(offset[spring + 1]).toBe(-18000);
    });
});

describe('a workbook', () => {
    it('takes a date typed in as text naming that date, whatever the language', () => {
        const guest = {
            name: 'Test', read: (text: string) => ({ names: text.split(/\s+/u).filter(Boolean), plain: true }),
            evaluate: () => ({ t: 'nil' }) as const, rename: (text: string) => text, reserved: () => false
        };
        expect(isPlainText('2023-12-02', new Set(), guest)).toBe(true);
        expect(isPlainText('Asia/Tokyo', new Set(), guest)).toBe(true);
        const shapes: EngineShape[] = [
            { id: 'd', name: 'due', sheet: 'Sheet1', cell: { kind: 'text', text: '2023-12-02' } },
            { id: 'z', name: 'zone', sheet: 'Sheet1', cell: { kind: 'text', text: 'Asia/Tokyo' } }
        ];
        const results = evaluateShapes(shapes, guest);
        expect(showValue(results.get('d')!.value!)).toBe('2023-12-02');
        expect(showValue(results.get('z')!.value!)).toBe('Asia/Tokyo');
    });
});

describe('a square that looks like a date but names none (S-15)', () => {
    it('says why it is kept as text', () => {
        expect(notTimeReason('2027-02-29')).toBe('Kept as text: 2027-02 has no day 29.');
        expect(notTimeReason('2027-13-01')).toBe('Kept as text: there is no month 13.');
        expect(notTimeReason('2027-1-4')).toMatch(/2027-01-04/u);
        expect(notTimeReason('24:00')).toMatch(/hour is from 0 to 23/u);
        expect(notTimeReason('2027-01-04 25:00')).toMatch(/hour is from 0 to 23/u);
    });
    it('marks nothing a date names, and no other text', () => {
        for (const text of ['2027-02-28', '2024-02-29', '09:30', '2027-01-04 09:30', '2027-01-04T09:30Z', 'Asia/Tokyo', 'design', '120', '']) {
            expect(notTimeReason(text), text).toBeNull();
        }
    });
});
