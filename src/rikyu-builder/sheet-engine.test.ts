// How Rikyu Builder works a workbook out, whatever the language: references
// by name, in the order they need, circular references and errors passed
// on, labels decided once. The guest here is a toy postfix language that
// knows `ADD` and `MUL` and integers, so nothing below depends on Ajisai.

import { describe, expect, it } from 'vitest';
import type { GuestLanguage, GuestValue } from './guest-language';
import { evaluateShapes, isPlainText, keysValue, randomStream, serialValue, SheetEngine, type EngineShape, type ShapeResult } from './sheet-engine';

const WORDS = new Set(['ADD', 'MUL']);
const words = (text: string): string[] => text.trim().split(/\s+/u).filter((word) => word !== '');

const toy: GuestLanguage = {
    name: 'Toy',
    read: (text) => {
        if (text.includes('(')) return { error: 'Toy has no parentheses' };
        const all = words(text);
        const names = all.filter((word) => !/^-?[0-9]+$/u.test(word) && !WORDS.has(word.toUpperCase()));
        return { names: [...new Set(names)], plain: all.length > 0 && names.length === all.length };
    },
    evaluate: (text, values) => {
        const stack: bigint[] = [];
        for (const word of words(text)) {
            if (/^-?[0-9]+$/u.test(word)) stack.push(BigInt(word));
            else if (WORDS.has(word.toUpperCase())) {
                const b = stack.pop();
                const a = stack.pop();
                if (a === undefined || b === undefined) return { error: `${word} needs two numbers` };
                stack.push(word.toUpperCase() === 'ADD' ? a + b : a * b);
            } else {
                const value = values[word];
                if (value?.t !== 'num') return { error: `Unknown word: ${word}` };
                stack.push(BigInt(value.n));
            }
        }
        if (stack.length !== 1) return { error: `leaves ${stack.length}` };
        return { t: 'num', n: String(stack[0]), d: '1' };
    },
    rename: (text) => text,
    reserved: (name) => WORDS.has(name.toUpperCase())
};

let ids = 0;
const shape = (name: string, text: string | null, kind: 'formula' | 'text' = 'formula', sheet = 'Sheet1'): EngineShape => ({
    id: `s${(ids += 1)}`,
    name,
    sheet,
    cell: text === null ? null : { kind, text }
});

const shown = (shapes: EngineShape[]): Record<string, string | undefined> => {
    const results = evaluateShapes(shapes, toy);
    return Object.fromEntries(shapes.map((each) => {
        const result = results.get(each.id)!;
        const value: GuestValue | undefined = result.value;
        return [each.name, result.error ?? (value?.t === 'num' ? value.n : value?.t === 'str' ? value.v : value?.t)];
    }));
};

