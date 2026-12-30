import { describe, expect, it } from 'vitest';
import type { GuestValue } from './guest-language';
import { newCard, newSheet, readSavedBook, saveBook, SQUARE, type Card } from './card-model';
import { bytesOf, numberOf, driveShapes, drivenCard, drivenOrder, effectExtra, noteHz, readDrive, risingEdges, toneOf, voiceOf, type Effect } from './effects';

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
        expect(readDrive('outline', num(1))).toEqual({ corners: 1 });
        expect(readDrive('outline', num(3))).toEqual({ corners: 3 });
        expect(readDrive('outline', num(0))).toHaveProperty('problem');
        expect(readDrive('outline', str('Triangle'))).toHaveProperty('problem');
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

    it('fires an edge as the signal rises, FALSE to TRUE or a count going up, NIL keeping the level', () => {
        const at = (level: number | undefined) => new Map(level === undefined ? [] : [['s', { startOver: level, play: level }]]);
        let state = risingEdges(at(1), null);
        // The first working out fires nothing.
        expect(state.fired).toEqual([]);
        state = risingEdges(at(0), state.levels);
        state = risingEdges(at(1), state.levels);
        expect(state.fired).toEqual([['s', 'startOver'], ['s', 'play']]);
        state = risingEdges(at(undefined), state.levels);
        state = risingEdges(at(1), state.levels);
        expect(state.fired).toEqual([]);
        // A button's presses: each press is a rise.
        state = risingEdges(at(2), state.levels);
        expect(state.fired.length).toBe(2);
        state = risingEdges(at(3), state.levels);
        expect(state.fired.length).toBe(2);
    });

    it('reads an edge\'s signal as a truth or a count, never a negative one', () => {
        expect(readDrive('startOver', bool(true))).toEqual({ startOver: 1 });
        expect(readDrive('startOver', bool(false))).toEqual({ startOver: 0 });
        expect(readDrive('startOver', num(4))).toEqual({ startOver: 4 });
        expect(readDrive('play', num(-1))).toHaveProperty('problem');
        expect(readDrive('play', str('x'))).toHaveProperty('problem');
    });
});

describe('sound effects', () => {
    it('reads a pitch in hertz or as a note, and the sound\'s other parts', () => {
        expect(noteHz('A4')).toBe(440);
        expect(noteHz('C5')).toBe(523.25);
        expect(noteHz('A#4')).toBe(466.16);
        expect(noteHz('H2')).toBeNull();
        expect(readDrive('pitch', str('A5'))).toEqual({ pitch: 880 });
        expect(readDrive('pitch', num(330))).toEqual({ pitch: 330 });
        expect(readDrive('pitch', num(5))).toHaveProperty('problem');
        expect(readDrive('sound', str('Alarm'))).toEqual({ sound: 'alarm' });
        expect(readDrive('timbre', str('square'))).toEqual({ timbre: 'square' });
        expect(readDrive('decay', str('linear'))).toEqual({ decay: 'linear' });
        expect(readDrive('volume', num(2))).toHaveProperty('problem');
        expect(readDrive('play', num(1))).toEqual({ play: 1 });
    });

    it('plays the shape\'s sound as driven: a preset, or one note of the pitch given', () => {
        expect(toneOf(undefined)).toEqual({});
        expect(toneOf({ sound: 'done', volume: 0.5, timbre: 'square', decay: 'linear' }))
            .toEqual({ preset: 'done', volume: 0.5, wave: 'square', decay: 'linear' });
        expect(toneOf({ pitch: 440, length: 1 })).toEqual({ hz: 440, length: 1 });
    });
});

describe('held sounds', () => {
    it('reads Sound on as a level, and the parts that shape a held sound', () => {
        expect(readDrive('soundOn', bool(true))).toEqual({ soundOn: true });
        expect(readDrive('soundOn', num(0))).toEqual({ soundOn: false });
        expect(readDrive('soundOn', NIL)).toBeNull();
        expect(readDrive('attack', num(0))).toEqual({ attack: 0 });
        expect(readDrive('release', num(11))).toHaveProperty('problem');
        expect(readDrive('filter', num(2000))).toEqual({ filter: 2000 });
        expect(readDrive('filter', num(10))).toHaveProperty('problem');
        expect(readDrive('resonance', num(5))).toEqual({ resonance: 5 });
        expect(readDrive('resonance', num(31))).toHaveProperty('problem');
    });

    it('sounds only while Sound on is TRUE, at A4 with nothing else driven', () => {
        expect(voiceOf(undefined)).toBeNull();
        expect(voiceOf({ soundOn: false, pitch: 300 })).toBeNull();
        expect(voiceOf({ soundOn: true })).toEqual({ hz: 440, volume: 1, wave: 'sine', attack: 0.01, release: 0.05 });
        expect(voiceOf({ soundOn: true, pitch: 220, volume: 0.5, timbre: 'sawtooth', attack: 0.1, release: 1, filter: 800, resonance: 8 }))
            .toEqual({ hz: 220, volume: 0.5, wave: 'sawtooth', attack: 0.1, release: 1, filter: 800, resonance: 8 });
    });

    it('lets Play sound take an attack and a filter too', () => {
        expect(toneOf({ pitch: 440, attack: 0.2, filter: 900, resonance: 2 })).toEqual({ hz: 440, attack: 0.2, filter: 900, resonance: 2 });
    });
});

