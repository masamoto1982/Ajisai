// A drawing (Rikyu Builder specification, Sheet): a board whose picture is
// a List of things to draw, each a Record of one of four kinds — `rect`,
// `oval`, `path` and `text` — with `fill`, `line`, `width` and `size`, and
// one `view` that sets the drawing's own width and height. Lists given
// where a number or a colour goes draw one thing per element, so a bar
// chart is one Record, not a loop; nested Lists are drawn flat, and NIL
// draws nothing, so a part of a drawing can be left out by a formula.

import type { GuestValue } from './guest-language';
import { colourOf, COLOUR_NAMES, cssColor, TEXT_SIZE_PX, type CardColor, type TextSize } from './card-model';
import { numberOf } from './effects';

/** Which side of its point a text stands on: `center` (the default) has the point at its middle, `left` at its start, `right` at its end. */
export type TextAlign = 'left' | 'center' | 'right';
const ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];

/** One thing drawn, in the drawing's own units (`view`), its colours already read. */
export type DrawItem = (
    | { readonly kind: 'rect' | 'oval'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: string | null; readonly line: string | null; readonly width: number }
    | { readonly kind: 'path'; readonly points: readonly number[]; readonly fill: string | null; readonly line: string | null; readonly width: number }
    | { readonly kind: 'text'; readonly text: string; readonly x: number; readonly y: number; readonly color: string; readonly size: number; readonly align: TextAlign }
) & {
    /** The box `[ x y width height ]` outside which nothing of it is drawn, if it is given one. */
    readonly clip?: readonly [number, number, number, number];
};

export interface Drawing {
    readonly items: readonly DrawItem[];
    /** The drawing's own width and height, stretched to fill the shape's box; the box's own pixels when none is given. */
    readonly view: readonly [number, number] | null;
    /** Why an item could not be drawn, by its place among the items (counted from 1). */
    readonly problems: readonly string[];
}

