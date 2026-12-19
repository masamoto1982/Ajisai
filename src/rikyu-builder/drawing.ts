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
import { ELLIPSE, LENS, SQUARE, outlineCorners } from './card-model';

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

const centreOf = (card: Card): Point => {
    const box = boxOf(card);
    return [box.x + box.width / 2, box.y + box.height / 2];
};

/** A place a line may start or end on a shape: the point, and the way out of the shape there, along which the line leaves it. */
export interface Port {
    readonly at: Point;
    readonly out: Point;
}

/** How sharply, in degrees, an outline of its own form must turn at a point for that point to be a corner. */
export const CORNER_TURN = 20;

/**
 * The places a line may start or end on `card` (pixels on the canvas): its
 * corners and the midpoints of its sides, going round its outline, a
 * corner first, each with its way out, along which a line leaves it (a
 * side's square to the side, a corner's halfway between its two sides').
 * A stock outline's corners are its polygon's (a rectangle's four, a
 * lens's two, its arcs being its sides); an outline of its own form (turned
 * or joined) has a corner wherever it turns by CORNER_TURN degrees or more,
 * so a joined circle's arc is one side, its midpoint halfway along it.
 * Only outer rings take lines, not holes. `null` for an ellipse, met
 * anywhere on its outline (ellipsePoint), and for an outline with no
 * corner at all.
 */
export const linePorts = (card: Card): Port[] | null => {
    if (!card.path && card.corners === ELLIPSE) return null;
    const rings = pixelRings(card);
    const outer = rings.filter((ring, i) => ring.length >= 3 && !rings.some((other, j) => j !== i && insideRings(ring[0]!, [other])));
    const unit = ([x, y]: Point): Point => {
        const length = Math.hypot(x, y) || 1;
        return [x / length, y / length];
    };
    /** The way out of the shape square to the run from `a` to `b`. */
    const normal = (a: Point, b: Point): Point => {
        const [dx, dy] = unit([b[0] - a[0], b[1] - a[1]]);
        const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const probe = Math.max(0.5, Math.hypot(b[0] - a[0], b[1] - a[1]) / 1000);
        return insideRings([middle[0] + dy * probe, middle[1] - dx * probe], rings) ? [-dy, dx] : [dy, -dx];
    };
    const ports: Port[] = [];
    for (const raw of outer) {
        // Points that lie on the run between their neighbours are no points of the outline.
        const ring = raw.filter((point, i) => {
            const before = raw[(i + raw.length - 1) % raw.length]!;
            const after = raw[(i + 1) % raw.length]!;
            return Math.abs((point[0] - before[0]) * (after[1] - point[1]) - (point[1] - before[1]) * (after[0] - point[0])) > 1e-9 &&
                (point[0] !== before[0] || point[1] !== before[1]);
        });
        const count = ring.length;
        if (count < 3) continue;
        const turn = (i: number): number => {
            const [a, b, c] = [ring[(i + count - 1) % count]!, ring[i]!, ring[(i + 1) % count]!];
            const [u, v] = [unit([b[0] - a[0], b[1] - a[1]]), unit([c[0] - b[0], c[1] - b[1]])];
            return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) * 180 / Math.PI;
        };
        // A stock polygon's every point is a corner; a lens's arcs, and an outline of its own form, are taken by how sharply they turn.
        const sharp = !!card.path || card.corners === LENS;
        const corners = ring.map((_, i) => i).filter((i) => !sharp || turn(i) >= CORNER_TURN);
        if (corners.length === 0) continue;
        corners.forEach((corner, k) => {
            const next = corners[(k + 1) % corners.length]!;
            const at = ring[corner]!;
            const before = normal(ring[(corner + count - 1) % count]!, at);
            const after = normal(at, ring[(corner + 1) % count]!);
            ports.push({ at, out: unit([before[0] + after[0], before[1] + after[1]]) });
            // The side from this corner to the next: its midpoint halfway along it.
            const run: Point[] = [];
            for (let i = corner; ; i = (i + 1) % count) {
                run.push(ring[i]!);
                if (run.length > 1 && i === next) break;
            }
            const lengths = run.slice(1).map((point, i) => distance(run[i]!, point));
            let half = lengths.reduce((sum, length) => sum + length, 0) / 2;
            for (let i = 0; i < lengths.length; i++) {
                if (half <= lengths[i]! || i === lengths.length - 1) {
                    const [a, b] = [run[i]!, run[i + 1]!];
                    const t = lengths[i]! === 0 ? 0 : Math.min(1, half / lengths[i]!);
                    // A straight side's way out, or an arc's where it lies, square to it there.
                    // On a point between two runs of an arc, square to both, halfway.
                    const both = (p: Point, q: Point, r: Point): Point => unit([normal(p, q)[0] + normal(q, r)[0], normal(p, q)[1] + normal(q, r)[1]]);
                    const square = t > 1 - 1e-6 && i + 2 < run.length ? both(a, b, run[i + 2]!)
                        : t < 1e-6 && i > 0 ? both(run[i - 1]!, a, b)
                            : normal(a, b);
                    const out: Point = Math.abs(square[0]) < 1e-6 ? [0, Math.sign(square[1])] : Math.abs(square[1]) < 1e-6 ? [Math.sign(square[0]), 0] : square;
                    ports.push({ at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out });
                    break;
                }
                half -= lengths[i]!;
            }
        });
    }
    return ports.length > 0 ? ports : null;
};

