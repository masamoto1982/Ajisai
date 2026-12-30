// V-05 (trial 3): a List or Record crosses into Ajisai once and then by the
// number Ajisai keeps it by, with the same answers as when it crossed whole.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { GuestValue } from '../rikyu-builder/guest-language';
import { isGuestError } from '../rikyu-builder/guest-language';
import { tableValue } from '../rikyu-builder/table-values';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { saveBook } from '../rikyu-builder/card-model';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

const fresh = (): { interpreter: AjisaiInterpreter; guest: ReturnType<typeof ajisaiGuest> } => {
    const interpreter = new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter;
    return { interpreter, guest: ajisaiGuest(interpreter) };
};
const grid = [['qty', 'price'], ['2', '1.50'], ['3', '0.25'], ['4', '10']];

describe('values kept by number between formulas', () => {
    it('reads a table sent once and then by number, answering as before', () => {
        const { interpreter, guest } = fresh();
        const sales = tableValue(grid);
        const total = "sales 'qty' GET sales 'price' GET MUL 0 [ ADD ] FOLD";
        const first = guest.evaluate(total, { sales });
        expect(interpreter.guest_held_count()).toBe(1);
        const second = guest.evaluate(total, { sales });
        expect(interpreter.guest_held_count()).toBe(1);
        expect(second).toEqual(first);
        expect(first).toMatchObject({ t: 'num', n: '175', d: '4' });
    });

    it('keeps a List a formula made, its lossless form and writing asked for when read', () => {
        const { interpreter, guest } = fresh();
        const sales = tableValue(grid);
        const revenue = guest.evaluate("sales 'qty' GET sales 'price' GET MUL", { sales }) as GuestValue;
        expect(isGuestError(revenue)).toBe(false);
        expect(revenue.t).toBe('list');
        expect(interpreter.guest_held_count()).toBe(2);
        expect(revenue.exact).toBe('[ 3/1 3/4 40/1 ]');
        expect(typeof revenue.own).toBe('string');
        // Read by number by the next formula; the same answer as the value sent whole, own and all.
        expect(guest.evaluate('revenue 0 [ ADD ] FOLD', { revenue })).toMatchObject({ n: '175', d: '4' });
        const whole = JSON.parse(JSON.stringify(revenue)) as GuestValue;
        expect(fresh().guest.evaluate('revenue 0 [ ADD ] FOLD', { revenue: whole })).toMatchObject({ n: '175', d: '4' });
    });

    it('lets go of a kept value when asked, and a failing formula still notes what it kept', () => {
        const { interpreter, guest } = fresh();
        const sales = tableValue(grid);
        const failed = guest.evaluate('sales NO-SUCH-WORD', { sales });
        expect(isGuestError(failed)).toBe(true);
        expect(failed).not.toHaveProperty('took');
        expect(interpreter.guest_held_count()).toBe(1);
        expect(guest.evaluate("sales 'qty' GET 0 [ ADD ] FOLD", { sales })).toMatchObject({ n: '9' });
        interpreter.guest_release(1);
        expect(interpreter.guest_held_count()).toBe(0);
    });

    it('sends numbers and Strings whole, keeping nothing', () => {
        const { interpreter, guest } = fresh();
        expect(guest.evaluate('a b ADD', { a: { t: 'num', n: '1', d: '1' }, b: { t: 'num', n: '2', d: '1' } })).toMatchObject({ n: '3' });
        expect(interpreter.guest_held_count()).toBe(0);
    });
});



// 試験 4 A-2: a state keeps its value as Ajisai gave it, so each tick sends it back by number.
describe('a state moved on by a clock', () => {
    const book = (start: string, next: string, reader: string): unknown => ({
        grid: 8,
        sheets: [{
            name: 'Sheet1',
            orientation: 'landscape',
            language: 'Ajisai',
            cards: [
                { name: 'clk', x: 16, y: 16, rows: 4, columns: 12, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'button', text: 'Tick', presses: 0 } },
                { name: 's', x: 120, y: 16, rows: 4, columns: 12, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'state', text: start }, next },
                { name: 'r', x: 224, y: 16, rows: 4, columns: 12, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'formula', text: reader } }
            ]
        }]
    });
    /** A workbook in Ajisai whose every evaluation's values, as sent, are noted. */
    const watched = (start: string, next: string, reader: string): { workbook: Workbook; sent: string[]; interpreter: AjisaiInterpreter } => {
        const { interpreter, guest } = fresh();
        const sent: string[] = [];
        const evaluate = interpreter.guest_evaluate.bind(interpreter);
        interpreter.guest_evaluate = (text: string, values: string) => {
            sent.push(values);
            return evaluate(text, values);
        };
        return { workbook: new Workbook(book(start, next, reader), guest), sent, interpreter };
    };

    it('sends the List it holds whole once at most, then by number', () => {
        const { workbook, sent } = watched('0 99 RANGE', 'clk DROP s 1 ADD', 's 0 [ ADD ] FOLD');
        workbook.press('Sheet1.clk');
        const afterFirst = sent.length;
        for (let tick = 2; tick <= 10; tick += 1) workbook.press('Sheet1.clk');
        // After the first move nothing sent holds the List's elements: only numbers.
        expect(sent.slice(afterFirst).filter((values) => values.includes('"items"'))).toEqual([]);
        expect(workbook.shown()['Sheet1.r']).toBe(String(4950 + 100 * 10));
        expect(workbook.shown()['Sheet1.s']).toMatch(/^\[\u00a010 11 12 /u);
    });

    it('keeps an irrational exact from tick to tick', () => {
        const { workbook } = watched('2 SQRT 0 2 COLLECT', 'clk DROP s 2 SQRT ADD', 's 0 GET DUP MUL');
        for (let tick = 1; tick <= 5; tick += 1) workbook.press('Sheet1.clk');
        // (6√2)² = 72 exactly, with no ≈.
        expect(workbook.shown()['Sheet1.r']).toBe('72');
    });

    it('saves the value it holds as plain data, as before', () => {
        const { workbook } = watched('[ 1/3 2 ]', 'clk DROP s 2 MUL', 's');
        for (let tick = 1; tick <= 3; tick += 1) workbook.press('Sheet1.clk');
        const saved = saveBook(workbook.sheets, 0).book.children[0]!.children!.find((card) => card.name === 's')!.cell as { held?: unknown };
        expect(JSON.parse(JSON.stringify(saved.held))).toEqual({ t: 'list', items: [{ t: 'num', n: '8', d: '3' }, { t: 'num', n: '16', d: '1' }] });
        expect(JSON.stringify(saved.held)).not.toContain('own');
        expect(workbook.reopened().shown()['Sheet1.s']).toBe(workbook.shown()['Sheet1.s']);
    });

    it('lets go of the values it no longer holds', async () => {
        const gc = (globalThis as { gc?: () => void }).gc;
        const { workbook, interpreter } = watched('0 99 RANGE', 'clk DROP s 1 ADD', 's 0 [ ADD ] FOLD');
        for (let tick = 1; tick <= 50; tick += 1) workbook.press('Sheet1.clk');
        if (!gc) return;
        for (let round = 0; round < 5; round += 1) {
            gc();
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(interpreter.guest_held_count()).toBeLessThan(10);
    });
});