describe('working a workbook out', () => {
    it('reads shapes by name, in the order their references need', () => {
        expect(shown([
            shape('total', 'price qty MUL'),
            shape('price', '120'),
            shape('qty', '3'),
            shape('more', 'TOTAL 1 add')
        ])).toEqual({ total: '360', price: '120', qty: '3', more: '361' });
    });

    it('reads a shape through its sheet, and only through the sheet it stands on', () => {
        expect(shown([
            shape('price', '120', 'formula', 'Data'),
            shape('a', 'Data.price 2 MUL', 'formula', 'Sheet1'),
            shape('b', 'Sheet1.price', 'formula', 'Sheet1')
        ])).toEqual({ price: '120', a: '240', b: "Sheet1 has no shape named 'price'" });
    });

    it('passes an error on, and finds a circular reference', () => {
        expect(shown([
            shape('bad', '1 ADD'),
            shape('reader', 'bad 1 ADD'),
            shape('a', 'b 1 ADD'),
            shape('b', 'a 1 ADD'),
            shape('self', 'self'),
            shape('unknown', 'nothing 1 ADD'),
            shape('odd', '(1)')
        ])).toEqual({
            bad: 'ADD needs two numbers',
            reader: 'Refers to bad, which has an error',
            a: 'Circular reference',
            b: 'Circular reference',
            self: 'Circular reference',
            unknown: 'Unknown word: nothing',
            odd: "Toy has no parentheses (to show it as text, write it in quotes: 'like this')"
        });
    });

    it('names another sheet\'s shape in error with its sheet, and one on its own sheet alone (M-04)', () => {
        expect(shown([
            shape('onhand', '1 ADD', 'formula', 'Stock'),
            shape('lines', 'stock.onhand 2 MUL', 'formula', 'Orders'),
            shape('onhand', '1 ADD', 'formula', 'Orders'),
            shape('here', 'onhand 2 MUL', 'formula', 'Orders')
        ])).toMatchObject({ lines: 'Refers to Stock.onhand, which has an error', here: 'Refers to onhand, which has an error' });
    });

    it('says a formula that fails reading a deleted sheet or shape reads what was deleted', () => {
        const engine = new SheetEngine(toy);
        engine.gone = new Map([['SHEET2', 'sheet'], ['COST', 'shape']]);
        const results = engine.update([
            { id: 'x', name: 'x', sheet: 'Sheet1', cell: { kind: 'formula', text: 'Sheet2.cost 2 MUL' } },
            { id: 'y', name: 'y', sheet: 'Sheet1', cell: { kind: 'formula', text: 'cost 2 MUL' } }
        ]).results;
        expect(results.get('x')?.error).toBe('The sheet Sheet2 was deleted; this formula reads Sheet2.cost');
        expect(results.get('y')?.error).toBe('The shape cost was deleted; this formula reads it');
    });

    it('gives a state\'s Next value RANDOM from its seed, the same seed the same number, and the seed it moves on with', () => {
        const state = (seed: number): EngineShape => ({ id: 's', name: 'game', sheet: 'Sheet1', cell: { kind: 'state', text: '1' }, seed, extras: [['next', 'RANDOM']] });
        const next = (seed: number) => new SheetEngine(toy).update([state(seed)], {}, new Set(['s'])).extras.get('s')?.get('next');
        const first = randomStream(7);
        const drawn = first.draw();
        expect(next(7)).toEqual({ value: expect.objectContaining({ t: 'num' }), seed: first.seed });
        // RANDOM is drawn / 2^32 in lowest terms; the toy gives back its numerator.
        let numerator = drawn;
        while (numerator !== 0 && numerator % 2 === 0) numerator /= 2;
        expect((next(7)!.value as { n: string }).n).toBe(String(numerator));
        expect(next(7)).toEqual(next(7));
        expect(next(8)).not.toEqual(next(7));
        // A shape's own formula has no RANDOM.
        const plain = new SheetEngine(toy).update([{ id: 'x', name: 'x', sheet: 'Sheet1', cell: { kind: 'formula', text: 'RANDOM' } }]).results.get('x');
        expect(plain).toEqual({ error: 'Unknown word: RANDOM' });
    });

    it('gives a clock its ticks and a keys shape the keys held and just pressed', () => {
        const results = new SheetEngine(toy).update([
            { id: 'c', name: 'tick', sheet: 'Sheet1', cell: { kind: 'clock', text: '60', ticks: 3 } },
            { id: 'k', name: 'pad', sheet: 'Sheet1', cell: { kind: 'keys', text: '', keysHeld: ['ArrowLeft'], keysPressed: ['Space'] } }
        ]).results;
        expect(results.get('c')).toEqual({ value: { t: 'num', n: '3', d: '1' } });
        expect(results.get('k')).toEqual({ value: keysValue(['ArrowLeft'], ['Space']) });
    });

    it('gives a serial port NIL while closed and {line, count} while open', () => {
        const engine = new SheetEngine(toy);
        const closed = engine.update([{ id: 's', name: 'port', sheet: 'Sheet1', cell: { kind: 'serial', text: '9600' } }]).results;
        expect(closed.get('s')).toEqual({ value: { t: 'nil' } });
        const opened = engine.update([{ id: 's', name: 'port', sheet: 'Sheet1', cell: { kind: 'serial', text: '9600', serialOpen: true, serialCount: 0 } }]).results;
        expect(opened.get('s')).toEqual({ value: serialValue(undefined, 0) });
        const sent = engine.update([{ id: 's', name: 'port', sheet: 'Sheet1', cell: { kind: 'serial', text: '9600', serialOpen: true, serialLine: 'T=21', serialCount: 2 } }]).results;
        expect(sent.get('s')).toEqual({
            value: { t: 'record', entries: [[{ t: 'str', v: 'line' }, { t: 'str', v: 'T=21' }], [{ t: 'str', v: 'count' }, { t: 'num', n: '2', d: '1' }]] }
        });
    });

    it('reads a name alone on its own sheet, and another sheet\'s shape of the same name through it (K-01)', () => {
        const results = new SheetEngine(toy).update([
            { id: 'p1', name: 'price', sheet: 'Sheet1', cell: { kind: 'formula', text: '10' } },
            { id: 'p2', name: 'price', sheet: 'Sheet2', cell: { kind: 'formula', text: '20' } },
            { id: 't1', name: 'total', sheet: 'Sheet1', cell: { kind: 'formula', text: 'price 2 MUL' } },
            { id: 't2', name: 'total', sheet: 'Sheet2', cell: { kind: 'formula', text: 'price Sheet1.price ADD' } }
        ]).results;
        expect([results.get('t1')?.value, results.get('t2')?.value]).toEqual([{ t: 'num', n: '20', d: '1' }, { t: 'num', n: '30', d: '1' }]);
    });

    it('holds text as typed, an empty shape as NIL, and refuses a name the language uses', () => {
        expect(shown([
            shape('label', ' Unit price ', 'text'),
            shape('empty', null),
            shape('reads', 'empty'),
            shape('Mul', '3')
        ])).toEqual({ label: 'Unit price', empty: 'nil', reads: 'Unknown word: empty', Mul: "'Mul' already means something in Toy; rename this shape" });
    });
});

