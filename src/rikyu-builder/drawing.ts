// Drawing a shape's outline beyond the stock outlines (spec/gui-semantics.md,
// Sheet): an outline of any form, as one made by turning a shape, by joining
// shapes laid over one another, or by a line drawn round and closed; lines,
// which may run from shape to shape; and the geometry they all rest on.
//
// An outline is kept as rings of points, each a fraction of the shape's box
// (0 to 1 across and down), filled even-odd, so a ring inside another is a
// hole and the box can still be stretched by its handles. A line is kept the
// same way, as one open run of points. Turning and joining work in the
// canvas's pixels and lay the result back in a box on the grid.
//
// No DOM here: every rule is tested on its own.

/*! Rikyu Builder joins shapes with polygon-clipping (c) 2018 Mike Fogel, portions (c) 2016 Alexander Milevski, and splaytree (c) Alexander Milevski, under the MIT License, and robust-predicates (Unlicense): see vendor/polygon-clipping/LICENSE.txt */
import polygonClipping from 'polygon-clipping';
import type { Card, Rect } from './card-model';
import { ELLIPSE, SQUARE, outlineCorners } from './card-model';

export type Point = readonly [number, number];
export type Ring = readonly Point[];

/** How many corners stand for an ellipse wherever one has to be a polygon: when it is turned or joined. */
export const ELLIPSE_POINTS = 96;

/** An ellipse filling its box, as a ring of `ELLIPSE_POINTS` points. */
export const ellipseRing = (points = ELLIPSE_POINTS): Point[] =>
    Array.from({ length: points }, (_, i) => {
        const angle = (2 * Math.PI * i) / points;
        return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)] as const;
    });

const RECTANGLE: Ring = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** A shape's outline as rings within its box: its own drawn form, or its stock outline's. */
export const outlineRings = (card: Pick<Card, 'corners' | 'path'>): Ring[] => {
    if (card.path && card.path.length > 0) return card.path.map((ring) => [...ring]);
    if (card.corners === ELLIPSE) return [ellipseRing()];
    if (card.corners === 4) return [RECTANGLE];
    return [outlineCorners(card.corners)];
};

/** `rings` (fractions of `box`) where they lie on the canvas, in pixels. */
export const toPixels = (rings: readonly Ring[], box: Rect): Point[][] =>
    rings.map((ring) => ring.map(([x, y]) => [box.x + x * box.width, box.y + y * box.height] as const));

const boxOf = (card: Pick<Card, 'x' | 'y' | 'rows' | 'columns'>): Rect =>
    ({ x: card.x, y: card.y, width: card.columns * SQUARE, height: card.rows * SQUARE });

/** A shape's outline on the canvas, in pixels. */
export const pixelRings = (card: Card): Point[][] => toPixels(outlineRings(card), boxOf(card));

const round4 = (at: number): number => Math.round(at * 10000) / 10000;
/** A point within a box is kept to a millionth of it: a hair, at any size a page holds. */
const round6 = (at: number): number => Math.round(at * 1e6) / 1e6;

/**
 * The box on the grid that holds `rings` (pixels), from the grid line at or
 * before their least point to the one at or after their greatest, at least
 * one square each way (a flat line in the middle of its one square), and
 * the rings as fractions of it.
 */
export const boxRings = (rings: readonly Ring[]): { x: number; y: number; rows: number; columns: number; rings: Point[][] } => {
    const points = rings.flat();
    const span = (values: number[]): [number, number] => {
        let low = Math.floor(Math.min(...values) / SQUARE + 1e-6) * SQUARE;
        let high = Math.ceil(Math.max(...values) / SQUARE - 1e-6) * SQUARE;
        if (high - low < SQUARE) {
            const middle = (Math.min(...values) + Math.max(...values)) / 2;
            low = Math.floor((middle - SQUARE / 2) / SQUARE + 0.5) * SQUARE;
            high = low + SQUARE;
        }
        return [low, high];
    };
    const [left, right] = span(points.map(([x]) => x));
    const [top, bottom] = span(points.map(([, y]) => y));
    const width = right - left;
    const height = bottom - top;
    return {
        x: left,
        y: top,
        columns: width / SQUARE,
        rows: height / SQUARE,
        rings: rings.map((ring) => ring.map(([x, y]) => [round6((x - left) / width), round6((y - top) / height)] as const))
    };
};

