// A table typed into is the Record of its columns, which formulas in both
// languages read whole: Ajisai a column as a vector, Lua as a table.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import type { GuestLanguage } from '../rikyu-builder/guest-language';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

let guests: Record<'Ajisai' | 'Lua', GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

const grid = [['item', 'price', 'qty'], ['りんご', '120', '3'], ['みかん', '80.5', '2'], ['', '', '']];

const book = (language: string, total: string): unknown => ({
    grid: 8,
    sheets: [{
        name: 'Sheet1',
        orientation: 'landscape',
        language,
        cards: [
            { name: 'T', x: 16, y: 16, rows: 12, columns: 36, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'table', text: '', table: grid } },
            { name: 'total', x: 16, y: 120, rows: 4, columns: 12, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'formula', text: total } }
        ]
    }]
});

describe('a table read by formulas', () => {
    it('gives Ajisai its columns as vectors', () => {
        const shown = new Workbook(book('Ajisai', "T 'price' GET T 'qty' GET MUL 0 [ ADD ] FOLD"), guests.Ajisai).shown();
        expect(shown['Sheet1.total']).toBe('521');
        expect(shown['Sheet1.T']!.replace(/\s+/gu, ' ')).toBe("{ item: [ 'りんご' 'みかん' ] price: [ 120 80.5 ] qty: [ 3 2 ] }");
    });
    it('gives Lua its columns as tables', () => {
        const shown = new Workbook(book('Lua', 'local s = 0\nfor i, p in ipairs(T.price) do s = s + p * T.qty[i] end\nreturn s'), guests.Lua).shown();
        expect(shown['Sheet1.total']).toBe('521');
    });
    it('is saved with its squares as typed', () => {
        const again = new Workbook(book('Ajisai', "T 'qty' GET LENGTH"), guests.Ajisai).reopened();
        expect(again.shown()['Sheet1.total']).toBe('2');
    });
});