describe('telling text from a formula', () => {
    it('is text when the language reads plain words, the first no shape\'s name; never what it cannot read', () => {
        const names = new Set(['PRICE', 'COST']);
        expect(isPlainText('Unit cost', names, toy)).toBe(true);
        expect(isPlainText('Unit price', names, toy)).toBe(true);
        expect(isPlainText('Total', names, toy)).toBe(true);
        expect(isPlainText('price', names, toy)).toBe(false);
        expect(isPlainText('price FOO', names, toy)).toBe(false);
        expect(isPlainText('price 2 MUL', names, toy)).toBe(false);
        expect(isPlainText('42', names, toy)).toBe(false);
        expect(isPlainText('(a note)', names, toy)).toBe(false);
    });

    it('is text, naming that value, when it is a JSON object or array, whatever the language reads', () => {
        expect(isPlainText('{"price": 120}', new Set(), toy)).toBe(true);
        expect(isPlainText('[1, 2]', new Set(), toy)).toBe(true);
        const results = evaluateShapes([shape('order', ' {"qty": 3, "price": 0.1} ', 'text')], toy);
        expect([...results.values()][0]?.value).toEqual({
            t: 'record',
            entries: [[{ t: 'str', v: 'qty' }, { t: 'num', n: '3', d: '1' }], [{ t: 'str', v: 'price' }, { t: 'num', n: '1', d: '10' }]]
        });
    });
});