// ── Turning and flipping ────────────────────────────────────────────────────

/** A way to turn or flip: a turn by `degrees` clockwise, or a flip across the upright (`horizontal`) or the level (`vertical`) middle. */
export type Turn = { readonly degrees: number } | { readonly flip: 'horizontal' | 'vertical' };

const sameRings = (a: readonly Ring[], b: readonly Ring[]): boolean => {
    if (a.length !== b.length) return false;
    return a.every((ring, index) => {
        const other = b[index]!;
        if (ring.length !== other.length) return false;
        return ring.every(([x, y]) => other.some(([ox, oy]) => Math.abs(x - ox) < 2e-3 && Math.abs(y - oy) < 2e-3));
    });
};

/**
 * Turns or flips `cards` together about the middle of the box that holds
 * them all, as a drawing program turns a selection: each outline (or line)
 * is turned in pixels and laid in the box on the grid that holds it, so a
 * shape's box stays upright and its handles still stretch it, while its
 * outline takes any form. A rectangle or an ellipse turned by a quarter
 * stays one, its width and height swapped; any other outline that comes
 * back to its own stock form keeps it. A shape's value is not turned: text
 * is always read upright. Answers whether anything changed.
 */
export const turnCards = (cards: readonly Card[], turn: Turn): boolean => {
    if (cards.length === 0) return false;
    const boxes = cards.map(boxOf);
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    let move: (point: Point) => Point;
    if ('flip' in turn) {
        move = turn.flip === 'horizontal' ? ([x, y]) => [2 * cx - x, y] : ([x, y]) => [x, 2 * cy - y];
    } else {
        const degrees = ((turn.degrees % 360) + 360) % 360;
        if (degrees === 0) return false;
        const radians = (degrees * Math.PI) / 180;
        // A quarter turn is exact, so four of them give back what was there.
        const quarter = degrees % 90 === 0;
        const cos = quarter ? Math.round(Math.cos(radians)) : Math.cos(radians);
        const sin = quarter ? Math.round(Math.sin(radians)) : Math.sin(radians);
        // Clockwise on the screen, whose y runs down.
        move = ([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
    }
    const axial = 'flip' in turn || turn.degrees % 90 === 0;
    let changed = false;
    cards.forEach((card, index) => {
        const box = boxes[index]!;
        const before = JSON.stringify([card.x, card.y, card.rows, card.columns, card.path, card.line?.points]);
        if (card.line) {
            const placed = boxRings([toPixels([card.line.points], box)[0]!.map(move)]);
            Object.assign(card, { x: placed.x, y: placed.y, rows: placed.rows, columns: placed.columns });
            card.line = { ...card.line, points: placed.rings[0]! };
        } else {
            const placed = boxRings(toPixels(outlineRings(card), box).map((ring) => ring.map(move)));
            Object.assign(card, { x: placed.x, y: placed.y, rows: placed.rows, columns: placed.columns });
            const stock = !card.path && (card.corners === 4 || card.corners === ELLIPSE) && axial;
            if (stock || sameRings(placed.rings, outlineRings({ corners: card.corners }))) delete card.path;
            else card.path = placed.rings;
        }
        if (JSON.stringify([card.x, card.y, card.rows, card.columns, card.path, card.line?.points]) !== before) changed = true;
    });
    return changed;
};

// ── Joining shapes laid over one another ────────────────────────────────────

/**
 * How shapes are joined into a new one, as an image editor joins paths:
 * all they cover (union); only where they all overlap (intersect); the one
 * furthest back with the others cut out of it (subtract); or what they
 * cover with the overlaps taken out (exclude).
 */
export type Join = 'union' | 'intersect' | 'subtract' | 'exclude';
export const JOINS: readonly Join[] = ['union', 'intersect', 'subtract', 'exclude'];
export const JOIN_NAMES: Readonly<Record<Join, string>> = {
    union: 'Union (all they cover)',
    intersect: 'Overlap only',
    subtract: 'Cut from the back one',
    exclude: 'Leave out the overlaps'
};

type Geom = [number, number][][][];

/** A shape's outline, even-odd, as the clipping library's polygons. */
const geomOf = (card: Card): Geom => {
    const rings = pixelRings(card).filter((ring) => ring.length >= 3);
    const polygons: Geom[] = rings.map((ring) => [[ring.map(([x, y]) => [x, y] as [number, number])]]);
    if (polygons.length === 0) return [];
    return polygons.length === 1 ? polygons[0]! : polygonClipping.xor(polygons[0]!, ...polygons.slice(1));
};

/**
 * The outline `join` makes of `cards` (back to front, two or more shapes
 * and no lines), as a box on the grid and rings within it; null when it
 * leaves nothing (shapes that do not overlap, intersected).
 */
export const joinOutlines = (cards: readonly Card[], join: Join): { x: number; y: number; rows: number; columns: number; rings: Point[][] } | null => {
    const geoms = cards.filter((card) => !card.line).map(geomOf).filter((geom) => geom.length > 0);
    if (geoms.length < 2) return null;
    const [first, ...rest] = geoms as [Geom, ...Geom[]];
    const joined = join === 'union' ? polygonClipping.union(first, ...rest)
        : join === 'intersect' ? polygonClipping.intersection(first, ...rest)
            : join === 'subtract' ? polygonClipping.difference(first, ...rest)
                : polygonClipping.xor(first, ...rest);
    // Each ring is closed by its first point given again; a ring keeps its corners once.
    const rings = joined.flat().map((ring) => ring.slice(0, -1) as Point[]).filter((ring) => ring.length >= 3 && Math.abs(ringArea(ring)) > 0.5);
    if (rings.length === 0) return null;
    return boxRings(rings);
};

/** A ring's area, signed by which way it runs. */
export const ringArea = (ring: Ring): number => {
    let area = 0;
    ring.forEach(([x0, y0], i) => {
        const [x1, y1] = ring[(i + 1) % ring.length]!;
        area += x0 * y1 - x1 * y0;
    });
    return area / 2;
};

/** Whether `point` lies inside `rings`, even-odd. */
export const insideRings = (point: Point, rings: readonly Ring[]): boolean => {
    const [px, py] = point;
    let inside = false;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
            const [xi, yi] = ring[i]!;
            const [xj, yj] = ring[j]!;
            if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
    }
    return inside;
};

// ── Lines ───────────────────────────────────────────────────────────────────

/** Which ends of a line carry an arrowhead. */
export type Arrows = 'none' | 'start' | 'end' | 'both';
export const ARROWS: readonly Arrows[] = ['none', 'start', 'end', 'both'];
export const ARROW_NAMES: Readonly<Record<Arrows, string>> = { none: 'None', start: 'At the start', end: 'At the end', both: 'At both ends' };

/**
 * A line: its points within its box, start first, and its arrowheads; it
 * may start or end on a shape (`from`, `to`, by the shape's id), and then
 * that end stays on the shape's outline wherever the shape goes.
 */
export interface CardLine {
    readonly points: Ring;
    readonly arrows: Arrows;
    readonly from?: string;
    readonly to?: string;
}

/** The point the arrowheads of a line `width` pixels wide reach back from its end, in pixels. */
export const arrowLength = (width: number): number => 6 + 3 * Math.max(1, width);

/**
 * An arrowhead's three corners, at the end `tip` of a line whose last run
 * comes from `from`: a narrow triangle, its point on the tip.
 */
export const arrowHead = (from: Point, tip: Point, width: number): Point[] => {
    const length = arrowLength(width);
    const dx = tip[0] - from[0];
    const dy = tip[1] - from[1];
    const run = Math.hypot(dx, dy) || 1;
    const ux = dx / run;
    const uy = dy / run;
    const half = length * 0.4;
    const bx = tip[0] - ux * length;
    const by = tip[1] - uy * length;
    return [tip, [bx - uy * half, by + ux * half], [bx + uy * half, by - ux * half]];
};

/**
 * Where a ray from `centre` towards `toward` leaves `rings` (pixels): the
 * furthest crossing along it, so a line meets the outer edge of a shape
 * with a hollow; the centre itself when it crosses none.
 */
export const edgeToward = (rings: readonly Ring[], centre: Point, toward: Point): Point => {
    const dx = toward[0] - centre[0];
    const dy = toward[1] - centre[1];
    if (dx === 0 && dy === 0) return centre;
    let best = -1;
    for (const ring of rings) {
        ring.forEach(([x0, y0], i) => {
            const [x1, y1] = ring[(i + 1) % ring.length]!;
            const ex = x1 - x0;
            const ey = y1 - y0;
            const denominator = dx * ey - dy * ex;
            if (Math.abs(denominator) < 1e-12) return;
            const t = ((x0 - centre[0]) * ey - (y0 - centre[1]) * ex) / denominator;
            const u = ((x0 - centre[0]) * dy - (y0 - centre[1]) * dx) / denominator;
            if (t >= 0 && u >= -1e-9 && u <= 1 + 1e-9 && t > best) best = t;
        });
    }
    return best < 0 ? centre : [centre[0] + dx * best, centre[1] + dy * best];
};

const centreOf = (card: Card): Point => {
    const box = boxOf(card);
    return [box.x + box.width / 2, box.y + box.height / 2];
};

/**
 * The first point of `rings` (pixels) on the run from `from` to `to`, or
 * `null` when the run crosses none.
 */
const firstCrossing = (rings: readonly Ring[], from: Point, to: Point): Point | null => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    let best = Infinity;
    for (const ring of rings) {
        ring.forEach(([x0, y0], i) => {
            const [x1, y1] = ring[(i + 1) % ring.length]!;
            const ex = x1 - x0;
            const ey = y1 - y0;
            const denominator = dx * ey - dy * ex;
            if (Math.abs(denominator) < 1e-12) return;
            const t = ((x0 - from[0]) * ey - (y0 - from[1]) * ex) / denominator;
            const u = ((x0 - from[0]) * dy - (y0 - from[1]) * dx) / denominator;
            if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) best = t;
        });
    }
    return best === Infinity ? null : [from[0] + dx * best, from[1] + dy * best];
};

