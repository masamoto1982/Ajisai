// The schedule (Gantt) trial's findings on dates and times (S-03 … S-06,
// S-15), each from its reproduction steps, in Ajisai and in Lua.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import { isGuestError, type GuestLanguage, type GuestValue } from '../rikyu-builder/guest-language';
import { squareValue } from '../rikyu-builder/table-values';
import { timeText } from '../rikyu-builder/time-values';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

type Language = 'Ajisai' | 'Lua';
let guests: Record<Language, GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

/** What `formula` gives in `language`, the values it reads given. */
const run = (language: Language, formula: string, values: Record<string, GuestValue> = {}): GuestValue | { error: string } =>
    guests[language].evaluate(formula, values);
const text = (language: Language, formula: string, values: Record<string, GuestValue> = {}): string => {
    const value = run(language, formula, values);
    if (isGuestError(value)) return `error: ${value.error}`;
    return value.t === 'str' ? value.v : JSON.stringify(value, (key, item: unknown) => (key === 'own' || key === 'exact' ? undefined : item));
};
const str = (v: string): GuestValue => ({ t: 'str', v });

type Shape = { name: string; kind: string; text: string; next?: string };
const book = (language: Language, shapes: readonly Shape[]): unknown => ({
    grid: 8,
    sheets: [{
        name: 'Sheet1',
        orientation: 'landscape',
        language,
        cards: shapes.map((shape, index) => ({
            name: shape.name, x: 16 + index * 104, y: 16, rows: 4, columns: 12, corners: 4,
            align: { across: 'center', down: 'middle' }, style: {},
            cell: { kind: shape.kind, text: shape.text, ...(shape.kind === 'button' ? { presses: 0 } : {}) },
            ...(shape.next ? { next: shape.next } : {})
        }))
    }]
});

describe('S-03: a state starts from a date typed in', () => {
    const next: Record<Language, string> = { Ajisai: 'step DROP month 1 ADD-MONTHS', Lua: 'step and add_months(month, 1)' };
    for (const language of ['Ajisai', 'Lua'] as const) {
        it(`in ${language}`, () => {
            const sheet = new Workbook(book(language, [
                { name: 'step', kind: 'button', text: 'Step' },
                { name: 'month', kind: 'state', text: '2027-01-01', next: next[language] },
                { name: 'instant', kind: 'state', text: '2027-03-10T01:00Z' }
            ]), guests[language]);
            expect(sheet.shown()['Sheet1.month']).toBe('2027-01-01');
            expect(sheet.shown()['Sheet1.instant']).toBe('2027-03-10T01:00:00Z');
            sheet.press('Sheet1.step');
            expect(sheet.shown()['Sheet1.month']).toBe('2027-02-01');
        });
    }
    it('keeps any other start a formula, as before', () => {
        const sheet = new Workbook(book('Lua', [
            { name: 'count', kind: 'state', text: '1 + 2' },
            { name: 'history', kind: 'state', text: '{}' }
        ]), guests.Lua);
        expect(sheet.shown()['Sheet1.count']).toBe('3');
        expect(sheet.shown()['Sheet1.history']).toBe('[ ]');
    });
});

describe('S-04: AS-DATE reads text as a table square does', () => {
    const typed = ['2027-01-01', '2027-02-28', '2027-02-29', '2024-02-29', '12:30', '9:05:01.25', '24:00',
        '2027-01-01 09:05', '2027-01-01T09:05:30', '2027-03-10T01:00Z', '2027-03-10 01:00+09:00', '2027-03-10T01:00-05:30',
        '2027-1-1', '12:3', '2027-01-01T', 'hello', ' 2027-01-04 '];
    const forms: Record<Language, [string, string, string]> = {
        Ajisai: ['t AS-DATE', 't AS-TIME', 't AS-DATETIME'],
        Lua: ['as_date(t)', 'as_time(t)', 'as_datetime(t)']
    };
    for (const language of ['Ajisai', 'Lua'] as const) {
        it(`in ${language}, never disagreeing with the table`, () => {
            for (const each of typed) {
                const square = squareValue(each);
                const kind = square.t === 'record' && square.entries[0]![0].t === 'str' ? square.entries[0]![0].v : null;
                const [asDate, asTime, asDatetime] = forms[language].map((form) => run(language, form, { t: str(each) })) as [ReturnType<typeof run>, ReturnType<typeof run>, ReturnType<typeof run>];
                if (kind === null) {
                    // Text the table keeps as text is refused, saying why.
                    expect(isGuestError(asDate), each).toBe(true);
                    continue;
                }
                // Read as the table reads it, then made the kind asked for.
                const read = kind === 'date' ? asDate : kind === 'time' ? asTime : kind === 'datetime' ? asDatetime : null;
                if (read !== null) expect(isGuestError(read) ? read : timeText(read), each).toBe(timeText(square));
                else expect(isGuestError(asDate), each).toBe(true);
            }
        });
    }
    it('makes 2027-01-01 a date and refuses 2027-02-29 as no such day', () => {
        expect(text('Ajisai', "'2027-01-01' AS-DATE DATE-TEXT")).toBe('2027-01-01');
        expect(text('Lua', "date_text(as_date('2027-01-01'))")).toBe('2027-01-01');
        expect(text('Ajisai', "'2027-02-29' AS-DATE")).toMatch(/no such day/u);
        expect(text('Lua', "as_date('2027-02-29')")).toMatch(/no such day/u);
        expect(text('Ajisai', "'soon' AS-DATE")).toMatch(/'?soon'? is none/u);
    });
});