describe('working only what a change reaches', () => {
    const counted = (): { guest: GuestLanguage; reads: () => number } => {
        let reads = 0;
        return { guest: { ...toy, read: (text) => ((reads += 1), toy.read(text)) }, reads: () => reads };
    };
    const edit = (shapes: EngineShape[], name: string, text: string | null, kind: 'formula' | 'text' = 'formula'): EngineShape[] =>
        shapes.map((each) => (each.name === name ? { ...each, cell: text === null ? null : { kind, text } } : each));
    const plain = (results: Map<string, ShapeResult>): Record<string, unknown> =>
        Object.fromEntries([...results].map(([id, result]) => [id, result.error ?? JSON.stringify(result.value)]));

    it('works out again only the edited shape and those that read it', () => {
        const { guest } = counted();
        const engine = new SheetEngine(guest);
        let shapes = [shape('a', '1'), shape('b', 'a 1 ADD'), shape('c', 'b 2 MUL'), shape('lone', '7')];
        engine.update(shapes);
        expect(engine.evaluations).toBe(4);
        shapes = edit(shapes, 'a', '5');
        const { results, changed } = engine.update(shapes);
        expect(engine.evaluations).toBe(7);
        expect(changed).toEqual(new Set([shapes[0]!.id, shapes[1]!.id, shapes[2]!.id]));
        expect(results.get(shapes[2]!.id)?.value).toMatchObject({ n: '12' });
    });

    it('stops where a value comes out the same, keeping the very result', () => {
        const engine = new SheetEngine(toy);
        let shapes = [shape('a', '1'), shape('zero', 'a 0 MUL'), shape('after', 'zero 1 ADD')];
        const first = engine.update(shapes).results;
        shapes = edit(shapes, 'a', '9');
        const { results, changed } = engine.update(shapes);
        expect(engine.evaluations).toBe(5);
        expect(changed).toEqual(new Set([shapes[0]!.id]));
        expect(results.get(shapes[2]!.id)).toBe(first.get(shapes[2]!.id));
    });

    it('does nothing when nothing changed, and asks the language to read a text once', () => {
        const { guest, reads } = counted();
        const engine = new SheetEngine(guest);
        const shapes = [shape('a', '1'), shape('b', 'a 1 ADD')];
        engine.update(shapes);
        const { changed } = engine.update(shapes.map((each) => ({ ...each })));
        expect(engine.evaluations).toBe(2);
        expect(changed.size).toBe(0);
        expect(reads()).toBe(2);
    });

    it('works a reader out again when the name it reads comes to be a shape, or stops being one', () => {
        const engine = new SheetEngine(toy);
        let shapes = [shape('reader', 'x 1 ADD')];
        expect(engine.update(shapes).results.get(shapes[0]!.id)?.error).toBe('Unknown word: x');
        shapes = [...shapes, shape('x', '4')];
        expect(engine.update(shapes).results.get(shapes[0]!.id)?.value).toMatchObject({ n: '5' });
        shapes = shapes.map((each) => (each.name === 'x' ? { ...each, name: 'y' } : each));
        expect(engine.update(shapes).results.get(shapes[0]!.id)?.error).toBe('Unknown word: x');
    });

    it('works everything out again after a reset', () => {
        const engine = new SheetEngine(toy);
        const shapes = [shape('a', '1'), shape('b', 'a 1 ADD')];
        engine.update(shapes);
        engine.reset();
        const { changed } = engine.update(shapes);
        expect(engine.evaluations).toBe(4);
        expect(changed.size).toBe(2);
    });

    it('comes to what working everything out from nothing comes to, edit after edit', () => {
        let seed = 12345;
        const random = (n: number): number => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return seed % n;
        };
        const names = ['p', 'q', 'r', 's', 't', 'u', 'v', 'w'];
        let shapes = names.map((name) => shape(name, '1'));
        const engine = new SheetEngine(toy);
        for (let step = 0; step < 400; step += 1) {
            const target = names[random(names.length)]!;
            const choice = random(6);
            const text =
                choice === 0 ? String(random(5)) :
                choice === 1 ? null :
                choice === 2 ? `${names[random(names.length)]} ${names[random(names.length)]} ADD` :
                choice === 3 ? `${names[random(names.length)]} 0 MUL` :
                choice === 4 ? 'ADD' : `${names[random(names.length)]} 2 MUL`;
            shapes = edit(shapes, target, text);
            if (random(10) === 0) {
                const index = random(shapes.length);
                const renamed = shapes[index]!.name === names[index] ? `${names[index]}x` : names[index]!;
                shapes = shapes.map((each, at) => (at === index ? { ...each, name: renamed } : each));
            }
            expect(plain(engine.update(shapes).results)).toEqual(plain(evaluateShapes(shapes, toy)));
        }
    });
});