/** Where a line aimed from the middle of an ellipse `card` at `toward` leaves it: it is met anywhere, at no set angle. */
const ellipsePoint = (card: Card, toward: Point): Point => {
    const { x, y, width, height } = boxOf(card);
    const [cx, cy] = [x + width / 2, y + height / 2];
    const angle = Math.atan2((toward[1] - cy) / (height / 2), (toward[0] - cx) / (width / 2));
    return [cx + (width / 2) * Math.cos(angle), cy + (height / 2) * Math.sin(angle)];
};

const isPort = (end: Point | Port): end is Port => !Array.isArray(end);

/** How many points a line between shapes is drawn with: enough for its curve to look smooth. */
export const CURVE_POINTS = 33;

/**
 * The control point of the parabola a line from `start` to `end` runs in:
 * where the ways out of two ports meet, so it leaves one and comes into the
 * other square to their edges (an L bent once); else, as when two edges
 * face each other, ahead of the start's port by half the run its way, so
 * it leaves square to the start's edge and comes into the end in one bend;
 * between two bare points, the middle of the run (a straight line).
 */
export const curveControl = (start: Point | Port, end: Point | Port): Point => {
    const p0 = isPort(start) ? start.at : start;
    const p2 = isPort(end) ? end.at : end;
    if (isPort(start) && isPort(end)) {
        const [d0, d2] = [start.out, end.out];
        const denominator = d0[0] * d2[1] - d0[1] * d2[0];
        if (Math.abs(denominator) > 1e-9) {
            const [rx, ry] = [p2[0] - p0[0], p2[1] - p0[1]];
            const t = (rx * d2[1] - ry * d2[0]) / denominator;
            const u = (rx * d0[1] - ry * d0[0]) / denominator;
            if (t > 1e-6 && u > 1e-6) return [p0[0] + d0[0] * t, p0[1] + d0[1] * t];
        }
    }
    const ahead = (port: Port, from: Point, to: Point): Point => {
        const run = port.out[0] * (to[0] - from[0]) + port.out[1] * (to[1] - from[1]);
        const reach = run > SQUARE ? run / 2 : Math.max(2 * SQUARE, distance(from, to) / 2);
        return [from[0] + port.out[0] * reach, from[1] + port.out[1] * reach];
    };
    if (isPort(start)) return ahead(start, p0, p2);
    if (isPort(end)) return ahead(end, p2, p0);
    return [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
};

/**
 * The curve of a line from `start` to `end`, as CURVE_POINTS points (pixels):
 * a parabola, as a quadratic Bézier through curveControl, so it bends once,
 * never in an S, as a cord hung between two points does.
 */
export const curveBetween = (start: Point | Port, end: Point | Port): Point[] => {
    const p0 = isPort(start) ? start.at : start;
    const p2 = isPort(end) ? end.at : end;
    const p1 = curveControl(start, end);
    return Array.from({ length: CURVE_POINTS }, (_, i) => {
        const t = i / (CURVE_POINTS - 1);
        const u = 1 - t;
        const [w0, w1, w2] = [u * u, 2 * u * t, t * t];
        return [w0 * p0[0] + w1 * p1[0] + w2 * p2[0], w0 * p0[1] + w1 * p1[1] + w2 * p2[1]] as const;
    });
};

const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const curveLength = (points: readonly Point[]): number =>
    points.reduce((sum, point, i) => (i === 0 ? 0 : sum + distance(points[i - 1]!, point)), 0);

/**
 * The curve from a port of `from` (or the point `from`) to a port of `to`
 * (or the point `to`), as a drawing program's connector runs: two shapes
 * side by side are joined across (a right side to a left side), two one
 * above the other down (a bottom to a top), and two apart both ways by an
 * L, leaving one across and coming into the other down, or the other way;
 * of the pairs that so fit, the one whose curve is shortest, and of two
 * alike, the one leaving the start across when the shapes lie further apart
 * across than down. An ellipse, met anywhere, fits any.
 */
const connectorCurve = (from: Card | Point, to: Card | Point): Point[] => {
    const isCard = (end: Card | Point): end is Card => !Array.isArray(end);
    const box = (end: Card | Point): Rect => (isCard(end) ? boxOf(end) : { x: end[0], y: end[1], width: 0, height: 0 });
    const [a, b] = [box(from), box(to)];
    const apartAcross = Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width) > 0;
    const apartDown = Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height) > 0;
    const [dx, dy] = [b.x + b.width / 2 - (a.x + a.width / 2), b.y + b.height / 2 - (a.y + a.height / 2)];
    const across = Math.abs(dx) >= Math.abs(dy);
    /** Which way a port leaves: across, down, or (an ellipse's, or a free end) either. */
    const way = (end: Port | Point): 'across' | 'down' | 'any' =>
        !isPort(end) ? 'any' : end.out[1] === 0 ? 'across' : end.out[0] === 0 ? 'down' : 'any';
    const point = (end: Port | Point): Point => (isPort(end) ? end.at : end);
    /** Whether a port's way out heads towards `toward`. */
    const faces = (end: Port | Point, toward: Point): boolean =>
        !isPort(end) || end.out[0] * (toward[0] - end.at[0]) + end.out[1] * (toward[1] - end.at[1]) > 0;
    const fits = (start: Port | Point, end: Port | Point): boolean => {
        // Each port heads towards the other end, and two ways out square to each other meet ahead of both.
        if (!faces(start, point(end)) || !faces(end, point(start))) return false;
        if (isPort(start) && isPort(end) && start.out[0] * end.out[0] + start.out[1] * end.out[1] === 0) {
            const control = curveControl(start, end);
            if (!faces(start, control) || !faces(end, control)) return false;
        }
        const [ws, we] = [way(start), way(end)];
        if (apartAcross && apartDown) return ws === 'any' || we === 'any' || ws !== we;
        if (apartAcross) return ws !== 'down' && we !== 'down';
        if (apartDown) return ws !== 'across' && we !== 'across';
        return true;
    };
    const middle = (end: Card | Point): Point => (isCard(end) ? centreOf(end) : end);
    const ports = (end: Card | Point): (Port | Point | null)[] => (isCard(end) ? linePorts(end) ?? [null] : [end]);
    let best: { points: Point[]; cost: number } | null = null;
    let fallback: { points: Point[]; cost: number } | null = null;
    for (const start of ports(from)) {
        for (const end of ports(to)) {
            // An ellipse is met where a line from its middle to the curve's control leaves it, so the curve runs on straight from its middle.
            let s: Port | Point = start ?? ellipsePoint(from as Card, end === null ? middle(to) : point(end));
            let e: Port | Point = end ?? ellipsePoint(to as Card, point(s));
            if (start === null || end === null) {
                const control = curveControl(s, e);
                if (start === null) s = ellipsePoint(from as Card, control);
                if (end === null) e = ellipsePoint(to as Card, control);
            }
            const points = curveBetween(s, e);
            const cost = curveLength(points) - ((way(s) === 'across') === across ? 0.75 : 0);
            if (fits(s, e)) {
                if (!best || cost < best.cost) best = { points, cost };
            } else if (!fallback || cost < fallback.cost) {
                fallback = { points, cost };
            }
        }
    }
    return (best ?? fallback)!.points;
};