/**
 * The four points a line may start or end on, on `card`'s outline on the
 * canvas (pixels): the midpoints of its box's top, right, bottom and left
 * edges, where its handles stand when it is selected, each taken straight
 * in across the box to where it first meets the outline (a rectangle's,
 * a lens's or an ellipse's lie on it already; a triangle's left and right
 * meet its slopes halfway down); so a shape of any form, an asymmetric one
 * joined from others among them, is met at four tidy places. `null` for an
 * ellipse, which is met anywhere on its outline.
 */
export const sideMidpoints = (card: Card): Point[] | null => {
    if (!card.path && card.corners === ELLIPSE) return null;
    const { x, y, width, height } = boxOf(card);
    const rings = pixelRings(card);
    const middle: Point = [x + width / 2, y + height / 2];
    const edges: [Point, Point][] = [
        [[middle[0], y], [middle[0], y + height]],
        [[x + width, middle[1]], [x, middle[1]]],
        [[middle[0], y + height], [middle[0], y]],
        [[x, middle[1]], [x + width, middle[1]]]
    ];
    return edges.map(([edge, across]) => firstCrossing(rings, edge, across) ?? edge);
};

const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Where a line's end on `shape` lies, the line running on to `aim`: the side's midpoint nearest it, or, on an ellipse, where a ray from its middle to it leaves the outline. */
const endOn = (shape: Card, aim: Point): Point => {
    const middles = sideMidpoints(shape);
    if (!middles || middles.length === 0) return edgeToward(pixelRings(shape), centreOf(shape), aim);
    return middles.reduce((best, point) => (distance(point, aim) < distance(best, aim) ? point : best));
};