describe('inputs and extra formulas', () => {
    it('reads a Text shape as its characters as typed, never a date, JSON or a formula (R4)', () => {
        const at = (id: string, name: string, cell: EngineShape['cell']): EngineShape => ({ id, name, sheet: 'Sheet1', cell });
        const results = evaluateShapes([
            at('a', 'zip', { kind: 'string', text: '100-0001' }), at('b', 'day', { kind: 'string', text: '2023-12-02' }),
            at('c', 'json', { kind: 'string', text: ' [1, 2] ' }), at('d', 'none', { kind: 'string', text: '' })
        ], toy);
        expect(['a', 'b', 'c', 'd'].map((id) => results.get(id)!.value)).toEqual([
            { t: 'str', v: '100-0001' }, { t: 'str', v: '2023-12-02' }, { t: 'str', v: ' [1, 2] ' }, { t: 'nil' }
        ]);
    });

    it('reads a checkbox as a truth value and a dropdown as its choice, NIL before one is made', () => {
        const box: EngineShape = { id: 'box', name: 'done', sheet: 'Sheet1', cell: { kind: 'checkbox', text: '', checked: true } };
        const pick: EngineShape = { id: 'pick', name: 'size', sheet: 'Sheet1', cell: { kind: 'dropdown', text: '', choice: { t: 'num', n: '3', d: '1' } } };
        const none: EngineShape = { id: 'none', name: 'blank', sheet: 'Sheet1', cell: { kind: 'dropdown', text: '', choice: null } };
        const results = evaluateShapes([box, pick, none, shape('twice', 'size size ADD')], toy);
        expect(results.get('box')!.value).toEqual({ t: 'bool', v: true });
        expect(results.get('pick')!.value).toEqual({ t: 'num', n: '3', d: '1' });
        expect(results.get('none')!.value).toEqual({ t: 'nil' });
        expect([...results.values()].at(-1)!.value).toMatchObject({ n: '6' });
    });

    it('reads a board as the square last clicked and a state as its start until it has moved on', () => {
        const engine = new SheetEngine(toy);
        const board: EngineShape = { id: 'b', name: 'view', sheet: 'Sheet1', cell: { kind: 'board', text: 'count', pick: null } };
        const start = shape('start', '5');
        const state = (held?: GuestValue): EngineShape => ({
            id: 'c', name: 'count', sheet: 'Sheet1', cell: { kind: 'state', text: 'start', ...(held ? { held } : {}) }, extras: [['next', 'count 1 ADD']]
        });
        const asked = new Set(['c']);
        let worked = engine.update([board, start, state()], {}, asked);
        expect(worked.results.get('b')!.value).toEqual({ t: 'nil' });
        expect(worked.results.get('c')!.value).toMatchObject({ n: '5' });
        expect(worked.extras.get('c')!.get('next')!.value).toMatchObject({ n: '6' });
        worked = engine.update([board, start, state({ t: 'num', n: '6', d: '1' })], {}, asked);
        expect(worked.results.get('c')!.value).toMatchObject({ n: '6' });
        expect(worked.extras.get('c')!.get('next')!.value).toMatchObject({ n: '7' });
    });

    it('lets only a Next value read the workbook\'s own values, such as TRIGGER, working it out again when they change', () => {
        const engine = new SheetEngine(toy);
        const button: EngineShape = { id: 'r', name: 'reset', sheet: 'Sheet1', cell: { kind: 'button', text: 'New', presses: 2 } };
        const state: EngineShape = { id: 's', name: 'game', sheet: 'Sheet1', cell: { kind: 'state', text: '1' }, extras: [['next', 'TRIGGER'], ['rule0', 'TRIGGER']] };
        // The toy language knows numbers only: the workbook's TRIGGER is given as one.
        const n = (v: string): GuestValue => ({ t: 'num', n: v, d: '1' });
        let worked = engine.update([button, state], { TRIGGER: n('7') }, new Set(['s']));
        expect(worked.results.get('r')!.value).toMatchObject({ n: '2' });
        expect(worked.extras.get('s')!.get('next')!.value).toEqual(n('7'));
        expect(worked.extras.get('s')!.get('rule0')!.error).toBeDefined();
        worked = engine.update([button, state], { TRIGGER: n('8') }, new Set(['s']));
        expect(worked.extras.get('s')!.get('next')!.value).toEqual(n('8'));
    });

    it('works a state\'s Next value out only when asked for, so changing a shape no state moves on from costs nothing there (R1)', () => {
        const engine = new SheetEngine(toy);
        const start = shape('start', '5');
        const other = (text: string): EngineShape => ({ id: 'o', name: 'other', sheet: 'Sheet1', cell: { kind: 'formula', text } });
        const state: EngineShape = { id: 'c', name: 'count', sheet: 'Sheet1', cell: { kind: 'state', text: 'start' }, extras: [['next', 'count start ADD'], ['rule0', 'count 9 ADD']] };
        let worked = engine.update([start, other('1'), state]);
        expect(worked.extras.get('c')!.has('next')).toBe(false);
        expect(worked.extras.get('c')!.get('rule0')!.value).toMatchObject({ n: '14' });
        // An unrelated shape changed: only it is worked out again, the Next value not at all.
        let before = engine.evaluations;
        worked = engine.update([start, other('2'), state]);
        expect(engine.evaluations - before).toBe(1);
        expect(worked.changed).toEqual(new Set(['o']));
        // Asked for, as when an input it reads is used, it is worked out from the values as they stand.
        before = engine.evaluations;
        worked = engine.update([start, other('2'), state], {}, new Set(['c']));
        expect(engine.evaluations - before).toBe(1);
        expect(worked.extras.get('c')!.get('next')!.value).toMatchObject({ n: '10' });
        expect(worked.changed).toEqual(new Set(['c']));
        // Not asked for again, it is let go; asked for later, it is worked out afresh from what it reads then.
        engine.update([start, other('3'), state]);
        const later = shape('start', '6');
        worked = engine.update([{ ...later, id: start.id }, other('3'), state], {}, new Set(['c']));
        expect(worked.extras.get('c')!.get('next')!.value).toMatchObject({ n: '12' });
    });

    it('works extra formulas out after every value, reading the shape itself and others, and again only when what they read changes', () => {
        const engine = new SheetEngine(toy);
        const price = shape('price', '5');
        const pick = (choice: string, options: string): EngineShape => ({
            id: 'pick', name: 'size', sheet: 'Sheet1',
            cell: { kind: 'dropdown', text: options, choice: { t: 'num', n: choice, d: '1' } },
            extras: [['options', options]]
        });
        let worked = engine.update([price, pick('2', 'price size MUL')]);
        expect(worked.extras.get('pick')!.get('options')!.value).toMatchObject({ n: '10' });
        const before = engine.evaluations;
        worked = engine.update([price, pick('2', 'price size MUL')]);
        expect(engine.evaluations).toBe(before);
        expect(worked.changed.size).toBe(0);
        // Its own value changed: the extra reads it, so it is worked out again.
        worked = engine.update([price, pick('3', 'price size MUL')]);
        expect(worked.extras.get('pick')!.get('options')!.value).toMatchObject({ n: '15' });
        expect(worked.changed.has('pick')).toBe(true);
        // Another shape it reads changed.
        worked = engine.update([{ ...price, cell: { kind: 'formula', text: '7' } }, pick('3', 'price size MUL')]);
        expect(worked.extras.get('pick')!.get('options')!.value).toMatchObject({ n: '21' });
        // An extra no shape reads: a shape reading the dropdown is no circle.
        worked = engine.update([price, pick('3', 'nothing')]);
        expect(worked.extras.get('pick')!.get('options')!.error).toMatch(/Unknown word/u);
    });
});