/**
 * The shape of `cards` a line's end is on, by its id: never a line, nor
 * the line itself.
 */
const endShape = (line: Card, cards: readonly Card[], id: string | undefined): Card | undefined =>
    id === undefined ? undefined : cards.find((card) => card.id === id && card !== line && !card.line);

/**
 * Whether `line` (a line card of `cards`, its sheet's) joins two shapes of
 * them. A line shows how one shape stands to another, so it is only ever
 * between two: one that does not is dropped (dropLooseLines).
 */
export const joinsTwo = (line: Card, cards: readonly Card[]): boolean => {
    const own = line.line;
    if (!own || own.from === own.to) return false;
    return endShape(line, cards, own.from) !== undefined && endShape(line, cards, own.to) !== undefined;
};

/** `cards` (one sheet's) without the lines that do not join two of its shapes, as their shape is deleted. */
export const dropLooseLines = (cards: readonly Card[]): Card[] =>
    cards.filter((card) => !card.line || joinsTwo(card, cards));

/**
 * Lays `line` (a line card of `cards`, its sheet's) between the two shapes
 * it joins, as they lie now: from a port of one to a port of the other, in
 * a curve that leaves and comes in square to the shapes' edges
 * (connectorCurve). A line that does not join two shapes is left as it is,
 * to be dropped. Answers whether the line changed.
 */
export const routeLine = (line: Card, cards: readonly Card[]): boolean => {
    const own = line.line;
    if (!own || !joinsTwo(line, cards)) return false;
    const from = endShape(line, cards, own.from)!;
    const to = endShape(line, cards, own.to)!;
    const placed = boxRings([connectorCurve(from, to)]);
    const next: CardLine = { points: placed.rings[0]!, arrows: own.arrows, from: from.id, to: to.id };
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
