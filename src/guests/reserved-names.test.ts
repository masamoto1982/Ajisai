// A workbook saved before a common function took its name opens, the
// shape of that name saying to rename it, in both languages.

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
const book = (language: string, name: string): unknown => ({
    grid: 8, sheets: [{ name: 'Sheet1', orientation: 'landscape', language, cards: [card(name, '5', 16)] }]
});

describe('a shape named as a common function is now named', () => {
    it('opens in Ajisai, saying to rename it', () => {
        const shown = new Workbook(book('Ajisai', 'LATEST'), ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter)).shown();
        expect(shown['Sheet1.LATEST']).toMatch(/rename this shape/u);
    });
    it('opens in Lua, saying to rename it', async () => {
        const shown = new Workbook(book('Lua', 'latest'), await loadLuaGuest()).shown();
        expect(shown['Sheet1.latest']).toMatch(/rename this shape/u);
    });
});