describe('extra formulas taken away', () => {
    it('says the shape changed when its last extra formula is gone', () => {
        const engine = new SheetEngine(toy);
        const one: EngineShape = { id: 'one', name: 'one', sheet: 'Sheet1', cell: { kind: 'formula', text: '1' }, extras: [['rule0', 'one 1 ADD']] };
        expect(engine.update([one]).extras.get('one')!.get('rule0')!.value).toMatchObject({ n: '2' });
        const worked = engine.update([{ ...one, extras: undefined }]);
        expect(worked.changed.has('one')).toBe(true);
        expect(worked.extras.has('one')).toBe(false);
    });
});

describe('a language for each sheet', () => {
    // A second toy, writing `PLUS` for ADD, so which language read a formula shows.
    const other: GuestLanguage = {
        ...toy,
        name: 'Other',
        read: (text) => toy.read(text.replace(/\bPLUS\b/gu, 'ADD')),
        evaluate: (text, values) => toy.evaluate(text.replace(/\bPLUS\b/gu, 'ADD'), values)
    };

    it('works each sheet out in its own language, values crossing between them', () => {
        const languageOf = new Map([['A', toy], ['B', other]]);
        const engine = new SheetEngine((shape) => languageOf.get(shape.sheet)!);
        const price = { id: 'price', name: 'price', sheet: 'A', cell: { kind: 'formula' as const, text: '2 3 ADD' } };
        const total = { id: 'total', name: 'total', sheet: 'B', cell: { kind: 'formula' as const, text: 'A.price 1 PLUS' } };
        const first = engine.update([price, total]);
        expect(first.results.get('price')?.value).toEqual({ t: 'num', n: '5', d: '1' });
        expect(first.results.get('total')?.value).toEqual({ t: 'num', n: '6', d: '1' });
        // The same text in another language is worked out again: B in Toy cannot read PLUS.
        languageOf.set('B', toy);
        const again = engine.update([price, total]);
        expect(again.changed.has('total')).toBe(true);
        expect(again.changed.has('price')).toBe(false);
        expect(again.results.get('total')?.error).toBeDefined();
    });

    it('works a shape out in the language it names for itself, apart from the rest of its sheet', () => {
        const byName = new Map([['Toy', toy], ['Other', other]]);
        const engine = new SheetEngine((shape) => byName.get(shape.language ?? 'Toy')!);
        const price = { id: 'price', name: 'price', sheet: 'A', cell: { kind: 'formula' as const, text: '2 3 ADD' } };
        const total = { id: 'total', name: 'total', sheet: 'A', language: 'Other', cell: { kind: 'formula' as const, text: 'price 1 PLUS' } };
        const worked = engine.update([price, total]);
        expect(worked.results.get('total')?.value).toEqual({ t: 'num', n: '6', d: '1' });
        // Back in its sheet's language, the same text no longer reads.
        expect(engine.update([price, { ...total, language: undefined }]).results.get('total')?.error).toBeDefined();
    });
});

