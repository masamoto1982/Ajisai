import { describe, expect, it } from 'vitest';
import type { GuestValue } from './guest-language';
import { newCard, newSheet, readSavedBook, saveBook, SQUARE, type Card } from './card-model';
import { driveShapes, drivenCard, drivenOrder, effectExtra, readDrive, risingStarts, type Effect } from './effects';

let ids = 0;
const makeId = (): string => `e${(ids += 1)}`;
const num = (n: number): GuestValue => ({ t: 'num', n: String(n), d: '1' });
const str = (v: string): GuestValue => ({ t: 'str', v });
const bool = (v: boolean): GuestValue => ({ t: 'bool', v });
const NIL: GuestValue = { t: 'nil' };
const list = (...items: GuestValue[]): GuestValue => ({ t: 'list', items });

const shape = (name: string, effects?: Effect[]): Card => {
    const card = newCard([], makeId());
    card.name = name;
    if (effects) card.effects = effects;
    return card;
};
const worked = (entries: [Card, number, GuestValue | { error: string }][]) => {
    const map = new Map<string, Map<string, { value?: GuestValue; error?: string }>>();
    for (const [card, index, value] of entries) {
        const own = map.get(card.id) ?? new Map();
        own.set(effectExtra(index), 'error' in value ? value : { value });
        map.set(card.id, own);
    }
    return map;
};

describe('reading a signal', () => {
    it('takes the values each part can take, NIL driving nothing', () => {
        expect(readDrive('position', list(num(3), num(4)))).toEqual({ x: 3 * SQUARE, y: 4 * SQUARE });
        expect(readDrive('size', list(num(12), num(4)))).toEqual({ columns: 12, rows: 4 });
        expect(readDrive('outline', num(0))).toEqual({ corners: 0 });
        expect(readDrive('outline', str('Triangle'))).toEqual({ corners: 3 });
        expect(readDrive('fill', str('red'))).toEqual({ fill: 'red-3' });
        expect(readDrive('fill', str('blue-2'))).toEqual({ fill: 'blue-2' });
        expect(readDrive('fill', num(2))).toEqual({ fill: 'green-3' });
        expect(readDrive('textColor', str('none'))).toHaveProperty('problem');
        expect(readDrive('textPosition', str('top left'))).toEqual({ across: 'left', down: 'top' });
        expect(readDrive('textPosition', str('middle'))).toEqual({ across: 'center', down: 'middle' });
        expect(readDrive('opacity', { t: 'num', n: '1', d: '2' })).toEqual({ opacity: 0.5 });
        expect(readDrive('shown', num(0))).toEqual({ shown: false });
        expect(readDrive('running', bool(true))).toEqual({ running: true });
        expect(readDrive('font', str('Serif'))).toEqual({ font: 'serif' });
        expect(readDrive('fill', NIL)).toBeNull();
        expect(readDrive('position', num(3))).toHaveProperty('problem');
        expect(readDrive('shown', num(2))).toHaveProperty('problem');
    });
});

describe('working out what drives what', () => {
    it('drives the named part, and leaves it alone on NIL', () => {
        const b = shape('b');
        const a = shape('a', [{ target: b.id, item: 'fill', when: 'x' }, { target: b.id, item: 'shown', when: 'y' }]);
        const { drives, problems } = driveShapes([a, b], worked([[a, 0, str('red')], [a, 1, NIL]]));
        expect(drives.get(b.id)).toEqual({ fill: 'red-3' });
        expect(problems.size).toBe(0);
    });

    it('lets two drivers agree on one value, and sets both aside when they disagree', () => {
        const b = shape('b');
        const a = shape('a', [{ target: b.id, item: 'fill', when: 'x' }]);
        const c = shape('c', [{ target: b.id, item: 'fill', when: 'x' }]);
        expect(driveShapes([a, b, c], worked([[a, 0, str('red')], [c, 0, str('red-3')]])).drives.get(b.id)).toEqual({ fill: 'red-3' });
        const clash = driveShapes([a, b, c], worked([[a, 0, str('red')], [c, 0, str('blue')]]));
        expect(clash.drives.has(b.id)).toBe(false);
        expect(clash.problems.get(a.id)?.[0]).toMatch(/different values by a and c/u);
        expect(clash.problems.get(c.id)?.[0]).toMatch(/different values by c and a/u);
        // One driving, the other NIL: the one drives.
        expect(driveShapes([a, b, c], worked([[a, 0, str('red')], [c, 0, NIL]])).drives.get(b.id)).toEqual({ fill: 'red-3' });
    });

    it('marks the driver whose formula fails, whose value the part cannot take, or whose shape is gone or of the wrong kind', () => {
        const b = shape('b');
        const a = shape('a', [
            { target: b.id, item: 'fill', when: 'x' },
            { target: b.id, item: 'size', when: 'x' },
            { target: 'gone', item: 'fill', when: 'x' },
            { target: b.id, item: 'running', when: 'x' }
        ]);
        const { drives, problems } = driveShapes([a, b], worked([[a, 0, { error: 'Unknown word' }], [a, 1, str('big')], [a, 3, bool(true)]]));
        expect(drives.size).toBe(0);
        expect(problems.get(a.id)).toEqual([
            'Effect 1 (Fill of b): Unknown word',
            expect.stringMatching(/^Effect 2 \(Size of b\): Size takes/u),
            'Effect 3: the shape it drives is gone',
            'Effect 4: b is not a clock'
        ]);
    });

    it('starts over once, as the signal rises from FALSE to TRUE, NIL keeping the level', () => {
        const at = (level: boolean | undefined) => new Map(level === undefined ? [] : [['s', { startOver: level }]]);
        let state = risingStarts(at(true), null);
        // The first working out fires nothing.
        expect(state.fired).toEqual([]);
        state = risingStarts(at(false), state.levels);
        state = risingStarts(at(true), state.levels);
        expect(state.fired).toEqual(['s']);
        state = risingStarts(at(undefined), state.levels);
        state = risingStarts(at(true), state.levels);
        expect(state.fired).toEqual([]);
    });
});

describe('a shape as driven', () => {
    it('takes the driven parts over its own, its own card left as it is', () => {
        const b = shape('b');
        const shown = drivenCard(b, { x: 80, fill: 'red-3', corners: 0, across: 'left', down: 'top' }, () => null);
        expect([shown.x, shown.y, shown.corners, shown.style.fill, shown.align]).toEqual([80, b.y, 0, 'red-3', { across: 'left', down: 'top' }]);
        expect(b.style.fill).toBe('white');
        expect(drivenCard(b, undefined, () => null)).toBe(b);
    });

    it('stands shapes driven in front before the rest, and those driven behind after none', () => {
        const [a, b, c] = [shape('a'), shape('b'), shape('c')];
        const order = drivenOrder([a, b, c], new Map([[a.id, { front: true }], [c.id, { front: false }]]));
        expect(order.map((each) => each.name)).toEqual(['c', 'b', 'a']);
    });

    it('saves an effect by its shape\'s sheet and name, and finds it again', () => {
        const sheet = newSheet([], makeId, true);
        const [a, b] = [shape('a'), shape('b')];
        a.effects = [{ target: b.id, item: 'fill', when: 'x' }];
        sheet.cards = [a, b];
        const saved = saveBook([sheet], 0);
        expect(saved.sheets[0]!.cards[0]!.effects).toEqual([{ target: `${sheet.name}.b`, item: 'fill', when: 'x' }]);
        const read = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId).sheets[0]!.cards;
        expect(read[0]!.effects).toEqual([{ target: read[1]!.id, item: 'fill', when: 'x' }]);
    });
});
