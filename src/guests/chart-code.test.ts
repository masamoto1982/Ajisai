// The chart code a sheet's back adds to the shared code (Add chart code),
// in Ajisai and in Lua: each reads as shared code, draws the same chart,
// and is not added over a definition of the same name.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import type { GuestLanguage, GuestValue } from '../rikyu-builder/guest-language';
import { readDrawing, type Drawing } from '../rikyu-builder/draw-items';
import { showValue } from '../rikyu-builder/value-display';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

let ajisai: GuestLanguage;
let lua: GuestLanguage;
beforeAll(async () => {
    ajisai = ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter);
    lua = await loadLuaGuest();
    expect(ajisai.setLibrary!(ajisai.chartCode!.code)).toBeNull();
    expect(lua.setLibrary!(lua.chartCode!.code)).toBeNull();
});

const drawn = (guest: GuestLanguage, text: string): Drawing => {
    const value = guest.evaluate(text, {}) as GuestValue | { error: string };
    if ('error' in value) throw new Error(value.error);
    const drawing = readDrawing(value, (each) => showValue(each));
    if (!drawing) throw new Error(`not a drawing: ${showValue(value)}`);
    return drawing;
};
const rounded = (drawing: Drawing): unknown => JSON.parse(JSON.stringify(drawing.items, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));

describe('the chart code', () => {
    it('finds a step of 1, 2 or 5 times a power of ten', () => {
        for (const [max, step] of [[93, 20], [0.37, 0.1], [12, 5], [1000, 200]] as const) {
            expect(showValue(ajisai.evaluate(`${max} 5 NICE-STEP`, {}) as GuestValue)).toBe(String(step));
            expect(Number(showValue(lua.evaluate(`nice_step(${max}, 5)`, {}) as GuestValue))).toBeCloseTo(step, 12);
        }
    });
    it('draws a bar chart, NIL as no bar, with the same picture in both languages', () => {
        const a = drawn(ajisai, "[ 1200 NIL 3400 2650 ] [ 'Jan' 'Feb' 'Mar' 'Apr' ] BAR-CHART");
        const l = drawn(lua, 'bar_chart({1200, nil, 3400, 2650}, {"Jan", "Feb", "Mar", "Apr"})');
        expect(a.problems).toEqual([]);
        expect(a.view).toEqual([400, 240]);
        expect(rounded(a)).toEqual(rounded(l));
        const labels = a.items.flatMap((item) => (item.kind === 'text' && item.align === 'right' ? [item.text] : []));
        expect(labels).toEqual(['0', '1,000', '2,000', '3,000', '4,000']);
        expect(a.items.filter((item) => item.kind === 'rect' && item.fill !== null)).toHaveLength(4);
    });
    it('breaks a line chart where a value is NIL', () => {
        const a = drawn(ajisai, '[ 3 5 NIL 4 6 ] NIL LINE-CHART');
        const line = a.items.find((item) => item.kind === 'path' && item.width === 2);
        expect(line?.kind === 'path' && line.points.filter(Number.isNaN)).toHaveLength(2);
        // Lua cannot hold nil in a List, so it draws one path for each run of values.
        const l = drawn(lua, 'line_chart({3, 5, nil, 4, 6})');
        expect(l.items.filter((item) => item.kind === 'path' && item.width === 2)).toHaveLength(2);
    });
    it('draws a meter with its value written by NUMBER-TEXT', () => {
        for (const [guest, text] of [[() => ajisai, '1234.5 0 2000 1 METER'], [() => lua, 'meter(1234.5, 0, 2000, 1)']] as const) {
            const meter = drawn(guest(), text);
            expect(meter.items.find((item) => item.kind === 'text')).toMatchObject({ text: '1,234.5' });
            const filled = meter.items.find((item) => item.kind === 'rect' && item.fill !== null && item.line === null);
            expect(filled?.kind === 'rect' ? filled.w : null).toBeCloseTo(123.45, 9);
        }
    });
    it('says which of its names shared code already defines', () => {
        expect(ajisai.chartCode!.definedIn("[ 2 MUL ] 'TWICE' DEF")).toEqual([]);
        expect(ajisai.chartCode!.definedIn("[ DROP ] 'bar-chart' DEF\n[ ] 'BAR-CHARTS' DEF")).toEqual(['BAR-CHART']);
        expect(ajisai.chartCode!.definedIn(ajisai.chartCode!.code)).toEqual(ajisai.chartCode!.names);
        expect(lua.chartCode!.definedIn('function twice(n) return n * 2 end\nlocal x = M.meter')).toEqual([]);
        expect(lua.chartCode!.definedIn('function meter(v) end\nbar_chart = nil\nM.line_chart = 1')).toEqual(['bar_chart', 'meter']);
        expect(lua.chartCode!.definedIn(lua.chartCode!.code)).toEqual(lua.chartCode!.names);
    });
});