describe('sliders and knobs', () => {
    it('is the value at its notch, within the range its formula gives, read from other shapes', () => {
        const top: EngineShape = { id: 't', name: 'top', sheet: 'Sheet1', cell: { kind: 'formula', text: '10' } };
        // The toy has no Lists: a range is read from a shape whose value is one, so a list shape stands in.
        const fader: EngineShape = { id: 'f', name: 'fader', sheet: 'Sheet1', cell: { kind: 'slider', text: '', notch: 30 } };
        const knob: EngineShape = { id: 'k', name: 'dial', sheet: 'Sheet1', cell: { kind: 'knob', text: 'top', notch: 3 } };
        const reader: EngineShape = { id: 'r', name: 'twice', sheet: 'Sheet1', cell: { kind: 'formula', text: 'fader 2 MUL' } };
        const results = evaluateShapes([top, fader, knob, reader], toy);
        expect(results.get('f')).toEqual({ value: { t: 'num', n: '30', d: '1' } });
        expect(results.get('r')).toEqual({ value: { t: 'num', n: '60', d: '1' } });
        // 10 is no List: the knob says what its range must be.
        expect(results.get('k')?.error).toMatch(/List of numbers/u);
    });

    it('works a slider out again when its notch moves, and nothing else changed', () => {
        const engine = new SheetEngine(toy);
        const fader = (notch: number): EngineShape => ({ id: 'f', name: 'fader', sheet: 'Sheet1', cell: { kind: 'slider', text: '', notch } });
        const reader: EngineShape = { id: 'r', name: 'twice', sheet: 'Sheet1', cell: { kind: 'formula', text: 'fader 2 MUL' } };
        engine.update([fader(1), reader]);
        const worked = engine.update([fader(4), reader]);
        expect(worked.results.get('r')).toEqual({ value: { t: 'num', n: '8', d: '1' } });
        expect([...worked.changed].sort()).toEqual(['f', 'r']);
    });
});