describe('a rectangular List of integers', () => {
    // A-3: it crosses back as its shape and numbers, and is read as the very List.
    const num = (n: string, d = '1'): GuestValue => ({ t: 'num', n, d });
    const plain = (value: GuestValue): unknown => JSON.parse(JSON.stringify({ ...value, own: undefined, exact: undefined }));

    it('arrives as the same List of numbers, its writing and lossless form unchanged', () => {
        const { interpreter, guest } = fresh();
        const crossed: string[] = [];
        const evaluate = interpreter.guest_evaluate.bind(interpreter);
        interpreter.guest_evaluate = (text, values) => {
            const answer = evaluate(text, values);
            crossed.push(JSON.stringify(answer));
            return answer;
        };
        const board = guest.evaluate('0 -7 9007199254740991 3 COLLECT 1 2 3 3 COLLECT 2 COLLECT', {}) as GuestValue;
        expect(crossed[0]).toContain('"ints"');
        expect(plain(board)).toEqual({
            t: 'list',
            items: [
                { t: 'list', items: [num('0'), num('-7'), num('9007199254740991')] },
                { t: 'list', items: [num('1'), num('2'), num('3')] }
            ]
        });
        expect(board.exact).toBe('[ [ 0/1 -7/1 9007199254740991/1 ] [ 1/1 2/1 3/1 ] ]');
        const whole = fresh().guest.evaluate('0 -7 9007199254740991 3 COLLECT 1 2 3 3 COLLECT 2 COLLECT', {}) as GuestValue;
        expect(board.own).toBe(whole.own);
        // Read again by number, and as plain data sent whole.
        expect(guest.evaluate('b 1 GET 2 GET', { b: board })).toMatchObject(num('3'));
        expect(fresh().guest.evaluate('b 0 GET 1 GET', { b: plain(board) as GuestValue })).toMatchObject(num('-7'));
    });

    it('keeps its items when any element is not such an integer', () => {
        const { guest } = fresh();
        for (const [text, item] of [
            ['1 2 DIV 3 2 COLLECT', num('1', '2')],
            ['9007199254740992 1 2 COLLECT', num('9007199254740992')],
            ['1 0 DIV 1 2 COLLECT', num('1', '0')]
        ] as const) {
            const value = guest.evaluate(text, {}) as GuestValue;
            expect(value.t === 'list' && value.items[0]).toMatchObject(item);
        }
    });
});

describe('Lists another language made, sent packed', () => {
    it('reads numbers and Strings sent as columns as the Lists they are', () => {
        const { guest } = fresh();
        const n = (v: string, d = '1'): GuestValue => ({ t: 'num', n: v, d });
        const s = (v: string): GuestValue => ({ t: 'str', v });
        // A table as a Lua sheet sends it: fresh objects every time.
        const table = (): GuestValue => ({
            t: 'record',
            entries: [
                [s('code'), { t: 'list', items: [s('a'), s('b'), s('a')] }],
                [s('qty'), { t: 'list', items: [n('1', '2'), n('3'), n('123456789012345678901234567890')] }],
                [s('mixed'), { t: 'list', items: [n('1'), s('x'), { t: 'nil' }] }]
            ]
        });
        const read = (formula: string) => {
            const value = guest.evaluate(formula, { m: table() }) as GuestValue;
            return value.exact;
        };
        expect(read("m 'qty' GET")).toBe('[ 1/2 3/1 123456789012345678901234567890/1 ]');
        expect(read("m 'code' GET m 'qty' GET GROUP 'a' GET")).toBe('[ 1/2 123456789012345678901234567890/1 ]');
        expect(read("m 'mixed' GET")).toBe("[ 1/1 'x' NIL ]");
    });

    it('answers a List of fractions as the List of nums, crossed as columns', () => {
        const { guest } = fresh();
        const value = guest.evaluate('1 4 RANGE 3 DIV', {}) as GuestValue;
        expect(value.t === 'list' && value.items.map((item) => item.t === 'num' && `${item.n}/${item.d}`)).toEqual(['1/3', '2/3', '1/1', '4/3']);
        expect(value.exact).toBe('[ 1/3 2/3 1/1 4/3 ]');
    });
});
