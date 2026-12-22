// A drawing (Rikyu Builder specification, Sheet): a board whose picture is
// a List of things to draw, each a Record of one of four kinds — `rect`,
// `oval`, `path` and `text` — with `fill`, `line`, `width` and `size`, and
// one `view` that sets the drawing's own width and height. Lists given
// where a number or a colour goes draw one thing per element, so a bar
// chart is one Record, not a loop; nested Lists are drawn flat, and NIL
// draws nothing, so a part of a drawing can be left out by a formula.

import type { GuestValue } from './guest-language';
import { cssColor, TEXT_SIZE_PX, type CardColor, type TextSize } from './card-model';
import { colourOf, numberOf } from './effects';

/** One thing drawn, in the drawing's own units (`view`), its colours already read. */
export type DrawItem =
    | { readonly kind: 'rect' | 'oval'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: string | null; readonly line: string | null; readonly width: number }
    | { readonly kind: 'path'; readonly points: readonly number[]; readonly fill: string | null; readonly line: string | null; readonly width: number }
    | { readonly kind: 'text'; readonly text: string; readonly x: number; readonly y: number; readonly color: string; readonly size: number };

export interface Drawing {
    readonly items: readonly DrawItem[];
    /** The drawing's own width and height, stretched to fill the shape's box; the box's own pixels when none is given. */
    readonly view: readonly [number, number] | null;
    /** Why an item could not be drawn, by its place among the items (counted from 1). */
    readonly problems: readonly string[];
}

const KINDS = ['rect', 'oval', 'path', 'text'] as const;

/** The value of the entry `key` of a Record, ignoring case. */
const field = (value: GuestValue, key: string): GuestValue | undefined =>
    value.t === 'record' ? value.entries.find(([name]) => name.t === 'str' && name.v.toLowerCase() === key)?.[1] : undefined;

/** Whether `value` is a Record that draws something, or sets the view. */
const isItem = (value: GuestValue): boolean =>
    value.t === 'record' && (KINDS.some((kind) => field(value, kind) !== undefined) || field(value, 'view') !== undefined);

/**
 * `value` as a drawing: a Record that draws, or a List (Lists inside it
 * drawn flat) whose every element is such a Record or NIL. Anything else is
 * not a drawing (null), and is written as any value is.
 */
export const readDrawing = (value: GuestValue, show: (value: GuestValue) => string): Drawing | null => {
    const flat: GuestValue[] = [];
    const gather = (each: GuestValue): boolean => {
        if (each.t === 'nil') return true;
        if (each.t === 'list') return each.items.every(gather);
        if (!isItem(each)) return false;
        flat.push(each);
        return true;
    };
    if (value.t !== 'list' && value.t !== 'record') return null;
    if (!gather(value) || flat.length === 0) return null;
    const items: DrawItem[] = [];
    const problems: string[] = [];
    let view: [number, number] | null = null;
    flat.forEach((each, index) => {
        const problem = readItem(each, show, items, (seen) => (view = seen));
        if (problem) problems.push(`Item ${index + 1}: ${problem}`);
    });
    return { items, view, problems };
};

/** One value or, given a List, one per element: what a place in an item holds, broadcast. */
type Spread = { readonly one: GuestValue } | { readonly many: readonly GuestValue[] };
const spread = (value: GuestValue): Spread => (value.t === 'list' ? { many: value.items } : { one: value });
const at = (place: Spread, index: number): GuestValue => ('one' in place ? place.one : place.many[index]!);

/**
 * Reads `item` into `into`, one thing per element where Lists are given
 * (every List given the same length, a single value standing for all);
 * the problem that keeps it from being drawn, if any.
 */