const KINDS = ['rect', 'oval', 'path', 'text'] as const;
/** Every key an item is read by; any other is said, and the rest drawn. */
const KEYS: readonly string[] = [...KINDS, 'view', 'at', 'fill', 'line', 'width', 'size', 'align', 'clip'];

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
        const unknown = each.t === 'record'
            ? each.entries.flatMap(([name]) => (name.t === 'str' && KEYS.includes(name.v.toLowerCase()) ? [] : [name.t === 'str' ? name.v : show(name)]))
            : [];
        if (unknown.length > 0) {
            problems.push(`Item ${index + 1}: ${unknown.join(', ')} ${unknown.length === 1 ? 'is not a key' : 'are not keys'} a drawing reads; it reads ${KEYS.join(', ')}`);
        }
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
    /** The List written in `[ ]` that holds each place, so a name left there as a Symbol is shown in it. */
    const holders: (GuestValue | undefined)[] = [];
    const style = { fill: field(item, 'fill'), line: field(item, 'line'), width: field(item, 'width'), size: field(item, 'size'), align: field(item, 'align'), at: field(item, 'at') };
    const add = (value: GuestValue | undefined, holder?: GuestValue): number => {
        if (value === undefined) return -1;
        places.push(spread(value));
        holders.push(holder ?? (value.t === 'list' ? value : undefined));
        return places.length - 1;
    };
    // A name written inside [ ] is a Symbol, data, in Ajisai: said with how to write it so its value is used (S-07).
    const symbolHint = (name: string, holder: GuestValue | undefined): string => {
        const written = holder?.t === 'list' ? holder.items.map((each) => (each.t === 'sym' ? each.v : show(each))).join(' ') : name;
        return `${name} is a name inside [ ]; write { ${written} } to use its value`;
    };
    // Where the thing is: four numbers for a rect or an oval, the text and its point for a text.
    let coordinates: number[] = [];
    let textPlace = -1;
    if (kind === 'rect' || kind === 'oval') {
        if (body.t !== 'list' || body.items.length !== 4) return `${kind} is [ x y width height ]`;
        coordinates = body.items.map((each) => add(each, body));
    } else if (kind === 'text') {
        textPlace = add(body);
        if (style.at === undefined) return 'text needs at: [ x y ]';
        if (style.at.t !== 'list' || style.at.items.length !== 2) return 'at is [ x y ]';
        const at = style.at;
        coordinates = at.items.map((each) => add(each, at));
    } else {
        if (body.t !== 'list') return 'path is [ x1 y1 x2 y2 … ], or [ xs ys ], two Lists';
    }
    const clipGiven = field(item, 'clip');
    let clip: [number, number, number, number] | undefined;
    if (clipGiven !== undefined && clipGiven.t !== 'nil') {
        const box = clipGiven.t === 'list' && clipGiven.items.length === 4 ? clipGiven.items.map(numberOf) : null;
        const named = clipGiven.t === 'list' ? clipGiven.items.find((each) => each.t === 'sym') : undefined;
        if (named?.t === 'sym') return symbolHint(named.v, clipGiven);
        if (!box || box.some((n) => n === null) || box[2]! < 0 || box[3]! < 0) return 'clip is [ x y width height ], four numbers, the width and height not below 0';
        clip = box as [number, number, number, number];
    }
    const clipped = <T extends DrawItem>(drawn: T): T => (clip ? { ...drawn, clip } : drawn);
    const fillPlace = add(style.fill);
    const linePlace = add(style.line);
    const widthPlace = add(style.width);
    const sizePlace = add(style.size);
    const alignPlace = add(style.align);
    const lengths = new Set(places.flatMap((place) => ('many' in place ? [place.many.length] : [])));
    if (lengths.size > 1) return `the Lists it is given are of different lengths (${[...lengths].join(', ')})`;
    const count = lengths.size === 0 ? 1 : [...lengths][0]!;
    const number = (place: number, index: number, name: string): number => {
        const value = at(places[place]!, index);
        if (value.t === 'sym') throw new Error(symbolHint(value.v, holders[place]));
        const n = numberOf(value);
        if (n === null) throw new Error(`${name} must be a number`);
        return n;
    };
    const colour = (place: number, index: number, name: string): string | null => {
        if (place < 0) return null;
        const value = at(places[place]!, index);
        if (value.t === 'nil') return null;
        if (value.t === 'sym') throw new Error(symbolHint(value.v, holders[place]));
        const read = colourOf(value);
        if (read === null) throw new Error(`${name} is not a colour: ${show(value)}; ${COLOUR_NAMES}`);
        return read === 'none' ? null : cssColor(read as CardColor);
    };
    try {
        if (kind === 'path') {
            if (body.t !== 'list') return null;
            const named = body.items.flatMap((each) => (each.t === 'list' ? each.items : [each])).find((each) => each.t === 'sym');
            if (named?.t === 'sym') return symbolHint(named.v, body);
            const points = pathPoints(body, show);
            if (typeof points === 'string') return points;
            const fill = colour(fillPlace, 0, 'fill');
            const line = colour(linePlace, 0, 'line');
            into.push(clipped({ kind, points, fill, line: line ?? (fill ? null : '#1f1f1f'), width: widthPlace < 0 ? 1 : number(widthPlace, 0, 'width') }));
            return null;
        }
        const drawn: DrawItem[] = [];
        for (let index = 0; index < count; index += 1) {
            if (kind === 'text') {
                const text = at(places[textPlace]!, index);
                if (text.t === 'nil') continue;
                const size = sizePlace < 0 ? 1 : number(sizePlace, index, 'size');
                if (![1, 2, 3, 4].includes(size)) throw new Error('size is 1 to 4');
                const alignGiven = alignPlace < 0 ? null : at(places[alignPlace]!, index);
                const align = alignGiven === null || alignGiven.t === 'nil' ? 'center' : ALIGNS.find((each) => alignGiven.t === 'str' && alignGiven.v.toLowerCase() === each);
                if (!align) throw new Error(`align is 'left', 'center' or 'right', not ${show(alignGiven!)}`);
                drawn.push(clipped({
                    kind, text: text.t === 'str' ? text.v : show(text),
                    x: number(coordinates[0]!, index, 'x'), y: number(coordinates[1]!, index, 'y'),
                    color: colour(fillPlace, index, 'fill') ?? '#1f1f1f', size: TEXT_SIZE_PX[size as TextSize], align
                }));
                continue;
            }
            const [x, y, w, h] = coordinates.map((place, part) => number(place, index, ['x', 'y', 'width', 'height'][part]!));
            const fill = colour(fillPlace, index, 'fill');
            const line = colour(linePlace, index, 'line');
            drawn.push(clipped({ kind, x: x!, y: y!, w: w!, h: h!, fill, line: line ?? (fill ? null : '#1f1f1f'), width: widthPlace < 0 ? 1 : number(widthPlace, index, 'width') }));
        }
        into.push(...drawn);
        return null;
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
};