/**
 * The two ends of a straight line between `from` and `to`: the pair of
 * side midpoints nearest each other (an ellipse's end lying where a ray
 * from its middle to the other end leaves it), so the line is as short as
 * the sides allow.
 */
const endsBetween = (from: Card, to: Card): [Point, Point] => {
    const fromMiddles = sideMidpoints(from);
    const toMiddles = sideMidpoints(to);
    if (!fromMiddles?.length && !toMiddles?.length) {
        return [edgeToward(pixelRings(from), centreOf(from), centreOf(to)), edgeToward(pixelRings(to), centreOf(to), centreOf(from))];
    }
    let best: [Point, Point] | null = null;
    for (const start of fromMiddles?.length ? fromMiddles : [null]) {
        for (const end of toMiddles?.length ? toMiddles : [null]) {
            const a = start ?? endOn(from, end!);
            const b = end ?? endOn(to, a);
            if (!best || distance(a, b) < distance(best[0], best[1])) best = [a, b];
        }
    }
    return best!;
};

/**
 * Lays the ends of `line` (a line card of `cards`, its sheet's) on the
 * shapes it starts or ends on, each at one of the four midpoints of the
 * shape's sides (sideMidpoints), the one nearest the line's next point
 * (for a line of two points between two shapes, the pair nearest each
 * other), or, on an ellipse,
 * where the line, aimed from its middle at that point (or the other end),
 * leaves its outline; an end whose shape is gone lets go of it. Answers
 * whether the line changed.
 */
