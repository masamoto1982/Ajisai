// The Sheet's cards (spec/gui-semantics.md, Sheet): each card is one named
// cell, a rectangle of grid paper the author shapes by its handles, holding
// a value or a formula written in Ajisai itself. Cards stand on the canvas
// as shapes do in a drawing program, on a grid of the squares they are
// measured in, and never over one another. A formula reads another card by
// its name.
//
// This module is the model and nothing else: no DOM, so every rule here is
// tested on its own. What a card's formula works out to is the
// interpreter's (`evaluate_book`); the cards are sent to it as `toBook`
// writes them.

/** A square's place, as the interpreter's addresses count it: column 0 is A, row 0 is 1. */
export interface CellAddress {
    readonly column: number;
    readonly row: number;
}

/** A rectangle of squares: its top-left square and how many it spans. */
export interface CellArea extends CellAddress {
    readonly columns: number;
    readonly rows: number;
}

/**
 * What a cell is. Every cell today is an entry: what is typed into it, a value
 * (`120`, `'tea'`) or a formula (`price qty MUL`). The kind is kept with
 * every cell so that other kinds (a button, a checkbox, a selector) join it
 * later without changing how a card is saved.
 */
export type CellKind = 'entry';

export interface CardCell {
    readonly kind: CellKind;
    readonly text: string;
}

/** A card: one cell, named, placed and shaped on the canvas. */
export interface Card {
    /** Stable across renames: what the canvas keys a card's element by. */
    readonly id: string;
    name: string;
    /** The card's top-left on the canvas, in pixels. */
    x: number;
    y: number;
    /** Its height and width, in squares of the grid. */
    rows: number;
    columns: number;
    /**
     * Its outline: a polygon of this many corners (3 to 12) filling its
     * width and height, 4 being a rectangle, or 0 for an ellipse.
     */
    corners: number;
    /** How its value is set within its outline. */
    align: CardAlign;
    /** Its fill, its outline's line, and its text's colour, size and font. */
    style: CardStyle;
    /** What the card holds; none while it is empty. */
    cell: CardCell | null;
}

/** One square's side, in pixels: the grid's pitch, fine as grid paper's. */
export const SQUARE = 8;
/** The pitch sheets were saved at before the grid was 8 pixels; a saved book without `grid` is at it. */
export const OLD_SQUARE = 28;
export const MAX_COLUMNS = 26 * 27;
export const MAX_ROWS = 9999;
/** A new card's shape: 32 by 96 pixels, as a spreadsheet's cell is wider than it is high. */
export const DEFAULT_CARD = { rows: 4, columns: 12, corners: 4 } as const;

/** The outlines a card may take: a polygon of 3 to 12 corners, or 0, an ellipse. */
export const CORNER_CHOICES: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0];

export const isCorners = (value: unknown): value is number =>
    typeof value === 'number' && CORNER_CHOICES.includes(value);

/**
 * The corners of a card's polygon outline within its box, each as fractions
 * of the box's width and height: a regular polygon whose corners lie on a
 * circle, one at the top (a flat top when the count is even), stretched so
 * it touches all four sides of the box. Four corners make the box itself.
 */
export const outlineCorners = (corners: number): [number, number][] => {
    const start = -Math.PI / 2 + (corners % 2 === 0 ? Math.PI / corners : 0);
    const points = Array.from({ length: corners }, (_, i) => {
        const angle = start + (2 * Math.PI * i) / corners;
        return [Math.cos(angle), Math.sin(angle)] as const;
    });
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const round = (at: number): number => Math.round(at * 10000) / 10000;
    return points.map(([x, y]) => [round((x - left) / (right - left)), round((y - top) / (bottom - top))]);
};

/** A card's outline as a CSS `clip-path` over its box, or `null` for a rectangle; 0 corners is an ellipse filling the box. */
export const cardOutline = (corners: number): string | null => {
    if (corners === 4) return null;
    if (corners === 0) return 'ellipse(50% 50% at 50% 50%)';
    const percent = (at: number): string => `${Math.round(at * 10000) / 100}%`;
    return `polygon(${outlineCorners(corners).map(([x, y]) => `${percent(x)} ${percent(y)}`).join(', ')})`;
};

/** How a card's value is set within its outline, across and down. */
export type AlignAcross = 'left' | 'center' | 'right';
export type AlignDown = 'top' | 'middle' | 'bottom';
export interface CardAlign {
    readonly across: AlignAcross;
    readonly down: AlignDown;
}
export const DEFAULT_ALIGN: CardAlign = { across: 'center', down: 'middle' };
const ACROSS: readonly AlignAcross[] = ['left', 'center', 'right'];
const DOWN: readonly AlignDown[] = ['top', 'middle', 'bottom'];

/** A rectangle within a card's box, as fractions of its width and height. */
export interface BoxPart {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** How wide a symmetric outline is across the height `y` (fractions of its box). */
const widthAcross = (points: readonly (readonly [number, number])[], y: number): number => {
    const across: number[] = [];
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % points.length]!;
        if ((y0 <= y && y <= y1) || (y1 <= y && y <= y0)) across.push(y0 === y1 ? x0 : x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        if (y0 === y1 && y0 === y) across.push(x1);
    });
    return across.length >= 2 ? Math.max(...across) - Math.min(...across) : 0;
};

/** The centre of area of a polygon (the shoelace formula). */
const centreOfArea = (points: readonly (readonly [number, number])[]): [number, number] => {
    let area = 0;
    let cx = 0;
    let cy = 0;
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % points.length]!;
        const cross = x0 * y1 - x1 * y0;
        area += cross;
        cx += (x0 + x1) * cross;
        cy += (y0 + y1) * cross;
    });
    return [cx / (3 * area), cy / (3 * area)];
};