describe('S-05: dates compared and sorted', () => {
    const starts = ['2027-01-11', '2027-01-04', '2027-01-18', '2027-01-06'];
    const startsValue: GuestValue = { t: 'list', items: starts.map(squareValue) };
    it('in Ajisai, with EARLIER and SORT-DATES', () => {
        expect(text('Ajisai', "'2027-01-04' AS-DATE '2027-01-11' AS-DATE EARLIER")).toBe(JSON.stringify({ t: 'bool', v: true }));
        expect(text('Ajisai', 'starts SORT-DATES 0 GET DATE-TEXT', { starts: startsValue })).toBe('2027-01-04');
        expect(text('Ajisai', "starts SORT-DATES [ DATE-TEXT ] MAP JOIN", { starts: startsValue })).toBe('2027-01-042027-01-062027-01-112027-01-18');
        expect(text('Ajisai', "'2027-01-04' AS-DATE '2027-01-04T00:00Z' AS-DATETIME EARLIER")).toMatch(/^error: /u);
        expect(text('Ajisai', "'2027-01-04' AS-DATE '2027-01-04 09:00' AS-DATETIME EARLIER")).toMatch(/a date and a datetime are different kinds/u);
    });
    it('in Lua, with < and <= too', () => {
        expect(text('Lua', 'starts[2] < starts[1]', { starts: startsValue })).toBe(JSON.stringify({ t: 'bool', v: true }));
        expect(text('Lua', 'starts[1] <= starts[1]', { starts: startsValue })).toBe(JSON.stringify({ t: 'bool', v: true }));
        expect(text('Lua', 'earlier(starts[1], starts[2])', { starts: startsValue })).toBe(JSON.stringify({ t: 'bool', v: false }));
        expect(text('Lua', 'tostring(sort_dates(starts)[1])', { starts: startsValue })).toBe('2027-01-04');
        expect(text('Lua', "as_date('2027-01-04') < as_datetime('2027-01-04 09:00')")).toMatch(/a date and a datetime are different kinds/u);
        expect(text('Lua', "as_date('2027-01-04') == as_date('2027-01-04')")).toBe(JSON.stringify({ t: 'bool', v: true }));
    });
});

describe('W-09: EARLIER over a date column', () => {
    const starts: GuestValue = { t: 'list', items: ['2027-01-11', '2027-01-04', '2027-01-18'].map(squareValue) };
    const ends: GuestValue = { t: 'list', items: ['2027-01-12', '2027-01-03', '2027-01-18'].map(squareValue) };
    const answer = (...each: boolean[]): GuestValue => ({ t: 'list', items: each.map((v) => ({ t: 'bool', v })) });
    const parsed = (written: string): unknown => JSON.parse(written);
    it('in Ajisai, against one date or a column as long', () => {
        expect(parsed(text('Ajisai', "starts '2027-01-10' AS-DATE EARLIER", { starts }))).toEqual(answer(false, true, false));
        expect(parsed(text('Ajisai', "'2027-01-10' AS-DATE starts EARLIER", { starts }))).toEqual(answer(true, false, true));
        expect(parsed(text('Ajisai', 'starts ends EARLIER', { starts, ends }))).toEqual(answer(true, false, false));
        expect(text('Ajisai', "starts starts [ 0 2 ] SLICE EARLIER", { starts })).toMatch(/same length/u);
    });
    it('in Lua, alike', () => {
        expect(parsed(text('Lua', "earlier(starts, as_date('2027-01-10'))", { starts }))).toEqual(answer(false, true, false));
        expect(parsed(text('Lua', "earlier(as_date('2027-01-10'), starts)", { starts }))).toEqual(answer(true, false, true));
        expect(parsed(text('Lua', 'earlier(starts, ends)', { starts, ends }))).toEqual(answer(true, false, false));
    });
});

describe('S-06: a date written as text, as a shape shows it', () => {
    const values = ['2027-01-04', '09:05:01.25', '2027-01-04 09:05:00', '2027-03-10T01:00:00Z'].map(squareValue);
    for (const language of ['Ajisai', 'Lua'] as const) {
        it(`in ${language}, for all four kinds`, () => {
            const formula = language === 'Ajisai' ? 'v DATE-TEXT' : 'date_text(v)';
            for (const v of values) expect(text(language, formula, { v })).toBe(timeText(v));
        });
    }
    it('in Lua, by tostring and .. as well', () => {
        expect(text('Lua', 'tostring(v)', { v: squareValue('2027-01-04') })).toBe('2027-01-04');
        expect(text('Lua', "'start ' .. v", { v: squareValue('2027-01-04') })).toBe('start 2027-01-04');
    });
});
