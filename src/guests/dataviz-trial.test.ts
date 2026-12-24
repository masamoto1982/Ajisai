// Trial 3 (data visualisation): a name a formula binds is its own, never a
// shape's, in both languages (V-01).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

const card = (name: string, text: string, x: number): unknown => ({
    name, x, y: 16, rows: 4, columns: 12, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'formula', text }
});
const book = (language: string, cards: unknown[]): unknown => ({
    grid: 8, sheets: [{ name: 'Sheet1', orientation: 'landscape', language, cards }]
});
const ajisai = (): ReturnType<typeof ajisaiGuest> => ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter);

describe('V-01: a name the formula binds is not a shape it reads', () => {
    it('Ajisai: BIND wins over a shape of the same name', () => {
        const shown = new Workbook(book('Ajisai', [card('exact', '925', 16), card('sum', "5 'exact' BIND exact exact ADD", 128)]), ajisai()).shown();
        expect(shown['Sheet1.sum']).toBe('10');
    });
    it('Ajisai: a Vector of names bound, and names written in another case', () => {
        const cards = [
            card('n', '1000', 16),
            card('pairs', "[ 'a' 'b' ] [ 3 4 ] RECORD", 128),
            card('ticks', "pairs ENTRIES [ 'K' 'V' ] BIND V 0 [ MAX ] FOLD 'N' BIND 0 n RANGE LENGTH", 240)
        ];
        const shown = new Workbook(book('Ajisai', cards), ajisai()).shown();
        expect(shown['Sheet1.ticks']).toBe('5');
    });
    it('Ajisai: the guest answers which names the formula binds', () => {
        expect(ajisai().read("x 'N' BIND N 2 MUL")).toEqual({ names: ['x'], bound: ['N'], plain: false });
    });
    it('Lua: a local is the formula\'s own too', async () => {
        const lua = await loadLuaGuest();
        const shown = new Workbook(book('Lua', [card('exact', '925', 16), card('sum', 'local exact = 5; return exact + exact', 128)]), lua).shown();
        expect(shown['Sheet1.sum']).toBe('10');
        expect(lua.read('local exact = 5; return exact + exact')).toMatchObject({ names: [], bound: ['exact'] });
    });
});