const textRoom = new Map<number, { room: BoxPart; middle: number }>();

/**
 * The room a card's value has inside its outline: the largest rectangle the
 * outline holds, centred across it (every outline is symmetric about its
 * upright middle), and the height of the outline's centre of area, where
 * the eye finds a shape's middle: a triangle's two thirds of the way down,
 * not halfway. Stretching a shape stretches both with it, so they are
 * fractions of the box whatever its width and height.
 */
export const outlineTextRoom = (corners: number): { room: BoxPart; middle: number } => {
    const known = textRoom.get(corners);
    if (known) return known;
    let found: { room: BoxPart; middle: number };
    if (corners === 4) {
        found = { room: { left: 0, top: 0, width: 1, height: 1 }, middle: 0.5 };
    } else if (corners === 0) {
        // An ellipse holds a rectangle whose corners lie on it at 45 degrees.
        const inset = (1 - Math.SQRT1_2) / 2;
        found = { room: { left: inset, top: inset, width: Math.SQRT1_2, height: Math.SQRT1_2 }, middle: 0.5 };
    } else {
        const points = outlineCorners(corners);
        const steps = 100;
        const widths = Array.from({ length: steps + 1 }, (_, i) => widthAcross(points, i / steps));
        let best = { top: 0, bottom: 1, width: 0, area: -1 };
        for (let a = 0; a < steps; a += 1) {
            for (let b = a + 1; b <= steps; b += 1) {
                // A convex outline is narrowest, between two heights, at one of them.
                const width = Math.min(widths[a]!, widths[b]!);
                const area = width * (b - a);
                if (area > best.area) best = { top: a / steps, bottom: b / steps, width, area };
            }
        }
        const round = (at: number): number => Math.round(at * 10000) / 10000;
        found = {
            room: { left: round((1 - best.width) / 2), top: round(best.top), width: round(best.width), height: round(best.bottom - best.top) },
            middle: round(centreOfArea(points)[1])
        };
    }
    textRoom.set(corners, found);
    return found;
};

/**
 * Where a card's value is set inside its outline: within the room the
 * outline holds, against its top or its bottom, or, for the middle, on the
 * outline's centre of area (as far as the room lets it be centred there);
 * against its left, its right, or across its middle.
 */
export const textPlace = (corners: number, align: CardAlign): BoxPart => {
    const { room, middle } = outlineTextRoom(corners);
    if (align.down !== 'middle') return room;
    const reach = Math.min(middle - room.top, room.top + room.height - middle);
    return { left: room.left, top: middle - reach, width: room.width, height: 2 * reach };
};

export const isAlign = (value: unknown): value is CardAlign => {
    if (value === null || typeof value !== 'object') return false;
    const { across, down } = value as Record<string, unknown>;
    return ACROSS.includes(across as AlignAcross) && DOWN.includes(down as AlignDown);
};

// ── Style: fill, line and text, as a drawing program styles a shape ─────────

/**
 * The hues a colour is chosen from, each in four densities (1 pale and 2
 * light for fills, 3 the hue itself, 4 deep for text and lines): grey, then
 * the four hues of the design language, blue (what can be worked), green
 * (safe, done), red (danger, wrong) and orange (attention).
 */
export const HUES = ['grey', 'blue', 'green', 'red', 'orange'] as const;
export type Hue = (typeof HUES)[number];
export const DENSITIES = [1, 2, 3, 4] as const;

/**
 * A colour: one of the palette's (`blue-2`), white, black, none (no paint:
 * the desk shows through a fill, and no line is drawn), or, as a way out of
 * the palette, any `#rrggbb`.
 */
export type CardColor = string;

/** The palette's colours in OKLCH, by name. */
export const PALETTE: Readonly<Record<string, string>> = {
    white: 'oklch(1 0 0)',
    black: 'oklch(0 0 0)',
    'grey-1': 'oklch(0.95 0 0)', 'grey-2': 'oklch(0.87 0 0)', 'grey-3': 'oklch(0.52 0 0)', 'grey-4': 'oklch(0.44 0 0)',
    'blue-1': 'oklch(0.95 0.028 262.2)', 'blue-2': 'oklch(0.87 0.072 262.2)', 'blue-3': 'oklch(0.542 0.254 262.2)', 'blue-4': 'oklch(0.44 0.13 262.2)',
    'green-1': 'oklch(0.95 0.022 162.8)', 'green-2': 'oklch(0.87 0.056 162.8)', 'green-3': 'oklch(0.667 0.144 162.8)', 'green-4': 'oklch(0.44 0.095 162.8)',
    'red-1': 'oklch(0.95 0.034 36.6)', 'red-2': 'oklch(0.87 0.088 36.6)', 'red-3': 'oklch(0.666 0.225 36.6)', 'red-4': 'oklch(0.44 0.13 36.6)',
    'orange-1': 'oklch(0.95 0.04 76.6)', 'orange-2': 'oklch(0.87 0.103 76.6)', 'orange-3': 'oklch(0.791 0.166 76.6)', 'orange-4': 'oklch(0.44 0.092 76.6)'
};