const readItem = (item: GuestValue, show: (value: GuestValue) => string, into: DrawItem[], setView: (view: [number, number]) => void): string | null => {
    const view = field(item, 'view');
    if (view !== undefined) {
        const size = view.t === 'list' && view.items.length === 2 ? view.items.map(numberOf) : null;
        if (!size || size.some((n) => n === null || n <= 0)) return 'view is [ width height ], two numbers above 0';
        setView([size[0]!, size[1]!]);
        if (!KINDS.some((kind) => field(item, kind) !== undefined)) return null;
    }
    const kind = KINDS.find((each) => field(item, each) !== undefined)!;
    const body = field(item, kind)!;
    const places: Spread[] = [];
    const style = { fill: field(item, 'fill'), line: field(item, 'line'), width: field(item, 'width'), size: field(item, 'size'), at: field(item, 'at') };
    const add = (value: GuestValue | undefined): number => {
        if (value === undefined) return -1;
        places.push(spread(value));
        return places.length - 1;
    };
    // Where the thing is: four numbers for a rect or an oval, the text and its point for a text.
    let coordinates: number[] = [];
    let textPlace = -1;
    if (kind === 'rect' || kind === 'oval') {
        if (body.t !== 'list' || body.items.length !== 4) return `${kind} is [ x y width height ]`;
        coordinates = body.items.map(add);
    } else if (kind === 'text') {
        textPlace = add(body);
        if (style.at === undefined) return 'text needs at: [ x y ]';
        if (style.at.t !== 'list' || style.at.items.length !== 2) return 'at is [ x y ]';
        coordinates = style.at.items.map(add);
    } else {
        if (body.t !== 'list') return 'path is [ x1 y1 x2 y2 … ], or [ xs ys ], two Lists';
    }
    const fillPlace = add(style.fill);
    const linePlace = add(style.line);
    const widthPlace = add(style.width);
    const sizePlace = add(style.size);
    const lengths = new Set(places.flatMap((place) => ('many' in place ? [place.many.length] : [])));
    if (lengths.size > 1) return `the Lists it is given are of different lengths (${[...lengths].join(', ')})`;
    const count = lengths.size === 0 ? 1 : [...lengths][0]!;
    const number = (place: number, index: number, name: string): number => {
        const n = numberOf(at(places[place]!, index));
        if (n === null) throw new Error(`${name} must be a number`);
        return n;
    };
    const colour = (place: number, index: number, name: string): string | null => {
        if (place < 0) return null;
        const value = at(places[place]!, index);
        if (value.t === 'nil') return null;
        const read = colourOf(value);
        if (read === null) throw new Error(`${name} is not a colour: ${show(value)}`);
        return read === 'none' ? null : cssColor(read as CardColor);
    };
    try {
        if (kind === 'path') {
            if (body.t !== 'list') return null;
            const points = pathPoints(body);
            if (!points) return 'path is [ x1 y1 x2 y2 … ], or [ xs ys ], two Lists of the same length';
            const fill = colour(fillPlace, 0, 'fill');
            const line = colour(linePlace, 0, 'line');
            into.push({ kind, points, fill, line: line ?? (fill ? null : '#1f1f1f'), width: widthPlace < 0 ? 1 : number(widthPlace, 0, 'width') });
            return null;
        }
        const drawn: DrawItem[] = [];
        for (let index = 0; index < count; index += 1) {
            if (kind === 'text') {
                const text = at(places[textPlace]!, index);
                if (text.t === 'nil') continue;
                const size = sizePlace < 0 ? 1 : number(sizePlace, index, 'size');
                if (![1, 2, 3, 4].includes(size)) throw new Error('size is 1 to 4');
                drawn.push({
                    kind, text: text.t === 'str' ? text.v : show(text),
                    x: number(coordinates[0]!, index, 'x'), y: number(coordinates[1]!, index, 'y'),
                    color: colour(fillPlace, index, 'fill') ?? '#1f1f1f', size: TEXT_SIZE_PX[size as TextSize]
                });
                continue;
            }
            const [x, y, w, h] = coordinates.map((place, part) => number(place, index, ['x', 'y', 'width', 'height'][part]!));
            const fill = colour(fillPlace, index, 'fill');
            const line = colour(linePlace, index, 'line');
            drawn.push({ kind, x: x!, y: y!, w: w!, h: h!, fill, line: line ?? (fill ? null : '#1f1f1f'), width: widthPlace < 0 ? 1 : number(widthPlace, index, 'width') });
        }
        into.push(...drawn);
        return null;
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
};

/** A path's points as x, y, x, y…: written so, or as two Lists of the same length, the xs and the ys. */
const pathPoints = (body: GuestValue & { t: 'list' }): number[] | null => {
    const [xs, ys] = body.items;
    if (body.items.length === 2 && xs?.t === 'list' && ys?.t === 'list') {
        if (xs.items.length !== ys.items.length) return null;
        const points: number[] = [];
        for (let index = 0; index < xs.items.length; index += 1) {
            const x = numberOf(xs.items[index]!);
            const y = numberOf(ys.items[index]!);
            if (x === null || y === null) return null;
            points.push(x, y);
        }
        return points;
    }
    const points = body.items.map(numberOf);
    return points.length % 2 === 0 && points.every((n) => n !== null) ? (points as number[]) : null;
};

/**
 * The point `x`, `y` pixels from the top-left of a box `width` by `height`
 * in the drawing's units (`view`, or the box's own pixels), each rounded to
 * a hundredth, as exact numbers: what a click on a drawing makes its value.
 */
export const drawingPoint = (x: number, y: number, width: number, height: number, view: readonly [number, number] | null): GuestValue => {
    const across = view ? (x * view[0]) / width : x;
    const down = view ? (y * view[1]) / height : y;
    const exact = (n: number): GuestValue => {
        let top = Math.round(n * 100);
        let bottom = 100;
        const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
        const common = gcd(top, bottom) || 1;
        top /= common;
        bottom /= common;
        return { t: 'num', n: String(top), d: String(bottom) };
    };
    return { t: 'list', items: [exact(across), exact(down)] };
};

/** Draws `drawing` on `context`, a canvas `width` by `height` CSS pixels, its view stretched to fill it. */
export const paintDrawing = (context: CanvasRenderingContext2D, drawing: Drawing, width: number, height: number): void => {
    const [sx, sy] = drawing.view ? [width / drawing.view[0], height / drawing.view[1]] : [1, 1];
    for (const item of drawing.items) {
        if (item.kind === 'text') {
            context.fillStyle = item.color;
            context.font = `${item.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(item.text, item.x * sx, item.y * sy);
            continue;
        }
        context.beginPath();
        if (item.kind === 'rect') context.rect(item.x * sx, item.y * sy, item.w * sx, item.h * sy);
        else if (item.kind === 'oval') context.ellipse((item.x + item.w / 2) * sx, (item.y + item.h / 2) * sy, Math.abs(item.w * sx) / 2, Math.abs(item.h * sy) / 2, 0, 0, Math.PI * 2);
        else if (item.kind === 'path') {
            for (let index = 0; index + 1 < item.points.length; index += 2) {
                const x = item.points[index]! * sx;
                const y = item.points[index + 1]! * sy;
                if (index === 0) context.moveTo(x, y);
                else context.lineTo(x, y);
            }
            if (item.fill) context.closePath();
        }
        if (item.fill) {
            context.fillStyle = item.fill;
            context.fill();
        }
        if (item.line && item.width > 0) {
            context.strokeStyle = item.line;
            context.lineWidth = item.width;
            context.lineJoin = 'round';
            context.stroke();
        }
    }
};
