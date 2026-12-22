// States moved on in waves (Rikyu Builder specification, Sheet): a state
// whose Next value reaches a used input through formula shapes moves with
// it, and a state that reads a state the use changed moves in the wave
// after it, so a ripple counter of three toggles counts a button's presses
// in both languages.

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

type Shape = { name: string; kind: string; text: string; next?: string };

/** A one-sheet workbook of `shapes` in `language`, laid out in a row. */
const book = (language: string, shapes: readonly Shape[]): unknown => ({
    grid: 8,
    sheets: [{
        name: 'Sheet1',
        orientation: 'landscape',
        language,
        cards: shapes.map((shape, index) => ({
            name: shape.name,
            x: 16 + index * 104,
            y: 16,
            rows: 4,
            columns: 12,
            corners: 4,
            align: { across: 'center', down: 'middle' },
            style: {},
            cell: { kind: shape.kind, text: shape.text, ...(shape.kind === 'button' ? { presses: 0 } : {}) },
            ...(shape.next ? { next: shape.next } : {})
        }))
    }]
});

const counters: Record<'Ajisai' | 'Lua', Shape[]> = {
    Ajisai: [
        { name: 'pulse', kind: 'button', text: 'Pulse' },
        // An input read through a formula shape moves the state in the first wave.
        { name: 'p2', kind: 'formula', text: 'pulse' },
        { name: 'seen', kind: 'state', text: '0', next: 'p2 DROP seen 1 ADD' },
        { name: 'q0', kind: 'state', text: 'FALSE', next: 'pulse DROP q0 NOT' },
        // A state read through a formula shape moves the reader in the next wave.
        { name: 'n0', kind: 'formula', text: 'q0 NOT' },
        { name: 'q1', kind: 'state', text: 'FALSE', next: 'n0 q1 NOT q1 CHOOSE' },
        { name: 'q2', kind: 'state', text: 'FALSE', next: 'q1 NOT q2 NOT q2 CHOOSE' }
    ],
    Lua: [
        { name: 'pulse', kind: 'button', text: 'Pulse' },
        { name: 'p2', kind: 'formula', text: 'pulse' },
        { name: 'seen', kind: 'state', text: '0', next: 'p2 and seen + 1' },
        { name: 'q0', kind: 'state', text: 'false', next: 'pulse and not q0' },
        { name: 'n0', kind: 'formula', text: 'not q0' },
        { name: 'q1', kind: 'state', text: 'false', next: 'choose(n0, not q1, q1)' },
        { name: 'q2', kind: 'state', text: 'false', next: 'choose(not q1, not q2, q2)' }
    ]
};

describe('states moved on in waves', () => {
    for (const language of ['Ajisai', 'Lua'] as const) {
        it(`counts presses with a ripple counter in ${language}`, () => {
            const counter = new Workbook(book(language, counters[language]), guests[language]);
            const bits = (): string => ['q2', 'q1', 'q0'].map((name) => (counter.shown()[`Sheet1.${name}`] === 'TRUE' ? '1' : '0')).join('');
            const counted: string[] = [];
            for (let press = 1; press <= 8; press += 1) {
                counter.press('Sheet1.pulse');
                counted.push(bits());
            }
            expect(counted).toEqual(['001', '010', '011', '100', '101', '110', '111', '000']);
            expect(counter.shown()['Sheet1.seen']).toBe('8');
        });
    }
});