export const routeLine = (line: Card, cards: readonly Card[]): boolean => {
    const own = line.line;
    if (!own || (!own.from && !own.to)) return false;
    const find = (id: string | undefined): Card | undefined =>
        id === undefined ? undefined : cards.find((card) => card.id === id && card !== line && !card.line);
    const from = find(own.from);
    const to = find(own.to);
    const points = toPixels([own.points], boxOf(line))[0]!;
    if (points.length < 2) return false;
    const last = points.length - 1;
    if (from && to && points.length === 2) {
        [points[0], points[1]] = endsBetween(from, to);
    } else {
        if (from) points[0] = endOn(from, points[1]!);
        if (to) points[last] = endOn(to, points[last - 1]!);
    }
    const placed = boxRings([points]);
    const next: CardLine = {
        points: placed.rings[0]!,
        arrows: own.arrows,
        ...(from ? { from: from.id } : {}),
        ...(to ? { to: to.id } : {})
    };
    const before = JSON.stringify([line.x, line.y, line.rows, line.columns, own]);
    Object.assign(line, { x: placed.x, y: placed.y, rows: placed.rows, columns: placed.columns, line: next });
    return JSON.stringify([line.x, line.y, line.rows, line.columns, next]) !== before;
};

/** Lays the ends of every line of `cards` (one sheet's) on its shapes; answers whether any changed. */
export const routeLines = (cards: readonly Card[]): boolean => {
    let changed = false;
    for (const card of cards) if (card.line && routeLine(card, cards)) changed = true;
    return changed;
};

/**
 * `points` with the points that hardly bend it left out (Ramer–Douglas–
 * Peucker, within `tolerance` pixels), as a hand-drawn stroke is kept: its
 * form, not every tremor.
 */
