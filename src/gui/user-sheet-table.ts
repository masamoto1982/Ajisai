// Tables on the User sheet (spec/gui-semantics.md, Sheet): Words named
// `T.c` are the columns of one table `T`, laid out side by side on one merged
// rectangle. A column whose body is a literal Vector holds data, and its
// cells are typed into; any other column is a formula, one lifted Word over
// the others, and follows them. A member that leaves no Vector is written
// under the table, as its footer. The table is nothing but those Words: an
// edit of a cell is a `DEF` of the column with the literal rewritten, and
// adding or removing a row rewrites every data column the same way.

/** The table a Word belongs to and its column name, or null for a Word of its own. */
export const splitTableName = (name: string): { readonly table: string; readonly column: string } | null => {
    const dot = name.indexOf('.');
    if (dot <= 0 || dot === name.length - 1) return null;
    return { table: name.slice(0, dot), column: name.slice(dot + 1) };
};

/** The layout key a table is placed under: its name and the dot. */
export const tableKey = (table: string): string => `${table}.`;

/** The tables among `names`, each with its members in the order given. */
export const groupTables = (names: readonly string[]): Map<string, string[]> => {
    const tables = new Map<string, string[]>();
    for (const name of names) {
        const split = splitTableName(name);
        if (!split) continue;
        const members = tables.get(split.table) ?? [];
        members.push(name);
        tables.set(split.table, members);
    }
    return tables;
};

/**
 * A table's columns in the order kept for it: the kept order first, as far
 * as its Words still exist, then any new column in the order given.
 */
export const orderColumns = (members: readonly string[], kept: readonly string[] | undefined): string[] => {
    const present = new Set(members);
    const first = (kept ?? []).filter((name) => present.has(name));
    const seen = new Set(first);
    return [...first, ...members.filter((name) => !seen.has(name))];
};

const NUMBER = /^[+-]?\d+(?:\.\d+)?(?:\/\d+)?$/;
const CONSTANTS = new Set(['NIL', 'TRUE', 'FALSE']);

/**
 * The lexemes of `text`, a string literal kept whole: it opens with a quote
 * at a word's start and closes at a quote followed by whitespace or the end
 * (LANG.SOURCE.TEXT). Null when a string is left open.
 */
export const lexemes = (text: string): string[] | null => {
    const out: string[] = [];
    let at = 0;
    while (at < text.length) {
        while (at < text.length && /\s/.test(text[at]!)) at += 1;
        if (at >= text.length) break;
        if (text[at] === "'") {
            let end = at + 1;
            while (end < text.length && !(text[end] === "'" && (end + 1 === text.length || /\s/.test(text[end + 1]!)))) end += 1;
            if (end >= text.length) return null;
            out.push(text.slice(at, end + 1));
            at = end + 1;
        } else {
            let end = at;
            while (end < text.length && !/\s/.test(text[end]!)) end += 1;
            out.push(text.slice(at, end));
            at = end;
        }
    }
    return out;
};

/** Whether one lexeme is a literal a data cell may hold: a number, a String, NIL, TRUE or FALSE. */
export const isCellLiteral = (lexeme: string): boolean =>
    NUMBER.test(lexeme) || CONSTANTS.has(lexeme) || (lexeme.length >= 2 && lexeme.startsWith("'") && lexeme.endsWith("'"));

/**
 * The cells of a data column: its body is exactly `[ … ]` of literals.
 * Anything else — a Word in it, a nested Vector — makes it a formula, and
 * the answer is null.
 */
export const readDataColumn = (formula: string): string[] | null => {
    const parts = lexemes(formula);
    if (!parts || parts.length < 2 || parts[0] !== '[' || parts[parts.length - 1] !== ']') return null;
    const cells = parts.slice(1, -1);
    return cells.every(isCellLiteral) ? cells : null;
};

/** A data column's body from its cells. */
export const writeDataColumn = (cells: readonly string[]): string =>
    cells.length === 0 ? '[ ]' : `[ ${cells.join(' ')} ]`;

/**
 * What was typed into a data cell, as the literal it becomes: a number,
 * `NIL`, `TRUE` or `FALSE` as typed, a quoted String as typed, and any other
 * text as a String. Empty text is `NIL`, an empty cell. Null for text no
 * String can hold, one with a quote before a space, which would end it.
 */
export const cellLiteral = (typed: string): string | null => {
    const text = typed.trim();
    if (text === '') return 'NIL';
    const upper = text.toUpperCase();
    if (NUMBER.test(text)) return text;
    if (CONSTANTS.has(upper)) return upper;
    const asTyped = lexemes(text);
    if (asTyped?.length === 1 && isCellLiteral(asTyped[0]!) && text.startsWith("'")) return text;
    const quoted = `'${text}'`;
    const read = lexemes(quoted);
    return read?.length === 1 && read[0] === quoted ? quoted : null;
};

/** A column's cells with row `index` set to `literal`, padded with `NIL` to reach it. */
export const setCell = (cells: readonly string[], index: number, literal: string): string[] => {
    const next = [...cells];
    while (next.length <= index) next.push('NIL');
    next[index] = literal;
    return next;
};

/** A column's cells without row `index`; a column that never reached it is unchanged. */
export const removeRow = (cells: readonly string[], index: number): string[] =>
    index < cells.length ? [...cells.slice(0, index), ...cells.slice(index + 1)] : [...cells];

/** A column's cells padded with `NIL` to `rows` rows, so a new row lines up. */
export const padColumn = (cells: readonly string[], rows: number): string[] =>
    cells.length >= rows ? [...cells] : [...cells, ...Array<string>(rows - cells.length).fill('NIL')];