describe('a shape as driven', () => {
    it('takes the driven parts over its own, its own card left as it is', () => {
        const b = shape('b');
        const shown = drivenCard(b, { x: 80, fill: 'red-3', corners: 1, across: 'left', down: 'top' }, () => null);
        expect([shown.x, shown.y, shown.corners, shown.style.fill, shown.align]).toEqual([80, b.y, 1, 'red-3', { across: 'left', down: 'top' }]);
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
        sheet.children = [a, b];
        const saved = saveBook([sheet], 0);
        expect(saved.book.children[0]!.children![0]!.effects).toEqual([{ target: `${sheet.name}.b`, item: 'fill', when: 'x' }]);
        const read = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId).sheets[0]!.children;
        expect(read[0]!.effects).toEqual([{ target: read[1]!.id, item: 'fill', when: 'x' }]);
    });
});

describe('the notes a sound is played as', () => {
    it('keeps the four sounds as they were, and makes them anew from their parts', async () => {
        const { toneNotes, SOUND_NOTES, VOLUME } = await import('./rule-sounds');
        expect(toneNotes({ preset: 'alarm' })).toEqual({ wave: 'triangle', volume: VOLUME, decay: 'exponential', notes: SOUND_NOTES.alarm.notes });
        expect(toneNotes({ hz: 440 }).notes).toEqual([{ hz: 440, at: 0, length: 0.2 }]);
        // Stretched to a length, every note keeps its share of it.
        const stretched = toneNotes({ preset: 'notice', length: 0.64 }).notes;
        expect(stretched.map((note) => [note.at, note.length])).toEqual([[0, 0.24], [0.24, 0.4]]);
        expect(toneNotes({ volume: 0.5 }).volume).toBe(VOLUME / 2);
    });
});

describe('sending down a serial port', () => {
    it('sends a String or a number as a line, and a List of bytes as those bytes', () => {
        expect(bytesOf(str('on'))).toEqual([111, 110, 10]);
        expect(bytesOf(str('é'))).toEqual([0xc3, 0xa9, 10]);
        expect(bytesOf(num(128))).toEqual([49, 50, 56, 10]);
        expect(bytesOf({ t: 'num', n: '1', d: '3' })).toEqual([49, 47, 51, 10]);
        expect(bytesOf(list(num(0), num(255), num(13)))).toEqual([0, 255, 13]);
        expect(bytesOf(list(num(256)))).toBeNull();
        expect(bytesOf(list(str('a')))).toBeNull();
        expect(bytesOf(bool(true))).toBeNull();
        expect(readDrive('send', str('on'))).toEqual({ send: [111, 110, 10] });
        expect(readDrive('send', NIL)).toBeNull();
        expect(readDrive('send', bool(true))).toHaveProperty('problem');
    });

    it('reads an irrational with the point after its first digit, for Send, Pitch, Volume and Opacity alike (K-03)', () => {
        const line = (text: string): number[] => [...new TextEncoder().encode(`${text}\n`)];
        // 2 SQRT, 440 2 SQRT MUL, 2 SQRT 2 DIV and a negative one of exponent -3, as Ajisai hands them over.
        const root2: GuestValue = { t: 'real', sign: '', exponent: 0, digits: '14142135623730950' };
        const pitch: GuestValue = { t: 'real', sign: '', exponent: 2, digits: '62225396744416183' };
        const half: GuestValue = { t: 'real', sign: '', exponent: -1, digits: '70710678118654752' };
        const small: GuestValue = { t: 'real', sign: '-', exponent: -3, digits: '70710678118654752' };
        expect(bytesOf(root2)).toEqual(line('1.414213562373095'));
        expect(numberOf(pitch)).toBeCloseTo(622.254, 3);
        expect(readDrive('pitch', pitch)).toEqual({ pitch: numberOf(pitch) });
        expect(readDrive('volume', half)).toEqual({ volume: numberOf(half) });
        expect(readDrive('opacity', half)).toEqual({ opacity: numberOf(half) });
        expect(numberOf(half)).toBeCloseTo(0.7071067811865475, 15);
        expect(numberOf(small)).toBeCloseTo(-0.007071067811865475, 17);
        expect(bytesOf(small)).toEqual(line('-0.007071067811865475'));
        // Too small to find an exponent for: 0.
        expect(numberOf({ t: 'real', sign: '', exponent: null, digits: '' })).toBe(0);
        expect(bytesOf({ t: 'real', sign: '', exponent: null, digits: '' })).toEqual(line('0'));
        // Integers, fractions, Strings and bytes send as before.
        expect(bytesOf(num(-7))).toEqual(line('-7'));
        expect(bytesOf({ t: 'num', n: '-1', d: '3' })).toEqual(line('-1/3'));
        expect(bytesOf({ t: 'float', v: 0.5 })).toEqual(line('0.5'));
    });

    it('sends only to a serial port, and two different values sent at once send neither', () => {
        const port = shape('port');
        port.cell = { kind: 'serial', text: '' };
        const lamp = shape('lamp');
        const a = shape('a', [{ target: port.id, item: 'send', when: 'x' }, { target: lamp.id, item: 'send', when: 'x' }]);
        const b = shape('b', [{ target: port.id, item: 'send', when: 'y' }]);
        const one = driveShapes([port, lamp, a, b], worked([[a, 0, str('on')], [a, 1, str('on')], [b, 0, str('on')]]));
        expect(one.drives.get(port.id)).toEqual({ send: [111, 110, 10] });
        expect(one.problems.get(a.id)).toEqual(['Effect 2: lamp is not a serial port']);
        const two = driveShapes([port, a, b], worked([[a, 0, str('on')], [b, 0, str('off')]]));
        expect(two.drives.get(port.id)).toBeUndefined();
        expect(two.problems.get(b.id)?.[0]).toContain('Send of port is driven to different values');
    });
});