/**
 * A path's points as x, y, x, y…: written so, or as two Lists of the same
 * length, the xs and the ys. A point with NIL in it is a gap (V-08): the line
 * stops there and starts again at the next point, as a chart line stops
 * where a value is missing; the gap is kept as NaN, NaN. Anything else that
 * is not a number is said, by the point it stands in.
 */
const pathPoints = (body: GuestValue & { t: 'list' }, show: (value: GuestValue) => string): number[] | string => {
    const [xs, ys] = body.items;
    const pairs: [GuestValue, GuestValue][] = [];
    if (body.items.length === 2 && xs?.t === 'list' && ys?.t === 'list') {
        if (xs.items.length !== ys.items.length) return `path is [ xs ys ], two Lists of the same length, not ${xs.items.length} xs and ${ys.items.length} ys`;
        xs.items.forEach((x, index) => pairs.push([x, ys.items[index]!]));
    } else {
        if (body.items.length % 2 !== 0) return `path is [ x1 y1 x2 y2 … ], an even count of numbers, or [ xs ys ], two Lists; it has ${body.items.length}`;
        for (let index = 0; index < body.items.length; index += 2) pairs.push([body.items[index]!, body.items[index + 1]!]);
    }
    const points: number[] = [];
    for (const [index, [x, y]] of pairs.entries()) {
        if (x.t === 'nil' || y.t === 'nil') {
            points.push(NaN, NaN);
            continue;
        }
        const read = [numberOf(x), numberOf(y)];
        const wrong = read[0] === null ? x : read[1] === null ? y : null;
        if (wrong) return `path's point ${index + 1} has ${show(wrong)}, which is not a number (NIL leaves a gap in the line)`;
        points.push(read[0]!, read[1]!);
    }
    return points;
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
        context.save();
        if (item.clip) {
            const [x, y, w, h] = item.clip;
            context.beginPath();
            context.rect(x * sx, y * sy, w * sx, h * sy);
            context.clip();
        }
        paintItem(context, item, sx, sy, Math.min(sx, sy));
        context.restore();
    }
};

/** Draws one item, its units scaled by `sx` and `sy`, and a text's letters by `textScale`, the smaller of the two, so they keep their shape (V-09). */
const paintItem = (context: CanvasRenderingContext2D, item: DrawItem, sx: number, sy: number, textScale: number): void => {
    if (item.kind === 'text') {
        context.fillStyle = item.color;
        context.font = `${item.size * textScale}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        context.textAlign = item.align;
        context.textBaseline = 'middle';
        context.fillText(item.text, item.x * sx, item.y * sy);
        return;
    }
    context.beginPath();
    if (item.kind === 'rect') context.rect(item.x * sx, item.y * sy, item.w * sx, item.h * sy);
    else if (item.kind === 'oval') context.ellipse((item.x + item.w / 2) * sx, (item.y + item.h / 2) * sy, Math.abs(item.w * sx) / 2, Math.abs(item.h * sy) / 2, 0, 0, Math.PI * 2);
    else if (item.kind === 'path') {
        let starting = true;
        for (let index = 0; index + 1 < item.points.length; index += 2) {
            const x = item.points[index]! * sx;
            const y = item.points[index + 1]! * sy;
            if (Number.isNaN(x)) {
                if (!starting && item.fill) context.closePath();
                starting = true;
            } else if (starting) {
                context.moveTo(x, y);
                starting = false;
            } else context.lineTo(x, y);
        }
        if (item.fill && !starting) context.closePath();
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
};
