// Where the Sheet puts each User Word on its grid paper (spec/gui-semantics.md,
// Sheet). The grid is small squares, and each Word stands on a rectangle of
// them merged into one: a Word is read by its name, never by an address, so a
// merged rectangle costs nothing a formula could miss. Where a Word stands is
// the only thing the sheet holds of its own, and it is a view: the Words are
// the dictionary's, and a layout that names a Word the dictionary no longer
// holds simply forgets it.

/** A square's address as a spreadsheet writes it: a column of letters, a row from 1. */
export interface CellAddress {
    readonly column: number;
    readonly row: number;
}

/** A rectangle of squares: its top-left square and how many it spans. */
export interface CellArea extends CellAddress {
    readonly columns: number;
    readonly rows: number;
}

/** How many squares a Word would like, when nothing fixed its size. */
export interface AreaSize {
    readonly columns: number;
    readonly rows: number;
}

/**
 * Each placed Word's place, by name, as the session saves it: `B2` is a
 * top-left square and a size that follows the value, `B2:G3` a rectangle the
 * size was fixed to.
 */
export type SheetLayout = Readonly<Record<string, string>>;

const MAX_COLUMN = 26 * 27 - 1; // ZZ
const MAX_ROW = 9999;

/** The size a Word takes before its value says how much it needs. */
export const DEFAULT_SIZE: AreaSize = { columns: 4, rows: 2 };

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
    const row = Number(digits) - 1;
    return column <= MAX_COLUMN && row < MAX_ROW ? { column, row } : null;
};

/** `B2:G3`, top-left first, or a single square when the area is one. */
export const formatArea = (area: CellArea): string => {
    const start = formatAddress(area);
    return area.columns === 1 && area.rows === 1
        ? `${start}:${start}`
        : `${start}:${formatAddress({ column: area.column + area.columns - 1, row: area.row + area.rows - 1 })}`;
};

/**
 * A saved place read back: `B2` is a top-left with no size (`size` null),
 * `B2:G3` or `G3:B2` the rectangle between the two squares; anything else
 * answers null.
 */
export const parsePlace = (text: string): { readonly at: CellAddress; readonly size: AreaSize | null } | null => {
    const [first, second, ...rest] = text.split(':');
    if (first === undefined || rest.length > 0) return null;
    const a = parseAddress(first);
    if (!a) return null;
    if (second === undefined) return { at: a, size: null };
    const b = parseAddress(second);
    if (!b) return null;
    return {
        at: { column: Math.min(a.column, b.column), row: Math.min(a.row, b.row) },
        size: { columns: Math.abs(a.column - b.column) + 1, rows: Math.abs(a.row - b.row) + 1 }
    };
};

/** Whether a square lies in an area. */
export const areaContains = (area: CellArea, { column, row }: CellAddress): boolean =>
    column >= area.column && column < area.column + area.columns
    && row >= area.row && row < area.row + area.rows;

const overlaps = (a: CellArea, b: CellArea): boolean =>
    a.column < b.column + b.columns && b.column < a.column + a.columns
    && a.row < b.row + b.rows && b.row < a.row + a.rows;

/** Whether `area` fits the grid and meets none of `others`. */
export const areaIsFree = (area: CellArea, others: Iterable<CellArea>): boolean => {
    if (area.column < 0 || area.row < 0 || area.columns < 1 || area.rows < 1) return false;
    if (area.column + area.columns - 1 > MAX_COLUMN || area.row + area.rows - 1 >= MAX_ROW) return false;
    for (const other of others) if (overlaps(area, other)) return false;
    return true;
};

export interface Placement {
    /** The layout to keep: the saved place of each Word that still stands where it was put. */
    readonly layout: Record<string, string>;
    /** Where each Word stands now, its rectangle worked out. */
    readonly areas: Record<string, CellArea>;
}

/**
 * Every Word given a rectangle, no two meeting. A Word whose size was fixed
 * keeps its rectangle; a Word with only a top-left takes the size `sizeOf`
 * gives it there, shrunk as far as it must be to clear its neighbours; a
 * Word named like an address (`B3`) stands there; any other Word takes the
 * first rows of column A it fits in, in the order given. A Word that finds no
 * room where it was put is placed as if it had never been, so nothing ever
 * lies under another.
 */
