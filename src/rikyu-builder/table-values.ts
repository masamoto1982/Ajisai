// A table (Rikyu Builder specification, Sheet): a shape whose squares are
// typed in, the first row naming the columns. Its value is a Record of its
// columns, each a List, so a column is one value a formula works on whole
// (Ajisai's vector arithmetic, a drawing's Lists). Each square is read as
// a shape reads what is typed into it, in no language: an exact number, a
// date or a time, TRUE or FALSE, else the String typed; an empty square is
// NIL. Text copied from a spreadsheet (tab-separated) or a CSV file fills
// it, and any value of a table's shape (a Record of Lists, a List of
// Records, a List of Lists) is shown as a table.

import type { GuestValue } from './guest-language';
import { timeLiteral } from './time-values';

/** A table's squares as typed, row by row, the first row the columns' names. */
export type TableGrid = readonly (readonly string[])[];

const NIL: GuestValue = { t: 'nil' };
const str = (v: string): GuestValue => ({ t: 'str', v });

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));

/** A decimal written as numbers are typed (`-1,234.50`, `1e3`), as the exact number it spells; null for anything else. */
export const typedNumber = (text: string): GuestValue | null => {
    const trimmed = text.trim();
    const match = /^([+-]?)((?:\d{1,3}(?:,\d{3})+)|\d+)?(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/u.exec(trimmed);
    if (!match || (match[2] === undefined && match[3] === undefined)) return null;
    const whole = (match[2] ?? '0').replace(/,/gu, '');
    const part = match[3] ?? '';
    const exponent = Number(match[4] ?? '0') - part.length;
    if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 4096) return null;
    let top = BigInt(whole + part) * (match[1] === '-' ? -1n : 1n);
    let bottom = 1n;
    if (exponent >= 0) top *= 10n ** BigInt(exponent);
    else bottom = 10n ** BigInt(-exponent);
    const common = gcd(top, bottom) || 1n;
    top /= common;
    bottom /= common;
    return { t: 'num', n: top.toString(), d: bottom.toString() };
};

/** What a square typed `text` holds: NIL when empty, a number, a date or a time, a truth value, else the String typed. */
export const squareValue = (text: string): GuestValue => {
    const trimmed = text.trim();
    if (trimmed === '') return NIL;
    const number = typedNumber(trimmed);
    if (number) return number;
    if (/^true$/iu.test(trimmed)) return { t: 'bool', v: true };
    if (/^false$/iu.test(trimmed)) return { t: 'bool', v: false };
    return timeLiteral(trimmed) ?? str(trimmed);
};

/**
 * The columns' names of `grid`: each as typed in its first row, a blank one
 * `column` and its place (`column3`), and one met before taken again with
 * `_2`, `_3` after it, so every column has a name of its own.
 */
export const columnNames = (grid: TableGrid): string[] => {
    const width = Math.max(0, ...grid.map((row) => row.length));
    const seen = new Set<string>();
    return Array.from({ length: width }, (_, at) => {
        const typed = (grid[0]?.[at] ?? '').trim() || `column${at + 1}`;
        let name = typed;
        for (let n = 2; seen.has(name.toLowerCase()); n += 1) name = `${typed}_${n}`;
        seen.add(name.toLowerCase());
        return name;
    });
};

/** Each row's squares as read, by the row as typed: writing a square copies only its row, so every other row is read once (V-05). */
const readRows = new WeakMap<readonly string[], readonly GuestValue[]>();

/** A table's value: a Record of its columns, each a List of its squares below the first row, by the columns' names. */
export const tableValue = (grid: TableGrid): GuestValue => {
    // Trimmed as `trimGrid` does, but without copying, so each row is still the row typed and its reading kept.
    let height = grid.length;
    while (height > 0 && grid[height - 1]!.every((each) => each.trim() === '')) height -= 1;
    let width = 0;
    for (let r = 0; r < height; r += 1) {
        const row = grid[r]!;
        let end = row.length;
        while (end > width && row[end - 1]!.trim() === '') end -= 1;
        if (end > width) width = end;
    }
    const names = columnNames([Array.from({ length: width }, (_, at) => grid[0]?.[at] ?? '')]);
    const body: (readonly GuestValue[])[] = [];
    for (let r = 1; r < height; r += 1) {
        const row = grid[r]!;
        let read = readRows.get(row);
        if (!read || read.length !== width) {
            read = Array.from({ length: width }, (_, at) => squareValue(row[at] ?? ''));
            readRows.set(row, read);
        }
        body.push(read);
    }
    return {
        t: 'record',
        entries: names.map((name, at) => [str(name), { t: 'list', items: body.map((row) => row[at]!) }] as const)
    };
};

