import { describe, expect, it } from 'vitest';
import { DEFAULT_ALIGN, DEFAULT_STYLE, SQUARE, duplicateCards, readSavedCards, saveCards, setCorners, type Card } from './card-model';
import {
    boxRings, closesRound, drawnFigure, drawnTextRoom, edgeToward, groupCards, insideRings, joinOutlines, lockCards, outlineRings,
    pixelRings, ringArea, ringsClipPath, routeLine, sideMidpoints, simplifyStroke, turnCards, ungroupCards, withGroups
} from './drawing';

const card = (id: string, x: number, y: number, columns: number, rows: number, corners = 4, extra: Partial<Card> = {}): Card => ({
    id, name: id, x, y, rows, columns, corners, align: DEFAULT_ALIGN, style: DEFAULT_STYLE, cell: null, ...extra
});

const area = (made: { rows: number; columns: number; rings: readonly (readonly [number, number])[][] }): number =>
    made.rings.reduce((sum, ring) => sum + ringArea(ring.map(([x, y]) => [x * made.columns * SQUARE, y * made.rows * SQUARE] as const)), 0);

describe('turning and flipping', () => {
    it('turns a rectangle a quarter: width and height swap, still a stock rectangle', () => {
        const rect = card('a', 80, 80, 12, 4);
        expect(turnCards([rect], { degrees: 90 })).toBe(true);
        expect([rect.columns, rect.rows, rect.path]).toEqual([4, 12, undefined]);
        // About its own middle: (80 + 48, 80 + 16) stays the middle.
        expect([rect.x + (rect.columns * SQUARE) / 2, rect.y + (rect.rows * SQUARE) / 2]).toEqual([128, 96]);
    });

    it('gives a turned triangle an outline of its own, and four quarter turns give it back', () => {
        const tri = card('t', 160, 160, 12, 12, 3);
        turnCards([tri], { degrees: 90 });
        expect(tri.path).toBeDefined();
        turnCards([tri], { degrees: 90 });
        turnCards([tri], { degrees: 90 });
        turnCards([tri], { degrees: 90 });
        expect(tri.path).toBeUndefined();
        expect([tri.x, tri.y, tri.columns, tri.rows]).toEqual([160, 160, 12, 12]);
    });

    it('flips a triangle upside down', () => {
        const tri = card('t', 160, 160, 12, 12, 3);
        turnCards([tri], { flip: 'vertical' });
        const ring = tri.path![0]!;
        // The point that was at the top is now at the bottom.
        expect(ring.some(([x, y]) => x === 0.5 && y === 1)).toBe(true);
    });

    it('turns by any angle into the upright box that holds the outline', () => {
        const square = card('s', 160, 160, 8, 8);
        turnCards([square], { degrees: 45 });
        // A 64-pixel square turned 45 degrees is about 90.5 pixels across: 12 squares on the grid.
        expect([square.columns, square.rows]).toEqual([12, 12]);
        expect(square.path![0]).toHaveLength(4);
    });

    it('turns a line with its points', () => {
        const line = card('l', 160, 160, 8, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end' } });
        turnCards([line], { degrees: 90 });
        // Upright now, from top to bottom, 64 pixels long in a box on the grid.
        expect(line.columns).toBe(1);
        const [start, end] = pixelRings({ ...line, path: [line.line!.points] })[0]!;
        expect(start![0]).toBeCloseTo(192, 3);
        expect(end![0]).toBeCloseTo(192, 3);
        expect(end![1] - start![1]).toBeCloseTo(64, 3);
    });
});

describe('joining shapes', () => {
    const left = card('a', 0, 0, 12, 12);
    const right = card('b', 48, 0, 12, 12);
    it('keeps only the overlap', () => {
        const made = joinOutlines([left, right], 'intersect')!;
        expect([made.x, made.y, made.columns, made.rows]).toEqual([48, 0, 6, 12]);
        expect(area(made)).toBeCloseTo(48 * 96, 3);
    });

    it('unites, subtracts and leaves out the overlap', () => {
        expect(area(joinOutlines([left, right], 'union')!)).toBeCloseTo(144 * 96, -1);
        expect(area(joinOutlines([left, right], 'subtract')!)).toBeCloseTo(48 * 96, -1);
        const excluded = joinOutlines([left, right], 'exclude')!;
        expect(Math.abs(area(excluded))).toBeCloseTo(96 * 96, -1);
        // The middle is out, the sides in.
        const at = (x: number, y: number) => insideRings([x / 144, y / 96], excluded.rings);
        expect([at(20, 48), at(72, 48), at(120, 48)]).toEqual([true, false, true]);
    });

    it('gives nothing for shapes apart, intersected', () => {
        expect(joinOutlines([left, card('c', 200, 0, 4, 4)], 'intersect')).toBeNull();
    });

    it('cuts a hole that stays a hole', () => {
        const big = card('big', 0, 0, 20, 20);
        const small = card('small', 40, 40, 5, 5, 1);
        const ring = joinOutlines([big, small], 'subtract')!;
        expect(ring.rings).toHaveLength(2);
        expect(insideRings([60 / 160, 60 / 160], ring.rings)).toBe(false);
        expect(insideRings([0.1, 0.1], ring.rings)).toBe(true);
        expect(ringsClipPath(ring.rings)).toMatch(/^polygon\(evenodd, /u);
    });
});

describe('lines', () => {
    it('lays its ends on the edges of the shapes it runs between', () => {
        const a = card('a', 0, 0, 4, 4);
        const b = card('b', 160, 0, 4, 4);
        const line = card('l', 16, 8, 20, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'a', to: 'b' } });
        routeLine(line, [a, b, line]);
        const points = pixelRings({ ...line, path: [line.line!.points] })[0]!;
        expect(points[0]).toEqual([32, 16]);
        expect(points[1]).toEqual([160, 16]);
        b.y = 80;
        routeLine(line, [a, b, line]);
        const moved = pixelRings({ ...line, path: [line.line!.points] })[0]!;
        // It stays on the sides' midpoints: a's right side to b's left side, the nearest pair.
        expect(moved[0]).toEqual([32, 16]);
        expect(moved[1]).toEqual([160, 96]);
        // b below a: a's bottom side to b's top side.
        b.x = 0;
        b.y = 160;
        routeLine(line, [a, b, line]);
        const below = pixelRings({ ...line, path: [line.line!.points] })[0]!;
        expect(below[0]).toEqual([16, 32]);
        expect(below[1]).toEqual([16, 160]);
    });

    it('ends only on the midpoints of a shape\'s sides, and anywhere on an ellipse', () => {
        const rect = card('r', 0, 0, 12, 4);
        expect(sideMidpoints(rect)).toEqual([[48, 0], [96, 16], [48, 32], [0, 16]]);
        expect(sideMidpoints(card('c', 0, 0, 4, 4, 1))).toBeNull();
        const near = (points: readonly (readonly [number, number])[] | null, expected: [number, number][]): void => {
            expect(points).toHaveLength(expected.length);
            points!.forEach(([x, y], i) => {
                expect(x).toBeCloseTo(expected[i]![0], 3);
                expect(y).toBeCloseTo(expected[i]![1], 3);
            });
        };
        // A lens: its corners at the top and bottom, its arcs' middles left and right.
        near(sideMidpoints(card('l', 0, 0, 7, 12, 2)), [[28, 0], [56, 48], [28, 96], [0, 48]]);
        // A triangle: its corner at the top, its base, and its slopes halfway down.
        near(sideMidpoints(card('t', 0, 0, 4, 4, 3)), [[16, 0], [24, 16], [16, 32], [8, 16]]);
        // An asymmetric outline of its own form (an L): each box midpoint taken straight in to the outline.
        const ell = card('e', 0, 0, 8, 8, 4, { path: [[[0, 0], [0.25, 0], [0.25, 0.75], [1, 0.75], [1, 1], [0, 1]]] });
        near(sideMidpoints(ell), [[32, 48], [16, 32], [32, 64], [0, 32]]);
        // A line of three points from a rectangle ends at the midpoint nearest its next point.
        const line = card('l', 40, 8, 20, 10, 4, { line: { points: [[0, 0], [0.1, 1], [1, 1]], arrows: 'none', from: 'r' } });
        routeLine(line, [rect, line]);
        const ends = pixelRings({ ...line, path: [line.line!.points] })[0]!;
        expect(ends[0]).toEqual([48, 32]);
        // To a circle, the end lies where the line aimed from its middle leaves it, wherever that is.
        const circle = card('c', 160, 80, 4, 4, 1);
        const toCircle = card('k', 48, 32, 14, 8, 4, { line: { points: [[0, 0], [1, 1]], arrows: 'end', from: 'r', to: 'c' } });
        routeLine(toCircle, [rect, circle, toCircle]);
        const [start, end] = pixelRings({ ...toCircle, path: [toCircle.line!.points] })[0]!;
        expect(start).toEqual([96, 16]);
        const [cx, cy] = [176, 96];
        expect(Math.hypot(end![0] - cx, end![1] - cy)).toBeCloseTo(16, 0);
        // Aimed back at the rectangle's side midpoint, up and to the left: not a side's midpoint of the circle's box.
        expect(end![0]).toBeLessThan(cx);
        expect(end![1]).toBeLessThan(cy);
    });

    it('lets go of a shape that is gone', () => {
        const line = card('l', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'gone' } });
        routeLine(line, [line]);
        expect(line.line!.from).toBeUndefined();
    });

    it('finds where a ray leaves an outline', () => {
        expect(edgeToward([[[0, 0], [10, 0], [10, 10], [0, 10]]], [5, 5], [50, 5])).toEqual([10, 5]);
    });

    it('closes a stroke ended on its start into a shape, and keeps any other a line', () => {
        expect(closesRound([[0, 0], [80, 0], [80, 80], [2, 3]])).toBe(true);
        expect(closesRound([[0, 0], [80, 0], [80, 80]])).toBe(false);
        const shape = drawnFigure([[16, 16], [96, 16], [96, 96], [17, 17]]);
        expect(shape.closed).toBe(true);
        expect([shape.x, shape.y, shape.columns, shape.rows]).toEqual([16, 16, 10, 10]);
        const flat = drawnFigure([[16, 20], [96, 20]]);
        expect([flat.closed, flat.rows, flat.rings[0]]).toEqual([false, 1, [[0, 0.5], [1, 0.5]]]);
    });

    it('keeps a hand-drawn stroke\'s form, not its every point', () => {
        const wobbly = Array.from({ length: 50 }, (_, i) => [i * 2, (i % 2) * 0.5] as const);
        expect(simplifyStroke(wobbly)).toHaveLength(2);
    });
});

