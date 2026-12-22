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

    it('takes the range from another shape', () => {
        const top: EngineShape = { id: 't', name: 'top', sheet: 'Sheet1', cell: { kind: 'formula', text: '[ 20 8000 10 ]' } };
        const knob: EngineShape = { id: 'k', name: 'cutoff', sheet: 'Sheet1', cell: { kind: 'knob', text: 'top', notch: 3 } };
        expect(evaluateShapes([top, knob], guests.Ajisai).get('k')).toEqual({ value: { t: 'num', n: '50', d: '1' } });
    });
});