export const simplifyStroke = (points: readonly Point[], tolerance = 1.5): Point[] => {
    if (points.length <= 2) return [...points];
    const keep = new Array<boolean>(points.length).fill(false);
    keep[0] = true;
    keep[points.length - 1] = true;
    const stack: [number, number][] = [[0, points.length - 1]];
    while (stack.length > 0) {
        const [first, last] = stack.pop()!;
        const [ax, ay] = points[first]!;
        const [bx, by] = points[last]!;
        const run = Math.hypot(bx - ax, by - ay);
        let far = -1;
        let farthest = tolerance;
        for (let i = first + 1; i < last; i += 1) {
            const [px, py] = points[i]!;
            const distance = run === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / run;
            if (distance > farthest) {
                far = i;
                farthest = distance;
            }
        }
        if (far >= 0) {
            keep[far] = true;
            stack.push([first, far], [far, last]);
        }
    }
    return points.filter((_, i) => keep[i]);
};

/** How near, in pixels, a line's end must come to its start to close it into a shape. */
export const CLOSE_REACH = 10;

/** Whether a line drawn through `points` (pixels) ends where it started, closing round an area. */
export const closesRound = (points: readonly Point[]): boolean => {
    if (points.length < 3) return false;
    const [sx, sy] = points[0]!;
    const [ex, ey] = points[points.length - 1]!;
    if (Math.hypot(ex - sx, ey - sy) > CLOSE_REACH) return false;
    return Math.abs(ringArea(points.slice(0, -1))) >= SQUARE * SQUARE / 2;
};

// ── Drawing them ────────────────────────────────────────────────────────────

/**
 * Rings as one CSS `polygon(evenodd, …)` over the box, in percent: every
 * ring after the first is reached from the first's start and left back to
 * it, a seam run there and back that encloses nothing, so holes stay holes.
 */
export const ringsClipPath = (rings: readonly Ring[]): string => {
    const percent = ([x, y]: Point): string => `${round4(x * 100)}% ${round4(y * 100)}%`;
    const points: Point[] = [];
    rings.forEach((ring, index) => {
        if (ring.length === 0) return;
        points.push(...ring, ring[0]!);
        if (index > 0) points.push(rings[0]![0]!);
    });
    return `polygon(evenodd, ${points.map(percent).join(', ')})`;
};

/** Rings as an SVG path's `d`, scaled by `width` and `height`. */
export const ringsPath = (rings: readonly Ring[], width = 100, height = 100): string =>
    rings.filter((ring) => ring.length > 0).map((ring) =>
        `M${ring.map(([x, y]) => `${round4(x * width)} ${round4(y * height)}`).join(' L')} Z`).join(' ');

const roomCache = new Map<string, { left: number; top: number; width: number; height: number; middle: number }>();

/**
 * The room a drawn outline holds for its value: the largest rectangle
 * found inside it on a 24 by 24 sampling of its box, and the height of its
 * centre of area, as for the stock outlines.
 */
export const drawnTextRoom = (rings: readonly Ring[]): { left: number; top: number; width: number; height: number; middle: number } => {
    const key = JSON.stringify(rings);
    const known = roomCache.get(key);
    if (known) return known;
    const n = 24;
    const inside: boolean[][] = Array.from({ length: n }, (_, row) =>
        Array.from({ length: n }, (_, column) => insideRings([(column + 0.5) / n, (row + 0.5) / n], rings)));
    // Largest rectangle of inside cells: for each row, the histogram of inside runs upward.
    const heights = new Array<number>(n).fill(0);
    let best = { area: 0, left: 0, top: 0, width: 1, height: 1 };
    for (let row = 0; row < n; row += 1) {
        for (let column = 0; column < n; column += 1) heights[column] = inside[row]![column] ? heights[column]! + 1 : 0;
        for (let column = 0; column < n; column += 1) {
            let low = Infinity;
            for (let end = column; end < n && heights[end]! > 0; end += 1) {
                low = Math.min(low, heights[end]!);
                const area = low * (end - column + 1);
                if (area > best.area) best = { area, left: column, top: row - low + 1, width: end - column + 1, height: low };
            }
        }
    }
    let area = 0;
    let cy = 0;
    for (const ring of rings) {
        ring.forEach(([x0, y0], i) => {
            const [x1, y1] = ring[(i + 1) % ring.length]!;
            const cross = x0 * y1 - x1 * y0;
            area += cross;
            cy += (y0 + y1) * cross;
        });
    }
    const room = best.area === 0
        ? { left: 0, top: 0, width: 1, height: 1, middle: 0.5 }
        : {
            left: best.left / n, top: best.top / n, width: best.width / n, height: best.height / n,
            middle: area === 0 ? 0.5 : round4(cy / (3 * area))
        };
    if (roomCache.size > 200) roomCache.clear();
    roomCache.set(key, room);
    return room;
};

