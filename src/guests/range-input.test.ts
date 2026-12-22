// Sliders and knobs in each language: a range written as that language
// writes a List, the value at a notch worked out exactly in Ajisai.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import type { GuestLanguage } from '../rikyu-builder/guest-language';
import { evaluateShapes, type EngineShape } from '../rikyu-builder/sheet-engine';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

let guests: Record<'Ajisai' | 'Lua', GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

const slider = (text: string, notch: number): EngineShape => ({ id: 'f', name: 'fader', sheet: 'Sheet1', cell: { kind: 'slider', text, notch } });

describe('slider ranges in each language', () => {
    it('steps by 1/100 exactly in Ajisai', () => {
        const results = evaluateShapes([slider('[ 0 1 0.01 ]', 30)], guests.Ajisai);
        expect(results.get('f')).toEqual({ value: { t: 'num', n: '3', d: '10' } });
    });

    it('reads a Lua table as the range, a whole-number range staying whole', () => {
        expect(evaluateShapes([slider('{0, 10}', 4)], guests.Lua).get('f')).toEqual({ value: { t: 'num', n: '4', d: '1' } });
        const fine = evaluateShapes([slider('{0, 1, 0.25}', 3)], guests.Lua).get('f');
        expect(fine?.value).toMatchObject({ t: 'float', v: 0.75 });
    });

    it('steps a Lua range of short decimals as written, so 0.7 equals 0.7 (G-01)', () => {
        const rel: EngineShape = { id: 'r', name: 'same', sheet: 'Sheet1', cell: { kind: 'formula', text: 'fader == 0.7' } };
        const results = evaluateShapes([slider('{0, 2, 0.01}', 70), rel], guests.Lua);
        expect(results.get('f')?.value).toMatchObject({ t: 'float', v: 0.7 });
        expect(results.get('r')?.value).toMatchObject({ t: 'bool', v: true });
    });

    it('takes the range from another shape', () => {
        const top: EngineShape = { id: 't', name: 'top', sheet: 'Sheet1', cell: { kind: 'formula', text: '[ 20 8000 10 ]' } };
        const knob: EngineShape = { id: 'k', name: 'cutoff', sheet: 'Sheet1', cell: { kind: 'knob', text: 'top', notch: 3 } };
        expect(evaluateShapes([top, knob], guests.Ajisai).get('k')).toEqual({ value: { t: 'num', n: '50', d: '1' } });
    });
});

describe('XY pads in each language', () => {
    const pad = (text: string): EngineShape => ({ id: 'p', name: 'pad', sheet: 'Sheet1', cell: { kind: 'pad', text, notch: 30, notchY: 5, touching: true } });

    it('is a Record {x, y, held} that a formula reads by its keys', () => {
        const x: EngineShape = { id: 'x', name: 'across', sheet: 'Sheet1', cell: { kind: 'formula', text: "pad 'x' GET" } };
        const held: EngineShape = { id: 'h', name: 'down', sheet: 'Sheet1', cell: { kind: 'formula', text: "pad 'held' GET" } };
        const results = evaluateShapes([pad('[ [ 20 8000 10 ] [ 0 1 0.01 ] ]'), x, held], guests.Ajisai);
        expect(results.get('x')?.value).toMatchObject({ t: 'num', n: '320', d: '1' });
        expect(results.get('h')?.value).toMatchObject({ t: 'bool', v: true });
    });

    it('reads in Lua as a table', () => {
        const y: EngineShape = { id: 'y', name: 'up', sheet: 'Sheet1', cell: { kind: 'formula', text: 'pad.y * 2' } };
        const results = evaluateShapes([pad('{0, 10}'), y], guests.Lua);
        expect(results.get('y')?.value).toMatchObject({ t: 'num', n: '10', d: '1' });
    });
});