describe('groups and fixing', () => {
    it('takes a group whole and gives back the groups inside it', () => {
        const [a, b, c] = [card('a', 0, 0, 1, 1), card('b', 8, 0, 1, 1), card('c', 16, 0, 1, 1)];
        expect(groupCards([a, b], 'inner')).toBe(true);
        expect(groupCards([a, b], 'again')).toBe(false);
        expect(groupCards([a, b, c], 'outer')).toBe(true);
        expect(withGroups([a, b, c], [c])).toEqual([a, b, c]);
        ungroupCards([a, b, c]);
        expect([a.groups, c.groups]).toEqual([['inner'], undefined]);
        expect(withGroups([a, b, c], [a])).toEqual([a, b]);
    });

    it('fixes shapes to the canvas and lets them go', () => {
        const a = card('a', 0, 0, 1, 1);
        expect(lockCards([a], true)).toBe(true);
        expect(lockCards([a], true)).toBe(false);
        expect(lockCards([a], false)).toBe(true);
        expect(a.locked).toBeUndefined();
    });
});

describe('saving drawn shapes', () => {
    it('keeps outlines, lines with their shapes by name, groups and fixing', () => {
        const a = card('card-1', 0, 0, 4, 4, 4, { name: 'box', groups: ['g1'], locked: true });
        const lens = card('card-2', 32, 0, 6, 6, 4, { name: 'lens', path: [[[0, 0], [1, 0], [0.5, 1]]], groups: ['g1'] });
        const line = card('card-3', 32, 16, 4, 1, 4, { name: 'line1', line: { points: [[0, 0.5], [1, 0.5]], arrows: 'both', from: 'card-1', to: 'card-2' } });
        const saved = JSON.parse(JSON.stringify(saveCards([a, lens, line])));
        expect(saved[2].line).toEqual({ points: [[0, 0.5], [1, 0.5]], arrows: 'both', from: 'box', to: 'lens' });
        let n = 0;
        const read = readSavedCards(saved, () => `new-${(n += 1)}`);
        expect(read[0]!.locked).toBe(true);
        expect(read[1]!.path).toEqual([[[0, 0], [1, 0], [0.5, 1]]]);
        expect(read[1]!.groups).toEqual(['g1']);
        expect(read[2]!.line).toEqual({ points: [[0, 0.5], [1, 0.5]], arrows: 'both', from: 'new-1', to: 'new-2' });
    });

    it('refuses saved points that are not points', () => {
        const read = readSavedCards([{ name: 'x', x: 0, y: 0, rows: 1, columns: 1, corners: 4, path: [[[0, 0], ['a', 1]]], line: { points: 'no' } }], () => 'id');
        expect(read[0]!.path).toBeUndefined();
        expect(read[0]!.line).toBeUndefined();
    });

    it('copies a group as a group of its own, and a line onto the copies of its shapes', () => {
        const a = card('card-1', 0, 0, 4, 4, 4, { groups: ['g1'] });
        const line = card('card-2', 32, 16, 4, 1, 4, { groups: ['g1'], line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'card-1', to: 'elsewhere' } });
        let n = 0;
        const copies = duplicateCards([a, line], [a, line], () => `copy-${(n += 1)}`, { x: 0, y: 0, width: 800, height: 600 })!;
        expect(copies[0]!.groups![0]).not.toBe('g1');
        expect(copies[0]!.groups).toEqual(copies[1]!.groups);
        expect(copies[1]!.line).toEqual({ points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'copy-1' });
    });

    it('gives a drawn shape a stock outline again when one is chosen', () => {
        const drawn = card('a', 0, 0, 4, 4, 4, { path: [[[0, 0], [1, 0], [0.5, 1]]] });
        expect(setCorners(drawn, 4)).toBe(true);
        expect(drawn.path).toBeUndefined();
        expect(outlineRings(drawn)).toHaveLength(1);
    });
});

describe('the room a drawn outline holds for its value', () => {
    it('is the whole box for a rectangle, and less for a triangle', () => {
        expect(drawnTextRoom([[[0, 0], [1, 0], [1, 1], [0, 1]]])).toMatchObject({ left: 0, top: 0, width: 1, height: 1 });
        const tri = drawnTextRoom([[[0.5, 0], [1, 1], [0, 1]]]);
        // A triangle holds a rectangle of half its area at most, a quarter of its box, found here on a sampling.
        expect(tri.width * tri.height).toBeGreaterThan(0.22);
        expect(tri.width * tri.height).toBeLessThan(0.3);
        expect(tri.middle).toBeCloseTo(2 / 3, 3);
    });

    it('boxes a flat line in one square', () => {
        expect(boxRings([[[3, 20], [50, 20]]])).toMatchObject({ x: 0, y: 16, rows: 1, columns: 7 });
    });
});
