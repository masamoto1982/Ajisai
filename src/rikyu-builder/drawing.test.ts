import { describe, expect, it } from 'vitest';
import { DEFAULT_ALIGN, DEFAULT_STYLE, SQUARE, duplicateCards, engineShapes, readSavedCards, saveCards, setCorners, type Card } from './card-model';
import {
    boxRings, closesRound, CURVE_POINTS, drawnFigure, drawnTextRoom, groupCards, linePorts, insideRings, joinOutlines, lockCards, outlineRings,
    dropLooseLines, joinsTwo, LINE_GAP, pixelRings, ringArea, ringsClipPath, routeLine, simplifyStroke, turnCards, ungroupCards, withGroups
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
    const linePoints = (line: Card): (readonly [number, number])[] => pixelRings({ ...line, path: [line.line!.points] })[0]!;
    const close = (point: readonly [number, number] | undefined, expected: [number, number]): void => {
        expect(point![0]).toBeCloseTo(expected[0], 3);
        expect(point![1]).toBeCloseTo(expected[1], 3);
    };

    it('runs between the side midpoints that face each other, straight when they line up', () => {
        const a = card('a', 0, 0, 4, 4);
        const b = card('b', 160, 0, 4, 4);
        const line = card('l', 16, 8, 20, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'a', to: 'b' } });
        routeLine(line, [a, b, line]);
        const points = linePoints(line);
        expect(points).toHaveLength(CURVE_POINTS);
        close(points[0], [32, 16]);
        close(points[points.length - 1], [160, 16]);
        // Facing each other on one line, it is straight.
        for (const [, y] of points) expect(y).toBeCloseTo(16, 3);
    });

    it('never comes into a shape by its far side, through the shape', () => {
        // b up and to the right of a, with a long way across: into b's bottom, not round to its top.
        const a = card('a', 0, 400, 12, 4);
        const b = card('b', 600, 0, 12, 4);
        const line = card('l', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'a', to: 'b' } });
        routeLine(line, [a, b, line]);
        const points = linePoints(line);
        close(points[0], [96, 416]);
        close(points[points.length - 1], [648, 32]);
    });

    it('bends once, never in an S, between edges that face each other off one line', () => {
        const a = card('a', 0, 0, 4, 4);
        const b = card('b', 160, 24, 4, 4);
        const line = card('l', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'a', to: 'b' } });
        routeLine(line, [a, b, line]);
        const points = linePoints(line);
        close(points[0], [32, 16]);
        close(points[points.length - 1], [160, 40]);
        // Out square to a's right edge, then falling all the way, ever more steeply: one bend.
        expect(Math.abs(points[1]![1] - points[0]![1])).toBeLessThan(0.1);
        const slopes = points.slice(1).map((point, i) => (point[1] - points[i]![1]) / (point[0] - points[i]![0]));
        slopes.slice(1).forEach((slope, i) => expect(slope).toBeGreaterThanOrEqual(slopes[i]! - 1e-9));
    });

    it('leaves and comes in square to the edges, in an arc between (an L, as a shape up and to the right)', () => {
        // a at the left, b up and to its right, further across than down.
        const a = card('a', 0, 160, 12, 6);
        const b = card('b', 200, 0, 12, 6);
        const line = card('l', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'a', to: 'b' } });
        routeLine(line, [a, b, line]);
        const points = linePoints(line);
        const last = points.length - 1;
        // Out of a's right side, into b's bottom side.
        close(points[0], [96, 184]);
        close(points[last], [248, 48]);
        // Square to each edge: across at the start, down into the end.
        expect(Math.abs(points[1]![1] - points[0]![1])).toBeLessThan(0.5);
        expect(points[1]![0]).toBeGreaterThan(points[0]![0]);
        expect(Math.abs(points[last - 1]![0] - points[last]![0])).toBeLessThan(0.5);
        expect(points[last - 1]![1]).toBeGreaterThan(points[last]![1]);
        // b moved below a: out of a's bottom, into b's top.
        b.x = 0;
        b.y = 320;
        routeLine(line, [a, b, line]);
        const below = linePoints(line);
        close(below[0], [48, 208]);
        close(below[below.length - 1], [48, 320]);
    });

    it('meets a shape at the four midpoints of its box\'s edges, taken in to its outline, and an ellipse anywhere', () => {
        const at = (card: Card): [number, number][] => linePorts(card)!.map(({ at: [x, y] }) => [x, y]);
        const near = (points: [number, number][], expected: [number, number][]): void => {
            expect(points).toHaveLength(expected.length);
            points.forEach((point, i) => close(point, expected[i]!));
        };
        near(at(card('r', 0, 0, 12, 4)), [[48, 0], [96, 16], [48, 32], [0, 16]]);
        expect(linePorts(card('c', 0, 0, 4, 4, 1))).toBeNull();
        // A lens: its corners at the top and bottom, its arcs' middles left and right.
        near(at(card('l', 0, 0, 7, 12, 2)), [[28, 0], [56, 48], [28, 96], [0, 48]]);
        // A triangle: its corner at the top, its base, and its slopes halfway down.
        near(at(card('t', 0, 0, 4, 4, 3)), [[16, 0], [24, 16], [16, 32], [8, 16]]);
        // An asymmetric outline of its own form (an L): each box midpoint taken straight in to the outline.
        near(at(card('e', 0, 0, 8, 8, 4, { path: [[[0, 0], [0.25, 0], [0.25, 0.75], [1, 0.75], [1, 1], [0, 1]]] })), [[32, 48], [16, 32], [32, 64], [0, 32]]);
        expect(linePorts(card('r', 0, 0, 12, 4))!.map(({ out }) => out)).toEqual([[0, -1], [1, 0], [0, 1], [-1, 0]]);
        // A circle is met where a line aimed from its middle leaves it, wherever that is.
        const rect = card('r', 0, 0, 12, 4);
        const circle = card('c', 160, 80, 4, 4, 1);
        const toCircle = card('k', 48, 32, 14, 8, 4, { line: { points: [[0, 0], [1, 1]], arrows: 'end', from: 'r', to: 'c' } });
        routeLine(toCircle, [rect, circle, toCircle]);
        const points = linePoints(toCircle);
        close(points[0], [96, 16]);
        const end = points[points.length - 1]!;
        expect(Math.hypot(end[0] - 176, end[1] - 96)).toBeCloseTo(16, 3);
        expect(end[0]).toBeLessThan(176);
        expect(end[1]).toBeLessThan(96);
    });

    it('lays two lines between the same shapes side by side, never on each other, whichever way each runs', () => {
        const nearest = (one: readonly (readonly [number, number])[], other: readonly (readonly [number, number])[]): number =>
            Math.min(...one.map(([x, y]) => Math.min(...other.map(([u, v]) => Math.hypot(x - u, y - v)))));
        const lines = (from: string, to: string): Card[] => [
            card('l1', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from, to } }),
            card('l2', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: to, to: from } })
        ];
        // Side by side: two straight lines across, LINE_GAP apart, about where one alone runs.
        const [a, b] = [card('a', 0, 0, 4, 4), card('b', 160, 0, 4, 4)];
        const across = lines('a', 'b');
        const cards = [a, b, ...across];
        for (const line of across) routeLine(line, cards);
        const [one, two] = across.map(linePoints) as [(readonly [number, number])[], (readonly [number, number])[]];
        expect(Math.abs(one[0]![1] - two[two.length - 1]![1])).toBeCloseTo(LINE_GAP, 3);
        expect((one[0]![1] + two[0]![1]) / 2).toBeCloseTo(16, 3);
        // Each still runs its own way: l2 starts on b.
        expect(one[0]![0]).toBeCloseTo(32, 3);
        expect(two[0]![0]).toBeCloseTo(160, 3);
        expect(nearest(one, two)).toBeGreaterThan(LINE_GAP - 0.01);
        // Apart both ways: two Ls on the same ports, one inside the other.
        const [c, d] = [card('c', 0, 0, 12, 4), card('d', 400, 200, 12, 4)];
        const bent = lines('c', 'd');
        const bentCards = [c, d, ...bent];
        for (const line of bent) routeLine(line, bentCards);
        expect(nearest(linePoints(bent[0]!), linePoints(bent[1]!))).toBeGreaterThan(LINE_GAP / 4);
        // Two circles too.
        const [e, f] = [card('e', 0, 0, 8, 8, 1), card('f', 200, 40, 8, 8, 1)];
        const round = lines('e', 'f');
        const roundCards = [e, f, ...round];
        for (const line of round) routeLine(line, roundCards);
        expect(nearest(linePoints(round[0]!), linePoints(round[1]!))).toBeGreaterThan(LINE_GAP / 4);
        // One of them gone, the other runs where one alone does again.
        const alone = card('l', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'a', to: 'b' } });
        routeLine(alone, [a, b, alone]);
        routeLine(across[0]!, [a, b, across[0]!]);
        expect(linePoints(across[0]!)).toEqual(linePoints(alone));
    });

    it('only ever joins two shapes: a line short of one, or on one alone, is dropped', () => {
        const [a, b] = [card('a', 0, 0, 4, 4), card('b', 96, 0, 4, 4)];
        const joined = card('l1', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'a', to: 'b' } });
        const free = card('l2', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'a' } });
        const looped = card('l3', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'a', to: 'a' } });
        const toLine = card('l4', 0, 0, 4, 1, 4, { line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'a', to: 'l1' } });
        const cards = [a, b, joined, free, looped, toLine];
        expect(cards.map((each) => joinsTwo(each, cards))).toEqual([false, false, true, false, false, false]);
        expect(dropLooseLines(cards)).toEqual([a, b, joined]);
        // Its shape deleted, the line goes with it, and routing leaves it be.
        expect(dropLooseLines([a, joined])).toEqual([a]);
        expect(routeLine(joined, [a, joined])).toBe(false);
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
        const line = card('card-3', 32, 16, 4, 1, 4, { name: '', line: { points: [[0, 0.5], [1, 0.5]], arrows: 'both', from: 'card-1', to: 'card-2' } });
        const saved = JSON.parse(JSON.stringify(saveCards([a, lens, line])));
        expect(saved[2].line).toEqual({ points: [[0, 0.5], [1, 0.5]], arrows: 'both', from: 'box', to: 'lens' });
        expect(saved[2].name).toBe('');
        let n = 0;
        const read = readSavedCards(saved, () => `new-${(n += 1)}`);
        expect(read[0]!.locked).toBe(true);
        expect(read[1]!.path).toEqual([[[0, 0], [1, 0], [0.5, 1]]]);
        expect(read[1]!.groups).toEqual(['g1']);
        expect(read[2]!.line).toEqual({ points: [[0, 0.5], [1, 0.5]], arrows: 'both', from: 'new-1', to: 'new-2' });
        expect(read[2]!.name).toBe('');
    });

    it('reads a line as no shape: its old name let go, and dropped unless it joins two shapes', () => {
        const shape = (name: string, x: number): Record<string, unknown> => ({ name, x, y: 0, rows: 4, columns: 4, corners: 4 });
        const line = (to?: string): Record<string, unknown> =>
            ({ name: 'line1', x: 0, y: 0, rows: 1, columns: 4, corners: 4, line: { points: [[0, 0.5], [1, 0.5]], arrows: 'none', from: 'box', ...(to ? { to } : {}) } });
        let n = 0;
        const read = readSavedCards([shape('box', 0), shape('lens', 96), line('lens'), line(), line('gone')], () => `id-${(n += 1)}`);
        expect(read.map((each) => each.name)).toEqual(['box', 'lens', '']);
        // A shape may now take the name an old line had.
        expect(readSavedCards([line('lens'), shape('line1', 0)], () => `id-${(n += 1)}`).map((each) => each.name)).toEqual(['line1']);
        // No formula reads a line.
        expect(engineShapes([{ id: 's', name: 'Sheet1', orientation: 'landscape', cards: read }]).map((each) => each.name)).toEqual(['box', 'lens']);
    });

    it('refuses saved points that are not points', () => {
        const read = readSavedCards([{ name: 'x', x: 0, y: 0, rows: 1, columns: 1, corners: 4, path: [[[0, 0], ['a', 1]]], line: { points: 'no' } }], () => 'id');
        expect(read[0]!.path).toBeUndefined();
        expect(read[0]!.line).toBeUndefined();
    });

    it('copies a group as a group of its own, and a line only with both its shapes, onto their copies', () => {
        const a = card('card-1', 0, 0, 4, 4, 4, { groups: ['g1'] });
        const b = card('card-3', 64, 0, 4, 4, 4, { groups: ['g1'] });
        const c = card('card-4', 0, 64, 4, 4);
        const line = card('card-2', 32, 16, 4, 1, 4, { name: '', line: { points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: 'card-1', to: 'card-3' } });
        const other = card('card-5', 0, 32, 1, 4, 4, { name: '', line: { points: [[0.5, 0], [0.5, 1]], arrows: 'none', from: 'card-1', to: 'card-4' } });
        let n = 0;
        const copies = duplicateCards([a, b, c, line, other], [a, b, line, other], () => `copy-${(n += 1)}`, { x: 0, y: 0, width: 800, height: 600 })!;
        expect(copies).toHaveLength(3);
        expect(copies[2]!.name).toBe('');
        expect(copies[0]!.groups![0]).not.toBe('g1');
        expect(copies[0]!.groups).toEqual(copies[1]!.groups);
        expect(copies[2]!.line).toEqual({ points: [[0, 0.5], [1, 0.5]], arrows: 'end', from: copies[0]!.id, to: copies[1]!.id });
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