export const placeWords = (
    names: readonly string[],
    saved: SheetLayout,
    sizeOf: (name: string) => AreaSize = () => DEFAULT_SIZE
): Placement => {
    const layout: Record<string, string> = {};
    const areas: Record<string, CellArea> = {};
    const taken: CellArea[] = [];
    // A Word stacked or standing at its own address is not written down: it
    // was never put anywhere, and moves when the Words before it change.
    const claim = (name: string, area: CellArea, place: string | null): boolean => {
        if (!areaIsFree(area, taken)) return false;
        taken.push(area);
        areas[name] = area;
        if (place !== null) layout[name] = place;
        return true;
    };
    // At a top-left, the wanted size or the largest smaller one that is free,
    // narrower before shorter.
    const claimShrinking = (name: string, at: CellAddress, place: string | null): boolean => {
        const want = sizeOf(name);
        for (let rows = want.rows; rows >= 1; rows -= 1) {
            for (let columns = want.columns; columns >= 1; columns -= 1) {
                if (claim(name, { ...at, columns, rows }, place)) return true;
            }
        }
        return false;
    };
    const places = new Map(names.flatMap((name) => {
        const text = saved[name];
        const place = text === undefined ? null : parsePlace(text);
        return place ? [[name, { text: text!.toUpperCase(), place }] as const] : [];
    }));
    // Fixed rectangles first: they were drawn by hand.
    const fixedLeft = names.filter((name) => {
        const entry = places.get(name);
        if (!entry?.place.size) return true;
        return !claim(name, { ...entry.place.at, ...entry.place.size }, entry.text);
    });
    const placedLeft = fixedLeft.filter((name) => {
        const entry = places.get(name);
        if (!entry || entry.place.size) return true;
        return !claimShrinking(name, entry.place.at, entry.text);
    });
    const rest = placedLeft.filter((name) => {
        const at = parseAddress(name);
        return !(at && claimShrinking(name, at, null));
    });
    let row = 0;
    for (const name of rest) {
        const size = sizeOf(name);
        while (!areaIsFree({ column: 0, row, ...size }, taken)) row += 1;
        claim(name, { column: 0, row, ...size }, null);
    }
    return { layout, areas };
};

/** The grid's size: what is placed, a margin to grow into, and a floor. */
export const gridExtent = (areas: Iterable<CellArea>): { columns: number; rows: number } => {
    let columns = 0;
    let rows = 0;
    for (const area of areas) {
        columns = Math.max(columns, area.column + area.columns);
        rows = Math.max(rows, area.row + area.rows);
    }
    return {
        columns: Math.min(Math.max(24, columns + 6), MAX_COLUMN + 1),
        rows: Math.min(Math.max(30, rows + 8), MAX_ROW)
    };
};

/** A saved layout read back as untrusted: only name-to-place strings survive. */
export const readSavedLayout = (value: unknown): Record<string, string> => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
    const layout: Record<string, string> = {};
    for (const [name, place] of Object.entries(value as Record<string, unknown>)) {
        if (typeof place === 'string' && parsePlace(place)) layout[name] = place.toUpperCase();
    }
    return layout;
};

/** Saved table column orders read back as untrusted: only names in lists of names survive. */
export const readSavedTableColumns = (value: unknown): Record<string, string[]> => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
    const order: Record<string, string[]> = {};
    for (const [table, columns] of Object.entries(value as Record<string, unknown>)) {
        if (Array.isArray(columns)) order[table] = columns.filter((name): name is string => typeof name === 'string');
    }
    return order;
};

// ── How many squares a value asks for ───────────────────────────────────────

/** Characters a square holds at the sheet's type size, with the cell's padding. */
const CHARACTERS_PER_SQUARE = 3;
const PADDING_CHARACTERS = 2;
const MIN_COLUMNS = 2;
const MAX_COLUMNS = 16;
const MAX_COLUMN_SQUARES = 8;
const MAX_TABLE_COLUMNS = 24;
const MAX_TABLE_ROWS = 15;

const squaresFor = (text: string): number =>
    Math.ceil(([...text].length + PADDING_CHARACTERS) / CHARACTERS_PER_SQUARE);

/** The squares a table column needs: its head or its widest cell. */
export const columnSquares = (head: string, cells: readonly string[]): number =>
    Math.min(Math.max(squaresFor(head), ...cells.map(squaresFor), MIN_COLUMNS), MAX_COLUMN_SQUARES);

/** The rectangle a Word's text needs: its name over its value, two rows. */
export const fitText = (name: string, text: string): AreaSize => ({
    columns: Math.min(Math.max(squaresFor(name), squaresFor(text), MIN_COLUMNS), MAX_COLUMNS),
    rows: 2
});

/**
 * The rectangle a table needs: its name, its heads and one row of squares
 * per row shown, each column as wide as `columnSquares` makes it.
 */
export const fitTable = (
    name: string,
    table: { readonly columns: readonly string[]; readonly cells: readonly (readonly string[])[]; readonly rows: number }
): AreaSize => {
    const widths = table.columns.map((head, index) => columnSquares(head, table.cells.map((row) => row[index] ?? '')));
    const columns = widths.reduce((sum, width) => sum + width, 0);
    const shown = Math.min(table.cells.length, MAX_TABLE_ROWS);
    const more = table.cells.length < table.rows ? 1 : 0;
    return {
        columns: Math.min(Math.max(columns, squaresFor(name), MIN_COLUMNS), MAX_TABLE_COLUMNS),
        rows: 2 + shown + more
    };
};