/**
 * Text copied from a spreadsheet or read from a CSV file, as rows of
 * squares: split at tabs when it has any, else at commas, a square in
 * double quotes taken whole (its `""` one quote, its commas and line
 * breaks kept).
 */
export const parseDelimited = (text: string): string[][] => {
    const body = text.replace(/\r\n?/gu, '\n').replace(/\n$/u, '');
    const separator = body.includes('\t') ? '\t' : ',';
    const rows: string[][] = [];
    let row: string[] = [];
    let square = '';
    let quoted = false;
    for (let at = 0; at < body.length; at += 1) {
        const char = body[at]!;
        if (quoted) {
            if (char === '"' && body[at + 1] === '"') {
                square += '"';
                at += 1;
            } else if (char === '"') quoted = false;
            else square += char;
        } else if (char === '"' && square === '') quoted = true;
        else if (char === separator) {
            row.push(square);
            square = '';
        } else if (char === '\n') {
            row.push(square);
            rows.push(row);
            row = [];
            square = '';
        } else square += char;
    }
    row.push(square);
    rows.push(row);
    return rows;
};

/** `grid` with `rows` laid over it from the square at `row` and `column` (counted from 0), grown to hold them. */
export const pasteInto = (grid: TableGrid, rows: readonly (readonly string[])[], row: number, column: number): string[][] => {
    const height = Math.max(grid.length, row + rows.length);
    const width = Math.max(0, ...grid.map((each) => each.length), column + Math.max(0, ...rows.map((each) => each.length)));
    return Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => {
        const pasted = rows[r - row]?.[c - column];
        return pasted ?? grid[r]?.[c] ?? '';
    }));
};

/** `grid` with the square at `row` and `column` (counted from 0) holding `text`, grown to hold it. */
export const setSquare = (grid: TableGrid, row: number, column: number, text: string): string[][] => pasteInto(grid, [[text]], row, column);

/** What a table shows: its columns' names and its rows, each square as written. */
export interface TableView {
    readonly names: readonly string[];
    readonly rows: readonly (readonly GuestValue[])[];
}

/**
 * `value` as a table to show: a Record whose entries are all Lists (its
 * columns, a short one filled out with NIL), a List of Records (its rows,
 * the columns every key met in order), or a List of Lists (its rows, the
 * columns numbered); null for any other value.
 */
export const tableView = (value: GuestValue): TableView | null => {
    const key = (each: GuestValue): string => (each.t === 'str' ? each.v : each.t === 'sym' ? each.v : JSON.stringify(each));
    if (value.t === 'record') {
        if (value.entries.length === 0 || !value.entries.every(([, column]) => column.t === 'list')) return null;
        const columns = value.entries.map(([, column]) => (column.t === 'list' ? column.items : []));
        const height = Math.max(...columns.map((column) => column.length));
        return {
            names: value.entries.map(([name]) => key(name)),
            rows: Array.from({ length: height }, (_, r) => columns.map((column) => column[r] ?? NIL))
        };
    }
    if (value.t !== 'list' || value.items.length === 0) return null;
    if (value.items.every((item) => item.t === 'record')) {
        const names: string[] = [];
        for (const item of value.items) for (const [name] of item.t === 'record' ? item.entries : []) if (!names.includes(key(name))) names.push(key(name));
        return {
            names,
            rows: value.items.map((item) => names.map((name) => (item.t === 'record' ? item.entries.find(([each]) => key(each) === name)?.[1] ?? NIL : NIL)))
        };
    }
    if (value.items.every((item) => item.t === 'list')) {
        const width = Math.max(...value.items.map((item) => (item.t === 'list' ? item.items.length : 0)));
        if (width === 0) return null;
        return {
            names: Array.from({ length: width }, (_, at) => String(at + 1)),
            rows: value.items.map((item) => Array.from({ length: width }, (_, at) => (item.t === 'list' ? item.items[at] ?? NIL : NIL)))
        };
    }
    return null;
};