// ── Groups and fixing to the canvas ─────────────────────────────────────────

/** The outermost group `card` is in, or none. */
export const outerGroup = (card: Card): string | undefined => card.groups?.[0];

/**
 * `chosen` with every shape of `cards` that shares an outermost group with
 * one of them, in `cards`' order: what a click on a grouped shape takes.
 */
export const withGroups = (cards: readonly Card[], chosen: readonly Card[]): Card[] => {
    const groups = new Set(chosen.flatMap((card) => (outerGroup(card) ? [outerGroup(card)!] : [])));
    return cards.filter((card) => chosen.includes(card) || (outerGroup(card) !== undefined && groups.has(outerGroup(card)!)));
};

/**
 * Makes `chosen` (two or more) one group, `id`, round whatever groups they
 * are in already, so ungrouping gives those back. Answers whether it did.
 */
export const groupCards = (chosen: readonly Card[], id: string): boolean => {
    if (chosen.length < 2) return false;
    const outer = new Set(chosen.map(outerGroup));
    // Already one group and nothing more: grouping again adds nothing.
    if (outer.size === 1 && !outer.has(undefined)) return false;
    for (const card of chosen) card.groups = [id, ...(card.groups ?? [])];
    return true;
};

/** Takes `chosen` out of their outermost group, leaving any group inside it. Answers whether any was grouped. */
export const ungroupCards = (chosen: readonly Card[]): boolean => {
    let changed = false;
    for (const card of chosen) {
        if (!card.groups || card.groups.length === 0) continue;
        changed = true;
        const rest = card.groups.slice(1);
        if (rest.length > 0) card.groups = rest;
        else delete card.groups;
    }
    return changed;
};

/** Fixes `chosen` to the canvas, or lets them go; answers whether any changed. */
export const lockCards = (chosen: readonly Card[], locked: boolean): boolean => {
    let changed = false;
    for (const card of chosen) {
        if ((card.locked === true) === locked) continue;
        changed = true;
        if (locked) card.locked = true;
        else delete card.locked;
    }
    return changed;
};

/**
 * A new line through `points` (pixels, two or more, start first), or, when
 * it ends where it started round an area, a new shape of that outline: its
 * box on the grid and its points within it.
 */
export const drawnFigure = (points: readonly Point[]): { closed: boolean; x: number; y: number; rows: number; columns: number; rings: Point[][] } => {
    const closed = closesRound(points);
    const kept = closed ? points.slice(0, -1) : [...points];
    return { closed, ...boxRings([kept]) };
};

/** Whether `point` lies inside `rings` or within `reach` pixels of their edge, as a line's end drawn onto a shape's edge does. */
export const onRings = (point: Point, rings: readonly Ring[], reach: number): boolean => {
    if (insideRings(point, rings)) return true;
    const [px, py] = point;
    return rings.some((ring) => ring.some(([x0, y0], i) => {
        const [x1, y1] = ring[(i + 1) % ring.length]!;
        const ex = x1 - x0;
        const ey = y1 - y0;
        const run = ex * ex + ey * ey;
        const t = run === 0 ? 0 : Math.max(0, Math.min(1, ((px - x0) * ex + (py - y0) * ey) / run));
        return Math.hypot(px - (x0 + t * ex), py - (y0 + t * ey)) <= reach;
    }));
};
