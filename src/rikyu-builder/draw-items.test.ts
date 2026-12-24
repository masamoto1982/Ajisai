import { describe, expect, it } from 'vitest';
import type { GuestValue } from './guest-language';
import { drawingPoint, paintDrawing, readDrawing } from './draw-items';

const num = (n: number): GuestValue => ({ t: 'num', n: String(n), d: '1' });
const str = (v: string): GuestValue => ({ t: 'str', v });
const list = (...items: GuestValue[]): GuestValue => ({ t: 'list', items });
const nums = (...ns: number[]): GuestValue => list(...ns.map(num));
const rec = (entries: Record<string, GuestValue>): GuestValue => ({ t: 'record', entries: Object.entries(entries).map(([key, value]) => [str(key), value] as const) });
const show = (value: GuestValue): string => JSON.stringify(value);

describe('a drawing', () => {
    it('draws rects, ovals, paths and texts, nested Lists flat and NIL left out', () => {
        const drawing = readDrawing(list(
            rec({ view: nums(100, 50) }),
            list(rec({ rect: nums(0, 0, 10, 20), fill: str('blue') }), { t: 'nil' }),
            rec({ oval: nums(5, 5, 10, 10), line: str('red-4'), width: num(2) }),
            rec({ path: nums(0, 0, 10, 10, 20, 0) }),
            rec({ text: str('A'), at: nums(50, 25), size: num(3) })
        ), show)!;
        expect(drawing.view).toEqual([100, 50]);
        expect(drawing.problems).toEqual([]);
        expect(drawing.items.map((item) => item.kind)).toEqual(['rect', 'oval', 'path', 'text']);
        expect(drawing.items[0]).toMatchObject({ x: 0, y: 0, w: 10, h: 20, line: null });
        // With no fill and no line, a line is drawn so it can be seen.
        expect(drawing.items[2]).toMatchObject({ points: [0, 0, 10, 10, 20, 0], line: '#1f1f1f', width: 1 });
        expect(drawing.items[3]).toMatchObject({ text: 'A', x: 50, y: 25, size: 24, align: 'center' });
    });

    it('draws one per element where Lists are given, a single value standing for all', () => {
        const bars = readDrawing(rec({ rect: list(nums(0, 10, 20), num(100), num(8), nums(30, 60, 90)), fill: list(str('blue'), str('green'), str('red')) }), show)!;
        expect(bars.items.map((item) => (item.kind === 'rect' ? [item.x, item.h] : null))).toEqual([[0, 30], [10, 60], [20, 90]]);
        const texts = readDrawing(rec({ text: list(str('a'), str('2')), at: list(nums(1, 2), num(0)) }), show)!;
        expect(texts.items.map((item) => (item.kind === 'text' ? `${item.text}@${item.x}` : ''))).toEqual(['a@1', '2@2']);
        // A path given two Lists joins their points.
        const line = readDrawing(rec({ path: list(nums(0, 1, 2), nums(5, 6, 7)) }), show)!;
        expect(line.items[0]).toMatchObject({ points: [0, 5, 1, 6, 2, 7] });
    });

    it('says why an item cannot be drawn, and draws the rest', () => {
        const drawing = readDrawing(list(
            rec({ rect: nums(0, 0, 10) }),
            rec({ rect: list(nums(1, 2), nums(1, 2, 3), num(1), num(1)) }),
            rec({ oval: nums(0, 0, 4, 4), fill: str('no-such') }),
            rec({ text: str('x') }),
            rec({ rect: nums(1, 1, 1, 1) })
        ), show)!;
        expect(drawing.items).toHaveLength(1);
        expect(drawing.problems).toEqual([
            'Item 1: rect is [ x y width height ]',
            'Item 2: the Lists it is given are of different lengths (2, 3)',
            expect.stringMatching(/^Item 3: fill is not a colour: .*no-such.*; use a palette name \(blue-1 to blue-4/u),
            'Item 4: text needs at: [ x y ]'
        ]);
    });

    it('is not a drawing unless every element draws', () => {
        expect(readDrawing(nums(1, 2), show)).toBeNull();
        expect(readDrawing(rec({ name: str('x') }), show)).toBeNull();
        expect(readDrawing(num(3), show)).toBeNull();
    });

    it('makes the point clicked its value, in its view, to a hundredth', () => {
        expect(drawingPoint(48, 24, 96, 48, null)).toEqual(list(num(48), num(24)));
        expect(drawingPoint(48, 12, 96, 48, [100, 1])).toEqual(list(num(50), { t: 'num', n: '1', d: '4' }));
    });
    it('says which item it cannot draw, a path of xs and ys of different lengths among them, and draws the rest', () => {
        const drawing = readDrawing(list(rec({ path: list(nums(0, 10, 20, 30), list()) }), rec({ rect: nums(0, 0, 5, 5) })), show)!;
        expect(drawing.problems).toHaveLength(1);
        expect(drawing.problems[0]).toMatch(/^Item 1: /u);
        expect(drawing.items.map((item) => item.kind)).toEqual(['rect']);
        expect(readDrawing(list({ t: 'nil' }, rec({ rect: nums(0, 0, 5, 5) })), show)!.problems).toEqual([]);
    });

    it('leaves a gap in a path where a point has NIL, and names a point that is not a number (V-08)', () => {
        const nil: GuestValue = { t: 'nil' };
        const gap = readDrawing(rec({ path: list(nums(0, 10, 20, 30), list(num(5), nil, num(7), num(9))) }), show)!;
        expect(gap.problems).toEqual([]);
        expect(gap.items[0]).toMatchObject({ points: [0, 5, NaN, NaN, 20, 7, 30, 9] });
        const flat = readDrawing(rec({ path: list(num(0), num(0), nil, nil, num(4), num(4)) }), show)!;
        expect(flat.items[0]).toMatchObject({ points: [0, 0, NaN, NaN, 4, 4] });
        const wrong = readDrawing(rec({ path: list(nums(0, 10), list(num(5), str('x'))) }), show)!;
        expect(wrong.problems).toEqual([expect.stringMatching(/^Item 1: path's point 2 has .*x.*, which is not a number/u)]);
        expect(readDrawing(rec({ path: nums(0, 0, 4) }), show)!.problems).toEqual([expect.stringMatching(/even count of numbers.*it has 3/u)]);
    });
    it('stands a text left, centred or right of its point, and scales its letters with the view (V-09)', () => {
        const drawing = readDrawing(list(
            rec({ view: nums(100, 50) }),
            rec({ text: list(str('a'), str('b'), str('c')), at: list(nums(10, 10, 10), nums(0, 10, 20)), align: list(str('left'), str('Right'), { t: 'nil' }) })
        ), show)!;
        expect(drawing.items.map((item) => (item.kind === 'text' ? item.align : null))).toEqual(['left', 'right', 'center']);
        expect(readDrawing(rec({ text: str('a'), at: nums(1, 1), align: str('middle') }), show)!.problems).toEqual([expect.stringMatching(/align is 'left', 'center' or 'right'/u)]);
        const fonts: string[] = [];
        const aligns: string[] = [];
        const context = {
            save: () => undefined, restore: () => undefined, fillText: () => undefined,
            set font(value: string) { fonts.push(value); }, set textAlign(value: string) { aligns.push(value); },
            set fillStyle(_: string) { /* colour */ }, set textBaseline(_: string) { /* middle */ }
        } as unknown as CanvasRenderingContext2D;
        // A view of 100 by 50 shown at 300 by 100: x by 3, y by 2, letters (12px at size 1) by the smaller, 2.
        paintDrawing(context, drawing, 300, 100);
        expect(fonts.every((font) => font.startsWith('24px'))).toBe(true);
        expect(aligns).toEqual(['left', 'right', 'center']);
    });
});