export const isCardColor = (value: unknown): value is CardColor =>
    typeof value === 'string' && (value === 'none' || value in PALETTE || /^#[0-9a-f]{6}$/.test(value));

/** A colour as CSS paints it; `none` is transparent. */
export const cssColor = (color: CardColor): string =>
    color === 'none' ? 'transparent' : PALETTE[color] ?? color;

/** The line's widths, in pixels: none, then four. */
export const LINE_WIDTHS: readonly number[] = [0, 1, 2, 3, 4];
export const LINE_STYLES = ['solid', 'dashed', 'dotted', 'dash-dot'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

/** The four text sizes, small, large, emphasis and extra large, in the ratio 1 : √2 : 2 : 4√2. */
export const TEXT_SIZES = [1, 2, 3, 4] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const TEXT_SIZE_PX: Readonly<Record<TextSize, number>> = { 1: 12, 2: 17, 3: 24, 4: 68 };
export const TEXT_SIZE_NAMES: Readonly<Record<TextSize, string>> = { 1: 'Small', 2: 'Large', 3: 'Emphasis', 4: 'Extra large' };

/** The four fonts: monospaced (figures line up), sans-serif, serif and rounded. */
export const FONTS = ['mono', 'sans', 'serif', 'rounded'] as const;
export type CardFont = (typeof FONTS)[number];
export const FONT_NAMES: Readonly<Record<CardFont, string>> = { mono: 'Mono', sans: 'Sans', serif: 'Serif', rounded: 'Rounded' };

export interface CardStyle {
    readonly fill: CardColor;
    readonly line: CardColor;
    readonly lineWidth: number;
    readonly lineStyle: LineStyle;
    readonly textColor: CardColor;
    readonly textSize: TextSize;
    readonly font: CardFont;
}

/** A new shape's style: white paper, a hairline grey edge, small dark monospaced text. */
export const DEFAULT_STYLE: CardStyle = {
    fill: 'white',
    line: 'grey-2',
    lineWidth: 1,
    lineStyle: 'solid',
    textColor: 'black',
    textSize: 1,
    font: 'mono'
};

/** A saved style read back as untrusted: each well-formed part kept, the rest the default's. */
export const readStyle = (value: unknown): CardStyle => {
    if (value === null || typeof value !== 'object') return DEFAULT_STYLE;
    const saved = value as Record<string, unknown>;
    const pick = <T>(key: keyof CardStyle, ok: (v: unknown) => boolean): T =>
        (ok(saved[key]) ? saved[key] : DEFAULT_STYLE[key]) as T;
    return {
        fill: pick('fill', isCardColor),
        line: pick('line', isCardColor),
        lineWidth: pick('lineWidth', (v) => LINE_WIDTHS.includes(v as number)),
        lineStyle: pick('lineStyle', (v) => (LINE_STYLES as readonly unknown[]).includes(v)),
        textColor: pick('textColor', (v) => isCardColor(v) && v !== 'none'),
        textSize: pick('textSize', (v) => (TEXT_SIZES as readonly unknown[]).includes(v)),
        font: pick('font', (v) => (FONTS as readonly unknown[]).includes(v))
    };
};

/**
 * Gives every one of `cards` the style part `key` as `value`, as a drawing
 * program styles every chosen shape at once. Answers whether any changed.
 */
export const styleCards = <K extends keyof CardStyle>(cards: readonly Card[], key: K, value: CardStyle[K]): boolean => {
    let changed = false;
    for (const card of cards) {
        if (card.style[key] === value) continue;
        card.style = { ...card.style, [key]: value };
        changed = true;
    }
    return changed;
};

/** The dashes of a line of `width` pixels drawn as `style`, as SVG's `stroke-dasharray` writes them; none for a solid line. */
export const lineDashes = (style: LineStyle, width: number): string | null => {
    const w = Math.max(1, width);
    switch (style) {
        case 'solid': return null;
        case 'dashed': return `${4 * w} ${3 * w}`;
        case 'dotted': return `${w} ${2 * w}`;
        case 'dash-dot': return `${5 * w} ${2 * w} ${w} ${2 * w}`;
    }
};

// ── Addresses (of the squares a saved card from before cards were cells held) ──

/** 0 is A, 25 is Z, 26 is AA. */
export const columnName = (column: number): string => {
    const letter = (n: number): string => String.fromCharCode(65 + n);
    return column < 26 ? letter(column) : letter(Math.floor(column / 26) - 1) + letter(column % 26);
};

export const formatAddress = ({ column, row }: CellAddress): string => `${columnName(column)}${row + 1}`;

/** `B3` as column 1, row 2; anything that is not an address answers null. */
export const parseAddress = (text: string): CellAddress | null => {
    const match = /^([A-Z]{1,2})([1-9][0-9]{0,3})$/.exec(text.toUpperCase());
    const letters = match?.[1];
    const digits = match?.[2];
    if (letters === undefined || digits === undefined) return null;
    const column = letters.length === 1
        ? letters.charCodeAt(0) - 65
        : (letters.charCodeAt(0) - 64) * 26 + letters.charCodeAt(1) - 65;
    return { column, row: Number(digits) - 1 };
};

const areaBetween = (a: CellAddress, b: CellAddress): CellArea => ({
    column: Math.min(a.column, b.column),
    row: Math.min(a.row, b.row),
    columns: Math.abs(a.column - b.column) + 1,
    rows: Math.abs(a.row - b.row) + 1
});

const areaContains = (area: CellArea, { column, row }: CellAddress): boolean =>
    column >= area.column && column < area.column + area.columns
    && row >= area.row && row < area.row + area.rows;

const areasMeet = (a: CellArea, b: CellArea): boolean =>
    a.column < b.column + b.columns && b.column < a.column + a.columns
    && a.row < b.row + b.rows && b.row < a.row + a.rows;

// ── The cell ────────────────────────────────────────────────────────────────

export const setCardText = (card: Card, text: string): void => {
    card.cell = text.trim() === '' ? null : { kind: 'entry', text };
};

/** A card's new shape, in squares: at least one, at most the grid's bounds. */
export const resizeCard = (card: Card, rows: number, columns: number): void => {
    card.rows = Math.min(Math.max(1, Math.floor(rows)), MAX_ROWS);
    card.columns = Math.min(Math.max(1, Math.floor(columns)), MAX_COLUMNS);
};

// ── Names ───────────────────────────────────────────────────────────────────

/**
 * Whether `name` can name a card: one word, with no `.` or `:`, no quote,
 * bracket or `#`, not starting with a digit, and not shaped like an address,
 * which the interpreter would read as one.
 */
export const isCardName = (name: string): boolean =>
    /^[^\s.:'[\]#]+$/u.test(name) && parseAddress(name) === null && !/^[0-9]/.test(name);

/** The first `shape1`, `shape2`, ... that no card, nor any of `reserved` (the sheets' names), is named (names ignore case). */
export const freshCardName = (cards: readonly Card[], stem = 'shape', reserved: readonly string[] = []): string => {
    const taken = new Set([...cards.map((card) => card.name), ...reserved].map((name) => name.toUpperCase()));
    for (let n = 1; ; n += 1) {
        const name = `${stem}${n}`;
        if (!taken.has(name.toUpperCase())) return name;
    }
};

/**
 * `text` with each word outside quotes passed through `map` (which answers
 * the word unchanged to keep it).
 */
const mapWords = (text: string, map: (word: string) => string): string => {
    let out = '';
    let i = 0;
    while (i < text.length) {
        const ch = text[i]!;
        if (ch === "'") {
            const close = text.indexOf("'", i + 1);
            const end = close === -1 ? text.length : close + 1;
            out += text.slice(i, end);
            i = end;
            continue;
        }
        if (/\s/.test(ch)) {
            out += ch;
            i += 1;
            continue;
        }
        let end = i;
        while (end < text.length && !/\s/.test(text[end]!) && text[end] !== "'") end += 1;
        out += map(text.slice(i, end));
        i = end;
    }
    return out;
};

/**
 * `text` with each reference to the card `from` (`from`, or `from.A1` as
 * the interpreter also reads it) written as one to `to`; quoted text is
 * left alone.
 */
export const renameReferences = (text: string, from: string, to: string): string => {
    const upper = from.toUpperCase();
    return mapWords(text, (word) => {
        const head = word.toUpperCase();
        if (head === upper) return to;
        return head.startsWith(`${upper}.`) ? `${to}.${word.slice(upper.length + 1)}` : word;
    });
};

/**
 * Renames `card` among `cards` (every card of the workbook), refusing a
 * name another card or a sheet (`sheetNames`) has, and rewrites each
 * reference to it: `name`, `name.A1`, and `Sheet.name` for a sheet's name.
 */
export const renameCard = (cards: Card[], card: Card, name: string, sheetNames: readonly string[] = []): boolean => {
    if (!isCardName(name)) return false;
    if (cards.some((other) => other !== card && other.name.toUpperCase() === name.toUpperCase())) return false;
    if (sheetNames.some((sheet) => sheet.toUpperCase() === name.toUpperCase())) return false;
    const from = card.name;
    card.name = name;
    const sheetsUpper = new Set(sheetNames.map((sheet) => sheet.toUpperCase()));
    const fromUpper = from.toUpperCase();
    for (const each of cards) {
        if (!each.cell) continue;
        let text = renameReferences(each.cell.text, from, name);
        text = mapWords(text, (word) => {
            const dot = word.indexOf('.');
            if (dot <= 0) return word;
            const head = word.slice(0, dot);
            return sheetsUpper.has(head.toUpperCase()) && word.slice(dot + 1).toUpperCase() === fromUpper ? `${head}.${name}` : word;
        });
        if (text !== each.cell.text) each.cell = { ...each.cell, text };
    }
    return true;
};

// ── Placement on the canvas ─────────────────────────────────────────────────

export interface Rect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export const cardRect = (card: Card): Rect => ({
    x: card.x,
    y: card.y,
    width: card.columns * SQUARE,
    height: card.rows * SQUARE
});

/** Whether two rectangles share any area; rectangles that only touch do not. */
export const rectsOverlap = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether any two of `cards` lie over one another. */
export const cardsOverlap = (cards: readonly Card[]): boolean =>
    cards.some((card, index) => cards.slice(index + 1).some((other) => rectsOverlap(cardRect(card), cardRect(other))));

/** Whether `card` at `rows` × `columns` would lie over another of `cards`. */
export const sizeOverlaps = (cards: readonly Card[], card: Card, rows: number, columns: number): boolean => {
    const grown: Rect = {
        x: card.x,
        y: card.y,
        width: Math.min(Math.max(1, Math.floor(columns)), MAX_COLUMNS) * SQUARE,
        height: Math.min(Math.max(1, Math.floor(rows)), MAX_ROWS) * SQUARE
    };
    return cards.some((other) => other !== card && rectsOverlap(grown, cardRect(other)));
};

/** Whether `outer` holds all of `inner`, edges included. */
export const rectHolds = (outer: Rect, inner: Rect): boolean =>
    inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** The nearest point of the canvas grid, whose squares are a card's squares. */
export const snapToGrid = (at: number): number => Math.max(0, Math.round(at / SQUARE) * SQUARE);

/**
 * Where a card dragged to `moving` comes to rest: on the nearest point of the
 * grid, so its squares line up with every other card's and cards brought
 * side by side join edge to edge. Cards never lie over one another: the
 * canvas refuses a place where one would (see `cardsOverlap`).
 */
export const snapRect = (moving: Rect): { x: number; y: number } => ({ x: snapToGrid(moving.x), y: snapToGrid(moving.y) });

// ── Arranging cards, as a drawing program arranges shapes ──────────────────

/** An alignment: left, centre or right edges in a column; top, middle or bottom edges in a row. */
export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/**
 * Lines `cards` up by the edge or the centre `how` names, against the box
 * that holds them all, each coming to rest on the grid. Answers whether any
 * card moved.
 */
export const alignCards = (cards: readonly Card[], how: Alignment): boolean => {
    if (cards.length < 2) return false;
    const rects = cards.map(cardRect);
    const left = Math.min(...rects.map((r) => r.x));
    const top = Math.min(...rects.map((r) => r.y));
    const right = Math.max(...rects.map((r) => r.x + r.width));
    const bottom = Math.max(...rects.map((r) => r.y + r.height));
    let moved = false;
    cards.forEach((card, index) => {
        const r = rects[index]!;
        const x = how === 'left' ? left : how === 'right' ? right - r.width
            : how === 'center' ? snapToGrid((left + right - r.width) / 2) : card.x;
        const y = how === 'top' ? top : how === 'bottom' ? bottom - r.height
            : how === 'middle' ? snapToGrid((top + bottom - r.height) / 2) : card.y;
        if (x !== card.x || y !== card.y) moved = true;
        card.x = x;
        card.y = y;
    });
    return moved;
};

/**
 * Spaces `cards` evenly along `axis`: the first and the last, by their place
 * on that axis, stay put, and the ones between are set so the gaps between
 * neighbours are equal, as near as the grid allows. Answers whether any card
 * moved.
 */
export const distributeCards = (cards: readonly Card[], axis: 'horizontal' | 'vertical'): boolean => {
    if (cards.length < 3) return false;
    const key = axis === 'horizontal' ? 'x' : 'y';
    const size = (card: Card): number => (axis === 'horizontal' ? card.columns : card.rows) * SQUARE;
    const order = [...cards].sort((a, b) => a[key] - b[key]);
    const first = order[0]!;
    const last = order[order.length - 1]!;
    const span = last[key] + size(last) - first[key];
    const filled = order.reduce((sum, card) => sum + size(card), 0);
    const gap = (span - filled) / (order.length - 1);
    let moved = false;
    let at = first[key] + size(first) + gap;
    for (const card of order.slice(1, -1)) {
        const place = snapToGrid(at);
        if (place !== card[key]) moved = true;
        card[key] = place;
        at += size(card) + gap;
    }
    return moved;
};

/**
 * Runs `arrange` (an alignment or a spacing of some of `cards`, the cards of
 * one sheet) and keeps what it did only if no two cards then lie over one
 * another; otherwise every card goes back where it was. Answers whether
 * cards moved, stayed, or could not move without overlapping.
 */
export const arrangeApart = (
    cards: readonly Card[],
    arrange: () => boolean,
    page?: Rect
): 'moved' | 'unchanged' | 'overlap' | 'outside' => {
    const before = cards.map((card) => ({ x: card.x, y: card.y }));
    if (!arrange()) return 'unchanged';
    const outcome = cardsOverlap(cards) ? 'overlap'
        : page && !cards.every((card) => rectHolds(page, cardRect(card))) ? 'outside'
            : 'moved';
    if (outcome !== 'moved') cards.forEach((card, index) => Object.assign(card, before[index]));
    return outcome;
};

/** The room a new card is given from the page's corner and from its neighbour: 32 pixels. */
export const CARD_MARGIN = 4 * SQUARE;

/** Where a new card goes: right of every card, level with the highest. */
export const freshCardPlace = (cards: readonly Card[]): { x: number; y: number } => {
    if (cards.length === 0) return { x: CARD_MARGIN, y: CARD_MARGIN };
    const right = Math.max(...cards.map((card) => card.x + card.columns * SQUARE));
    const top = Math.min(...cards.map((card) => card.y));
    return { x: right + CARD_MARGIN, y: top };
};

/**
 * A new card, placed among `cards` (the cards of its sheet) and named apart
 * from `named` (every card of the workbook, which `cards` are by default).
 */
export const newCard = (cards: readonly Card[], id: string, named: readonly Card[] = cards, reserved: readonly string[] = []): Card => ({
    id,
    name: freshCardName(named, 'shape', reserved),
    ...freshCardPlace(cards),
    ...DEFAULT_CARD,
    align: DEFAULT_ALIGN,
    style: DEFAULT_STYLE,
    cell: null
});

/**
 * A new shape of `corners` corners made where the author asked for it, its
 * top-left on the grid point nearest `at` (a point on the canvas): a
 * rectangle 32 pixels high and 96 wide, as a spreadsheet's cell is, and any
 * other outline 96 pixels each way, so a circle is round. It
 * is named apart from `named`, and none is made where it would lie over one
 * of `cards`.
 */
export const newCardAt = (
    cards: readonly Card[],
    id: string,
    at: { readonly x: number; readonly y: number },
    corners: number,
    named: readonly Card[] = cards,
    reserved: readonly string[] = []
): Card | null => {
    if (!isCorners(corners)) return null;
    const rows = corners === 4 ? DEFAULT_CARD.rows : DEFAULT_CARD.columns;
    const card: Card = {
        id,
        name: freshCardName(named, 'shape', reserved),
        x: snapToGrid(at.x),
        y: snapToGrid(at.y),
        rows,
        columns: DEFAULT_CARD.columns,
        corners,
        align: DEFAULT_ALIGN,
        style: DEFAULT_STYLE,
        cell: null
    };
    return cards.some((other) => rectsOverlap(cardRect(card), cardRect(other))) ? null : card;
};

/** The outlines a new shape is offered in, by name, as a drawing program's tools offer them. */
export const OUTLINE_NAMES: readonly (readonly [number, string])[] = [
    [4, 'Rectangle'], [0, 'Ellipse'], [3, 'Triangle'], [5, 'Pentagon'], [6, 'Hexagon'], [8, 'Octagon']
];

/** An outline's name: a rectangle, an ellipse, a hexagon, or so many corners. */
export const outlineName = (corners: number): string =>
    OUTLINE_NAMES.find(([count]) => count === corners)?.[1] ?? `${corners} corners`;

/** Gives `card` the outline of `corners` corners (0, an ellipse); answers whether it changed. */
export const setCorners = (card: Card, corners: number): boolean => {
    if (!isCorners(corners) || corners === card.corners) return false;
    card.corners = corners;
    return true;
};

// ── Saving and working out ──────────────────────────────────────────────────

/** A card as the session saves it. */
export interface SavedCard {
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly rows: number;
    readonly columns: number;
    readonly corners: number;
    readonly align: CardAlign;
    readonly style: CardStyle;
    readonly cell: CardCell | null;
}

export const saveCards = (cards: readonly Card[]): SavedCard[] =>
    cards.map((card) => ({
        name: card.name,
        x: card.x,
        y: card.y,
        rows: card.rows,
        columns: card.columns,
        corners: card.corners,
        align: card.align,
        style: card.style,
        cell: card.cell
    }));

const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const textOf = (cell: unknown): string | undefined => {
    const text = cell !== null && typeof cell === 'object' ? (cell as Record<string, unknown>).text : undefined;
    return typeof text === 'string' ? text : undefined;
};

/**
 * The cells of a card saved before cards were cells: a sheet of squares
 * merged into cells. Answers each filled cell's area and text in reading
 * order, its own references to `B3` written as `name.B3`.
 */
const legacyCells = (saved: Record<string, unknown>, name: string, rows: number, columns: number): { area: CellArea; text: string }[] => {
    const merges: CellArea[] = [];
    for (const text of Array.isArray(saved.merges) ? saved.merges as unknown[] : []) {
        if (typeof text !== 'string') continue;
        const [a, b] = text.split(':').map(parseAddress);
        if (!a || !b) continue;
        const area = areaBetween(a, b);
        const fits = area.column + area.columns <= columns && area.row + area.rows <= rows;
        if (fits && !merges.some((merge) => areasMeet(merge, area))) merges.push(area);
    }
    const cells = saved.cells !== null && typeof saved.cells === 'object' ? saved.cells as Record<string, unknown> : {};
    const found: { area: CellArea; text: string }[] = [];
    for (const [address, cell] of Object.entries(cells)) {
        const at = parseAddress(address);
        const text = textOf(cell);
        if (!at || at.column >= columns || at.row >= rows || text === undefined || text.trim() === '') continue;
        const area = merges.find((merge) => areaContains(merge, at)) ?? { ...at, columns: 1, rows: 1 };
        if (area.column !== at.column || area.row !== at.row) continue;
        const own = mapWords(text, (word) => (parseAddress(word) ? `${name}.${word.toUpperCase()}` : word));
        found.push({ area, text: own });
    }
    return found.sort((a, b) => a.area.row - b.area.row || a.area.column - b.area.column);
};

/**
 * Saved cards read back as untrusted: a card keeps what is well formed (a
 * name no other card has, here or among `taken`, a shape, its cell, a place
 * on the grid over no other card) and anything else is dropped or, for a
 * place, put right. A card saved before cards were cells becomes one card
 * for each cell it filled, where that cell was, the first keeping its name;
 * `moved` collects each old `name.B3` and the card it became, so references
 * to it can be rewritten once every sheet is read.
 */
export const readSavedCards = (
    value: unknown,
    makeId: () => string,
    taken: readonly Card[] = [],
    moved: Map<string, string> = new Map(),
    pitch: number = SQUARE
): Card[] => {
    if (!Array.isArray(value)) return [];
    const cards: Card[] = [];
    const nameFree = (name: string): boolean =>
        ![...cards, ...taken].some((card) => card.name.toUpperCase() === name.toUpperCase());
    const place = (card: Card): void => {
        regrid(card, pitch);
        // A card saved over another goes where a new card would.
        if (cards.some((other) => rectsOverlap(cardRect(card), cardRect(other)))) Object.assign(card, freshCardPlace(cards));
        cards.push(card);
    };
    for (const item of value as unknown[]) {
        if (item === null || typeof item !== 'object') continue;
        const saved = item as Record<string, unknown>;
        const name = typeof saved.name === 'string' ? saved.name : '';
        if (!isCardName(name) || !nameFree(name)) continue;
        const x = pitch === SQUARE ? snapToGrid(finite(saved.x, 0)) : Math.max(0, finite(saved.x, 0));
        const y = pitch === SQUARE ? snapToGrid(finite(saved.y, 0)) : Math.max(0, finite(saved.y, 0));
        const corners = isCorners(saved.corners) ? saved.corners : DEFAULT_CARD.corners;
        const align = isAlign(saved.align) ? { across: saved.align.across, down: saved.align.down } : DEFAULT_ALIGN;
        const style = readStyle(saved.style);
        const shape: Card = { id: '', name, x, y, rows: DEFAULT_CARD.rows, columns: DEFAULT_CARD.columns, corners, align, style, cell: null };
        resizeCard(shape, finite(saved.rows, DEFAULT_CARD.rows), finite(saved.columns, DEFAULT_CARD.columns));
        if (!('cells' in saved) && !('merges' in saved)) {
            const text = textOf(saved.cell);
            place({ ...shape, id: makeId(), cell: text !== undefined && text.trim() !== '' ? { kind: 'entry', text } : null });
            continue;
        }
        const filled = legacyCells(saved, name, shape.rows, shape.columns);
        if (filled.length === 0) {
            place({ ...shape, id: makeId() });
            continue;
        }
        filled.forEach(({ area, text }, index) => {
            const own = index === 0 ? name : freshCardName([...cards, ...taken], `${name}_`);
            moved.set(`${name}.${formatAddress(area)}`.toUpperCase(), own);
            place({
                id: makeId(),
                name: own,
                x: x + area.column * pitch,
                y: y + area.row * pitch,
                rows: area.rows,
                columns: area.columns,
                corners: DEFAULT_CARD.corners,
                align: DEFAULT_ALIGN,
                style: DEFAULT_STYLE,
                cell: { kind: 'entry', text }
            });
        });
    }
    return cards;
};

/**
 * Puts a card read with its size counted in squares of `pitch` pixels on
 * today's grid: each edge to the nearest grid line, so cards that joined
 * still join and none comes to lie over another, and at least one square
 * each way.
 */
const regrid = (card: Card, pitch: number): void => {
    if (pitch === SQUARE) return;
    const left = snapToGrid(card.x);
    const top = snapToGrid(card.y);
    const right = snapToGrid(card.x + card.columns * pitch);
    const bottom = snapToGrid(card.y + card.rows * pitch);
    card.x = left;
    card.y = top;
    resizeCard(card, Math.max(1, (bottom - top) / SQUARE), Math.max(1, (right - left) / SQUARE));
};

/** `cards`' formulas with each old `name.B3` in `moved` written as the card it became. */
const rewriteMoved = (cards: readonly Card[], moved: ReadonlyMap<string, string>): void => {
    if (moved.size === 0) return;
    for (const card of cards) {
        if (!card.cell) continue;
        const text = mapWords(card.cell.text, (word) => moved.get(word.toUpperCase()) ?? word);
        if (text !== card.cell.text) card.cell = { ...card.cell, text };
    }
};

// ── Sheets ──────────────────────────────────────────────────────────────────

/**
 * A sheet of the workbook: a canvas of its own, shown on its tab. Card names
 * are unique across the workbook, so a reference names a card the same way
 * from any sheet.
 */
export interface Sheet {
    readonly id: string;
    name: string;
    /** Which way its page stands: wider than high, or higher than wide. */
    orientation: Orientation;
    cards: Card[];
}

// ── The page ────────────────────────────────────────────────────────────────

/**
 * A sheet's Canvas is a page in the silver ratio, 1 : √2, the ratio of every
 * A and B paper size, so it prints whole on any of them: 140 squares by 99
 * (140/99 is √2 to within 0.004%), standing wide or high.
 */
export type Orientation = 'landscape' | 'portrait';
export const PAGE_LONG = 140;
export const PAGE_SHORT = 99;

/** A sheet's page, in pixels, its top-left at the canvas's. */
export const pageRect = (orientation: Orientation): Rect => {
    const [across, down] = orientation === 'landscape' ? [PAGE_LONG, PAGE_SHORT] : [PAGE_SHORT, PAGE_LONG];
    return { x: 0, y: 0, width: across * SQUARE, height: down * SQUARE };
};

/** Whether every one of `cards` lies within a page standing as `orientation`. */
export const cardsFitPage = (cards: readonly Card[], orientation: Orientation): boolean =>
    cards.every((card) => rectHolds(pageRect(orientation), cardRect(card)));

export const isOrientation = (value: unknown): value is Orientation => value === 'landscape' || value === 'portrait';

export const MAX_SHEET_NAME = 40;

/**
 * Whether `name` can name a sheet: a sheet's name is read in a formula as a
 * shape's is (`Sheet1.price`), so it is shaped as a shape's name is (one
 * word, no dot or colon, not shaped like an address), at most 40 characters.
 */
export const isSheetName = (name: string): boolean => name.length <= MAX_SHEET_NAME && isCardName(name);

/**
 * Whether `sheet` (or a new sheet, for `null`) may take `name`: no other
 * sheet, and no shape anywhere in the workbook, has it, ignoring case.
 */
export const sheetNameFree = (sheets: readonly Sheet[], sheet: Sheet | null, name: string): boolean => {
    const upper = name.toUpperCase();
    return !sheets.some((other) => other !== sheet && other.name.toUpperCase() === upper)
        && !sheets.some((each) => each.cards.some((card) => card.name.toUpperCase() === upper));
};

/** The sheets' names, which no shape may take. */
export const sheetNames = (sheets: readonly Sheet[]): string[] => sheets.map((sheet) => sheet.name);

/**
 * Renames `sheet` to `name` if it can take it, rewriting each reference
 * through it (`Old.price` becomes `New.price`) in every shape's formula.
 */
export const renameSheet = (sheets: readonly Sheet[], sheet: Sheet, name: string): boolean => {
    if (!isSheetName(name) || !sheetNameFree(sheets, sheet, name)) return false;
    const from = sheet.name;
    sheet.name = name;
    for (const card of bookCards(sheets)) {
        if (!card.cell) continue;
        const text = renameReferences(card.cell.text, from, name);
        if (text !== card.cell.text) card.cell = { ...card.cell, text };
    }
    return true;
};

/** The first `Sheet1`, `Sheet2`, ... that no sheet or shape is named. */
export const freshSheetName = (sheets: readonly Sheet[]): string => {
    for (let n = 1; ; n += 1) {
        const name = `Sheet${n}`;
        if (sheetNameFree(sheets, null, name)) return name;
    }
};

/** Every card of the workbook, sheet by sheet. */
export const bookCards = (sheets: readonly Sheet[]): Card[] => sheets.flatMap((sheet) => sheet.cards);

/** A new sheet, holding one new card named apart from every card of the workbook. */
export const newSheet = (sheets: readonly Sheet[], makeId: () => string): Sheet => ({
    id: makeId(),
    name: freshSheetName(sheets),
    orientation: 'landscape',
    cards: [newCard([], makeId(), bookCards(sheets), [...sheetNames(sheets), freshSheetName(sheets)])]
});

/** The workbook as the session saves it: its sheets in tab order, and the one shown. */
export interface SavedBook {
    /** The grid's pitch the cards' sizes are counted in, in pixels. */
    readonly grid: number;
    readonly sheets: readonly { readonly name: string; readonly orientation: Orientation; readonly cards: readonly SavedCard[] }[];
    readonly active: number;
}

export const saveBook = (sheets: readonly Sheet[], active: number): SavedBook => ({
    grid: SQUARE,
    sheets: sheets.map((sheet) => ({ name: sheet.name, orientation: sheet.orientation, cards: saveCards(sheet.cards) })),
    active
});

/**
 * A saved workbook read back as untrusted: a sheet keeps a well-formed name
 * no other sheet has, and its cards as `readSavedCards` keeps them, named
 * apart from every card before them. A bare list of cards, as sessions saved
 * before there were sheets, is one sheet. A sheet saved before pages had
 * a way to stand stands wide, or high where only that holds all its cards.
 * A workbook saved before the grid was 8 pixels (with no `grid`) has its
 * cards put on today's grid, each edge to the nearest line.
 * A workbook with no sheet left starts with one, holding one blank card.
 */
/** A saved sheet's way to stand, or, saved without one, the one that holds its cards (wide if both or neither do). */
const standing = (saved: unknown, cards: readonly Card[]): Orientation => {
    if (isOrientation(saved)) return saved;
    return !cardsFitPage(cards, 'landscape') && cardsFitPage(cards, 'portrait') ? 'portrait' : 'landscape';
};

/** A sheet name made from `name`: spaces and characters a name cannot hold become `_`. */
const sheetNameFrom = (name: string): string =>
    name.trim().replace(/[\s.:'[\]#]+/gu, '_').slice(0, MAX_SHEET_NAME);

/**
 * Gives every sheet a name it can keep: one shaped as a shape's name, that
 * no sheet before it nor any shape has; otherwise the first free `SheetN`.
 */
const mendSheetNames = (sheets: Sheet[]): void => {
    sheets.forEach((sheet, index) => {
        // The sheets after this one are not yet named; their shapes are.
        const pool = [...sheets.slice(0, index + 1), ...sheets.slice(index + 1).map((each) => ({ ...each, name: '' }))];
        const name = sheetNameFrom(sheet.name);
        sheet.name = isSheetName(name) && sheetNameFree(pool, sheet, name) ? name : freshSheetName(pool);
    });
};

export const readSavedBook = (value: unknown, makeId: () => string): { sheets: Sheet[]; active: number } => {
    const sheets: Sheet[] = [];
    const moved = new Map<string, string>();
    let active = 0;
    if (Array.isArray(value)) {
        const cards = readSavedCards(value, makeId, [], moved, OLD_SQUARE);
        sheets.push({ id: makeId(), name: 'Sheet1', orientation: standing(undefined, cards), cards });
        mendSheetNames(sheets);
    } else if (value !== null && typeof value === 'object') {
        const saved = value as Record<string, unknown>;
        const pitch = saved.grid === SQUARE ? SQUARE : OLD_SQUARE;
        for (const item of Array.isArray(saved.sheets) ? saved.sheets as unknown[] : []) {
            if (item === null || typeof item !== 'object') continue;
            const saved = (item as Record<string, unknown>).name;
            if (typeof saved !== 'string') continue;
            const cards = readSavedCards((item as Record<string, unknown>).cards, makeId, bookCards(sheets), moved, pitch);
            // A name saved before sheet names were shaped as shapes' are
            // keeps what it can (`My data` becomes `My_data`).
            sheets.push({ id: makeId(), name: saved, orientation: standing((item as Record<string, unknown>).orientation, cards), cards });
        }
        mendSheetNames(sheets);
        if (typeof saved.active === 'number' && Number.isInteger(saved.active)) active = saved.active;
    }
    rewriteMoved(bookCards(sheets), moved);
    if (sheets.length === 0) sheets.push(newSheet([], makeId));
    return { sheets, active: Math.min(Math.max(0, active), sheets.length - 1) };
};

/**
 * The cards as `evaluate_book` reads them: each card one cell at `A1`, a
 * word that names a card written as that card's `A1`, as the interpreter
 * reads a reference.
 */
export const toBook = (cards: readonly Card[], sheets: readonly Sheet[] = []): string => {
    const names = new Set(cards.map((card) => card.name.toUpperCase()));
    // `Sheet.shape`: a shape named through the sheet it stands on.
    const through = new Map<string, string>();
    for (const sheet of sheets) {
        for (const card of sheet.cards) through.set(`${sheet.name}.${card.name}`.toUpperCase(), card.name);
    }
    const reference = (word: string): string => {
        if (names.has(word.toUpperCase())) return `${word}.A1`;
        const named = through.get(word.toUpperCase());
        return named === undefined ? word : `${named}.A1`;
    };
    return JSON.stringify(cards.map((card) => ({
        name: card.name,
        rows: card.rows,
        columns: card.columns,
        cells: card.cell
            ? [{ address: 'A1', text: mapWords(card.cell.text, reference) }]
            : []
    })));
};
