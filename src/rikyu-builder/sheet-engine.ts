// How Rikyu Builder works a workbook out (src/rikyu-builder/SPECIFICATION.md), the
// same whatever language its formulas are written in: each formula is read
// by its guest language for the names it refers to; a name that is a
// shape's (or `Sheet1.price`, a shape through its sheet) is a reference;
// shapes are worked out in the order their references need, each given the
// values it refers to; a shape that reaches itself is a circular reference,
// and one that reads a shape in error is in error too. A text shape is its
// text, or the date, time or time zone it names (`time-values.ts`) or the
// JSON object or array it is (`json-values.ts`), and an empty shape is NIL.

import { isGuestError, type FormulaRead, type GuestError, type GuestLanguage, type GuestValue } from './guest-language';
import { jsonLiteral } from './json-values';
import { sameValue } from './same-value';
import { padValue, rangeValue, readPadRange, readRange } from './range-input';
import { timeLiteral } from './time-values';
import { tableValue, type TableGrid } from './table-values';

/** A shape as the engine reads it. */
export interface EngineShape {
    readonly id: string;
    readonly name: string;
    /** The name of the sheet it stands on. */
    readonly sheet: string;
    /** The language its formulas are written in, by its name: its own, else its sheet's; none for the first a workbook may have. */
    readonly language?: string;
    /**
     * What it holds: a formula, plain text, an input (a checkbox ticked or
     * not; a dropdown and its choice; a board and the square last clicked),
     * a state (its start formula, and the value it has moved on to), or
     * nothing.
     */
    readonly cell: {
        readonly kind: 'formula' | 'text' | 'string' | 'checkbox' | 'dropdown' | 'board' | 'state' | 'button' | 'clock' | 'keys' | 'slider' | 'knob' | 'pad' | 'table' | 'serial';
        readonly text: string;
        readonly checked?: boolean;
        readonly choice?: GuestValue | null;
        readonly pick?: GuestValue | null;
        readonly held?: GuestValue;
        readonly presses?: number;
        /** A slider's or a knob's: how many steps above its least value it stands. */
        readonly notch?: number;
        /** An XY pad's: how many steps above its least value it stands up (its notch is across). */
        readonly notchY?: number;
        /** An XY pad's: whether it is pressed now. */
        readonly touching?: boolean;
        readonly ticks?: number;
        readonly keysHeld?: readonly string[];
        readonly keysPressed?: readonly string[];
        /** A serial port's: whether it is open, the last line it sent and how many it has sent. */
        readonly serialOpen?: boolean;
        readonly serialLine?: string;
        readonly serialCount?: number;
        /** A table's squares as typed, the first row naming the columns. */
        readonly table?: TableGrid;
    } | null;
    /**
     * A state's: the seed of the random numbers its Next value draws
     * (`RANDOM`, and a guest's own random function there), from which
     * the seed it would move on with is worked out.
     */
    readonly seed?: number;
    /**
     * Formulas the shape has besides its value, which no other shape reads
     * (a dropdown's options), each by what it is for: each may read any
     * shape, the shape itself by its own name.
     */
    readonly extras?: readonly (readonly [string, string])[];
}

export type ShapeResult =
    | { readonly value: GuestValue; readonly error?: undefined; /** A Next value's: the seed its state moves on with. */ readonly seed?: number }
    | { readonly error: string; readonly value?: undefined; readonly seed?: undefined };

/** The name under which a state's Next value reads a random number of its own, from 0 up to (not) 1. */
export const RANDOM = 'RANDOM';

/**
 * Random numbers from `seed`, the same every time (mulberry32): each draw
 * a whole number from 0 to 2^32 - 1, and `seed` the state after the draws.
 */
export const randomStream = (seed: number): { draw: () => number; readonly seed: number } => {
    let state = seed >>> 0;
    return {
        draw: () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0);
        },
        get seed() {
            return state;
        }
    };
};

/** A draw as an exact number from 0 up to 1: `draw / 2^32`, in lowest terms. */
const exactFraction = (draw: number): GuestValue => {
    let n = BigInt(draw);
    let d = 1n << 32n;
    while (n !== 0n && n % 2n === 0n) {
        n /= 2n;
        d /= 2n;
    }
    return n === 0n ? { t: 'num', n: '0', d: '1' } : { t: 'num', n: String(n), d: String(d) };
};

interface Plan {
    /** The value each reference reads, by the name as written, from the shape that holds it. */
    readonly reads: readonly (readonly [string, string])[];
    readonly problem: string | null;
    /** What it says when it fails, if a name it reads was a deleted sheet's or shape's. */
    readonly gone: string | null;
    /** The names it reads, as written, that are the workbook's own values rather than shapes' (an extra formula's `TRIGGER`). */
    readonly globals?: readonly string[];
}

const NIL: GuestValue = { t: 'nil' };

/** What a state's Next value is worked out for, among a shape's extra formulas. */
const NEXT = 'next';
const NONE: ReadonlySet<string> = new Set();

/** How the engine finds a shape: by its sheet's name and its own, ignoring case (a point is in neither). */
const shapeKey = (sheet: string, name: string): string => `${sheet}.${name}`.toUpperCase();

/** What the engine kept of a shape from the last time it worked the workbook out. */
interface Kept {
    /** The shape's cell, as the text that decides its value: its kind and text, or nothing; and the language it is written in. */
    readonly cell: string;
    readonly plan: Plan;
    readonly result: ShapeResult;
    /** Its extra formulas, each by what it is for: its text, plan and result. */
    readonly extras?: ReadonlyMap<string, KeptExtra>;
}

/** An extra formula as kept: its text, plan and result, and for a Next value the seed it drew from. */
interface KeptExtra {
    /** Its text, with the language it is written in. */
    readonly text: string;
    readonly plan: Plan;
    readonly result: ShapeResult;
    readonly seed?: number;
}

/** What `SheetEngine.update` answers. */
export interface Worked {
    /** Each shape's value or error, by id. */
    readonly results: Map<string, ShapeResult>;
    /** The results of each shape's extra formulas, by id and by what each is for. */
    readonly extras: Map<string, ReadonlyMap<string, ShapeResult>>;
    /** The shapes whose result, or the result of an extra formula of theirs, is not the one it was. */
    readonly changed: Set<string>;
}

/**
 * Works a workbook out again and again as it changes, doing only the work
 * a change reaches: a shape whose cell, or whose references, changed is
 * worked out again, and so is each shape that reads a shape whose value
 * changed; a shape whose value came out the same stops the change there.
 * What the guest says a formula refers to, and which names it keeps for
 * itself, is remembered by text until `reset`.
 *
 * Shapes are worked out the same either way (src/rikyu-builder/SPECIFICATION.md):
 * a guest's answer depends only on the text and the values it is
 * given, and on its library, which `reset` is told of.
 */
export class SheetEngine {
    /** What each language said of a text and of a name, by language. */
    private readonly cached = new Map<string, GuestLanguage>();
    private readonly reads = new Map<string, Map<string, FormulaRead | GuestError>>();
    private readonly reservedNames = new Map<string, Map<string, boolean>>();
    private kept = new Map<string, Kept>();
    private globalsKey = '[]';
    /** How many formulas the guest was asked to work out, all told. */
    evaluations = 0;
    /**
     * The names of sheets and shapes deleted from the workbook, upper-cased,
     * each with what it was: a formula that fails reading one says it was
     * deleted, rather than only what its language makes of the name.
     */
    gone: ReadonlyMap<string, 'sheet' | 'shape'> = new Map();

    /**
     * Works shapes out in `guest`, or, given a function, each shape in the
     * language it is written in (its own, else its sheet's); a value crosses from one
     * language to another in the shared form.
     */
    constructor(guest: GuestLanguage | ((shape: EngineShape) => GuestLanguage)) {
        this.guestFor = typeof guest === 'function' ? guest : () => guest;
    }
    private readonly guestFor: (shape: EngineShape) => GuestLanguage;

    /**
     * Forgets everything worked out: the guest's library changed, so any
     * formula may now read, or work out, differently.
     */
    reset(): void {
        this.reads.clear();
        this.reservedNames.clear();
        this.cached.clear();
        this.kept = new Map();
    }

    /**
     * Every shape of the workbook, worked out: its value or the error that
     * stopped it, by shape id, and the ids of the shapes whose result is not
     * the one they had before. A shape whose result is unchanged keeps the
     * very result object it had.
     *
     * A state's Next value is worked out only for the states `next` names
     * (by id): those about to move on, and one whose Next value is being
     * edited. Every other state's is left alone, however large the values it
     * reads, so a change no state moves on from costs nothing there.
     */
    update(shapes: readonly EngineShape[], globals: Readonly<Record<string, GuestValue>> = {}, next: ReadonlySet<string> = NONE): Worked {
        const guestOf = (shape: EngineShape): GuestLanguage => this.cachedGuest(this.guestFor(shape));
        // What decides a shape's value: its cell and the language it is written in.
        const cellOf = (shape: EngineShape): string => `${guestOf(shape).name}\u0000${cellKey(shape)}`;
        // Values only an extra formula may read, by name (upper-cased), and whether they changed since the last time.
        const globalValues = new Map(Object.entries(globals).map(([name, value]) => [name.toUpperCase(), value]));
        const globalsKey = JSON.stringify([...globalValues]);
        const globalsChanged = globalsKey !== this.globalsKey;
        this.globalsKey = globalsKey;
        // A shape's name is its sheet's own: each is found by its sheet's name and its own.
        const byName = new Map(shapes.map((shape) => [shapeKey(shape.sheet, shape.name), shape]));
        const sheets = new Set(shapes.map((shape) => shape.sheet.toUpperCase()));
        const byId = new Map(shapes.map((shape) => [shape.id, shape]));
        const plans = new Map<string, Plan>();
        /** Shapes to work out again whatever their sources do. */
        const stale = new Set<string>();
        for (const shape of shapes) {
            const shapePlan = plan(shape, byName, sheets, guestOf(shape), this.gone);
            plans.set(shape.id, shapePlan);
            const before = this.kept.get(shape.id);
            if (!before || before.cell !== cellOf(shape) || !samePlan(before.plan, shapePlan)) stale.add(shape.id);
        }

        // Kahn's order over the references: a shape runs once every shape it reads has.
        const waiting = new Map<string, number>();
        const readers = new Map<string, string[]>();
        for (const shape of shapes) {
            const sources = new Set(plans.get(shape.id)!.reads.map(([, source]) => source));
            waiting.set(shape.id, sources.size);
            for (const source of sources) {
                const list = readers.get(source);
                if (list) list.push(shape.id);
                else readers.set(source, [shape.id]);
            }
        }
        const ready = shapes.filter((shape) => waiting.get(shape.id) === 0).map((shape) => shape.id);
        const results = new Map<string, ShapeResult>();
        const changed = new Set<string>();
        const settle = (id: string, result: ShapeResult): void => {
            const before = this.kept.get(id)?.result;
            if (before && sameResult(before, result)) {
                results.set(id, before);
            } else {
                results.set(id, result);
                changed.add(id);
            }
        };
        for (let next = 0; next < ready.length; next += 1) {
            const id = ready[next]!;
            const shapePlan = plans.get(id)!;
            const before = this.kept.get(id)?.result;
            const again = !before || stale.has(id) || shapePlan.reads.some(([, source]) => changed.has(source));
            if (again) {
                settle(id, workOut(byId.get(id)!, shapePlan, byId, results, guestOf(byId.get(id)!)));
            } else {
                results.set(id, before);
            }
            for (const reader of readers.get(id) ?? []) {
                const left = waiting.get(reader)! - 1;
                waiting.set(reader, left);
                if (left === 0) ready.push(reader);
            }
        }
        for (const shape of shapes) {
            if (!results.has(shape.id)) settle(shape.id, { error: 'Circular reference' });
        }

        // A shape's extra formulas read shapes, but none reads them: worked
        // out once every value is, each again only when its text, what it
        // reads, or a value it reads changed.
        const extras = new Map<string, ReadonlyMap<string, ShapeResult>>();
        const keptExtras = new Map<string, Map<string, KeptExtra>>();
        const valuesChanged = new Set(changed);
        for (const shape of shapes) {
            const before = this.kept.get(shape.id)?.extras;
            if (!shape.extras || shape.extras.length === 0) {
                // Its extra formulas are gone: what they showed goes too.
                if (before && before.size > 0) changed.add(shape.id);
                continue;
            }
            const mine = new Map<string, KeptExtra>();
            const shown = new Map<string, ShapeResult>();
            const guest = guestOf(shape);
            for (const [purpose, written] of shape.extras) {
                // A Next value not asked for is not worked out, nor kept: worked out later, it starts afresh.
                if (purpose === NEXT && !next.has(shape.id)) continue;
                const text = written;
                const keyed = `${guest.name}\u0000${written}`;
                // Only a state's Next value reads the workbook's own values
                // (TRIGGER), and its random numbers, which its seed decides.
                const isNext = purpose === NEXT;
                const stream = isNext ? randomStream(shape.seed ?? 1) : null;
                const own = stream ? new Map([...globalValues, [RANDOM, exactFraction(stream.draw())]]) : undefined;
                const extraPlan = readsOf(text, shape.sheet, byName, sheets, guest, this.gone, own, false);
                const was = before?.get(purpose);
                const fresh = !was || was.text !== keyed || !samePlan(was.plan, extraPlan) || extraPlan.reads.some(([, source]) => valuesChanged.has(source))
                    || (globalsChanged && (extraPlan.globals?.length ?? 0) > 0) || was.seed !== shape.seed;
                let result = fresh ? workOutText(text, extraPlan, byId, results, guest, own, stream) : was.result;
                if (was && fresh && sameResult(was.result, result)) result = was.result;
                if (!was || result !== was.result) changed.add(shape.id);
                mine.set(purpose, { text: keyed, plan: extraPlan, result, ...(isNext ? { seed: shape.seed } : {}) });
                shown.set(purpose, result);
            }
            if (before && [...before.keys()].some((purpose) => purpose !== NEXT && !mine.has(purpose))) changed.add(shape.id);
            keptExtras.set(shape.id, mine);
            extras.set(shape.id, shown);
        }

        const kept = new Map<string, Kept>();
        for (const shape of shapes) {
            kept.set(shape.id, { cell: cellOf(shape), plan: plans.get(shape.id)!, result: results.get(shape.id)!, extras: keptExtras.get(shape.id) });
        }
        this.kept = kept;
        return { results, extras, changed };
    }

    /** The guest, answering `read` and `reserved` from what it said before. */
    private cachedGuest(guest: GuestLanguage): GuestLanguage {
        const known = this.cached.get(guest.name);
        if (known) return known;
        const reads = new Map<string, FormulaRead | GuestError>();
        const reservedNames = new Map<string, boolean>();
        this.reads.set(guest.name, reads);
        this.reservedNames.set(guest.name, reservedNames);
        const count = (): void => {
            this.evaluations += 1;
        };
        const cached: GuestLanguage = {
            name: guest.name,
            ...(guest.caseSensitive ? { caseSensitive: true } : {}),
            read: (text) => {
                let read = reads.get(text);
                if (read === undefined) {
                    read = guest.read(text);
                    reads.set(text, read);
                }
                return read;
            },
            evaluate: (text, values, random) => {
                count();
                return random ? guest.evaluate(text, values, random) : guest.evaluate(text, values);
            },
            rename: (text, replacements) => guest.rename(text, replacements),
            reserved: (name) => {
                const key = name.toUpperCase();
                let reserved = reservedNames.get(key);
                if (reserved === undefined) {
                    reserved = guest.reserved(name);
                    reservedNames.set(key, reserved);
                }
                return reserved;
            }
        };
        this.cached.set(guest.name, cached);
        return cached;
    }
}

/**
 * Every shape of the workbook, worked out from nothing: its value or the
 * error that stopped it, by shape id.
 */
export const evaluateShapes = (shapes: readonly EngineShape[], guest: GuestLanguage): Map<string, ShapeResult> =>
    new SheetEngine(guest).update(shapes).results;

/**
 * Each value a state has held, numbered as it came: a state moves on to a
 * new value, so its value's number tells whether it moved, without writing
 * out a value that may be large or kept by its guest (試験 4 A-2).
 */
const heldNumbers = new WeakMap<object, number>();
let heldCount = 0;
const heldNumber = (value: GuestValue): number => {
    let number = heldNumbers.get(value);
    if (number === undefined) {
        number = (heldCount += 1);
        heldNumbers.set(value, number);
    }
    return number;
};

const cellKey = (shape: EngineShape): string => {
    const { cell } = shape;
    if (!cell) return '';
    if (cell.kind === 'checkbox') return `checkbox:${cell.checked === true}`;
    if (cell.kind === 'dropdown') return `dropdown:${JSON.stringify(cell.choice ?? null)}`;
    if (cell.kind === 'board') return `board:${JSON.stringify(cell.pick ?? null)}`;
    if (cell.kind === 'button') return `button:${cell.presses ?? 0}`;
    if (cell.kind === 'slider' || cell.kind === 'knob') return `range:${cell.notch ?? 0}:${cell.text}`;
    if (cell.kind === 'pad') return `pad:${cell.notch ?? 0}:${cell.notchY ?? 0}:${cell.touching === true}:${cell.text}`;
    if (cell.kind === 'clock') return `clock:${cell.ticks ?? 0}`;
    if (cell.kind === 'keys') return `keys:${JSON.stringify([cell.keysHeld ?? [], cell.keysPressed ?? []])}`;
    if (cell.kind === 'serial') return `serial:${JSON.stringify([cell.serialOpen === true, cell.serialLine ?? null, cell.serialCount ?? 0])}`;
    if (cell.kind === 'state' && cell.held !== undefined) return `held:${heldNumber(cell.held)}`;
    if (cell.kind === 'table' && cell.text.trim() === '') return `table:${JSON.stringify(cell.table ?? [])}`;
    return `${cell.kind}:${cell.text}`;
};

const samePlan = (a: Plan, b: Plan): boolean =>
    a.problem === b.problem &&
    a.gone === b.gone &&
    (a.globals ?? []).join() === (b.globals ?? []).join() &&
    a.reads.length === b.reads.length &&
    a.reads.every(([name, source], index) => b.reads[index]![0] === name && b.reads[index]![1] === source);

const sameResult = (a: ShapeResult, b: ShapeResult): boolean =>
    a.error !== undefined || b.error !== undefined
        ? a.error === b.error
        : a.seed === b.seed && (a.value === b.value || (a.value !== undefined && b.value !== undefined && sameValue(a.value, b.value)));

/** What `shape` reads, and what keeps it from running if anything does. */
const plan = (
    shape: EngineShape,
    byName: ReadonlyMap<string, EngineShape>,
    sheets: ReadonlySet<string>,
    guest: GuestLanguage,
    deleted: ReadonlyMap<string, 'sheet' | 'shape'>
): Plan => {
    if (guest.reserved(shape.name)) {
        return { reads: [], problem: `'${shape.name}' already means something in ${guest.name}; rename this shape`, gone: null };
    }
    // A state is worked out from its start formula until it moves on.
    // A slider or a knob is worked out from its range formula, when it has one.
    const formula = shape.cell?.kind === 'formula' || (shape.cell?.kind === 'state' && shape.cell.held === undefined && timeLiteral(shape.cell.text) === null) ||
        ((shape.cell?.kind === 'slider' || shape.cell?.kind === 'knob' || shape.cell?.kind === 'pad' || shape.cell?.kind === 'table') && shape.cell.text.trim() !== '');
    if (!formula) return { reads: [], problem: null, gone: null };
    return readsOf(shape.cell!.text, shape.sheet, byName, sheets, guest, deleted);
};

/** What the formula `text` reads, and what keeps it from running if anything does. */
const readsOf = (
    text: string,
    /** The sheet the formula stands on, whose shapes it reads by their names alone. */
    home: string,
    byName: ReadonlyMap<string, EngineShape>,
    sheets: ReadonlySet<string>,
    guest: GuestLanguage,
    deleted: ReadonlyMap<string, 'sheet' | 'shape'>,
    globals: ReadonlyMap<string, GuestValue> = new Map(),
    shown = true
): Plan => {
    const read = guest.read(text);
    // Only what is typed into a shape may have been meant as text.
    if (isGuestError(read)) return { reads: [], problem: shown ? `${read.error} (${AS_TEXT_HINT})` : read.error, gone: null };
    const reads: [string, string][] = [];
    const used: string[] = [];
    let gone: string | null = null;
    for (const name of read.names) {
        const dot = name.indexOf('.');
        const head = dot > 0 ? name.slice(0, dot) : name;
        if (gone === null && !byName.has(shapeKey(home, head)) && !sheets.has(head.toUpperCase())) {
            const was = deleted.get(head.toUpperCase());
            if (was === 'sheet' && dot > 0) gone = `The sheet ${head} was deleted; this formula reads ${name}`;
            else if (was === 'shape' && dot < 0) gone = `The shape ${name} was deleted; this formula reads it`;
        }
    }
    for (const name of read.names) {
        const dot = name.indexOf('.');
        if (dot > 0 && sheets.has(name.slice(0, dot).toUpperCase())) {
            const sheet = name.slice(0, dot);
            const target = byName.get(shapeKey(sheet, name.slice(dot + 1)));
            if (!target) {
                return { reads: [], problem: `${sheet} has no shape named '${name.slice(dot + 1)}'`, gone: null };
            }
            reads.push([name, target.id]);
            continue;
        }
        const target = byName.get(shapeKey(home, name));
        // A name that is no shape's is the workbook's own value's, if it has one by that name, else the language's to answer for.
        if (target) reads.push([name, target.id]);
        // Its name ignoring case, unless the language tells case apart: then `random` is its own, and only `RANDOM` the workbook's (R-3).
        else if (guest.caseSensitive ? name === name.toUpperCase() && globals.has(name) : globals.has(name.toUpperCase())) used.push(name);
    }
    return used.length > 0 ? { reads, problem: null, gone, globals: used } : { reads, problem: null, gone };
};

const workOut = (
    shape: EngineShape,
    plan: Plan,
    byId: ReadonlyMap<string, EngineShape>,
    results: ReadonlyMap<string, ShapeResult>,
    guest: GuestLanguage
): ShapeResult => {
    if (plan.problem !== null) return { error: plan.problem };
    const { cell } = shape;
    if (!cell) return { value: NIL };
    // A Text shape is its characters as typed, never a date, a JSON value or a formula; empty, NIL as any empty shape.
    if (cell.kind === 'string') return { value: cell.text === '' ? NIL : { t: 'str', v: cell.text } };
    if (cell.kind === 'text') return { value: timeLiteral(cell.text) ?? jsonLiteral(cell.text) ?? { t: 'str', v: cell.text.trim() } };
    if (cell.kind === 'checkbox') return { value: { t: 'bool', v: cell.checked === true } };
    if (cell.kind === 'dropdown') return { value: cell.choice ?? NIL };
    if (cell.kind === 'board') return { value: cell.pick ?? NIL };
    if (cell.kind === 'button') return { value: { t: 'num', n: String(cell.presses ?? 0), d: '1' } };
    if (cell.kind === 'clock') return { value: { t: 'num', n: String(cell.ticks ?? 0), d: '1' } };
    if (cell.kind === 'keys') return { value: keysValue(cell.keysHeld ?? [], cell.keysPressed ?? []) };
    if (cell.kind === 'serial') return { value: cell.serialOpen === true ? serialValue(cell.serialLine, cell.serialCount ?? 0) : NIL };
    if (cell.kind === 'slider' || cell.kind === 'knob') {
        const range = readRange(cell.text.trim() === '' ? undefined : workOutText(cell.text, plan, byId, results, guest));
        return 'problem' in range ? { error: range.problem } : { value: rangeValue(range, cell.notch ?? 0) };
    }
    if (cell.kind === 'pad') {
        const range = readPadRange(cell.text.trim() === '' ? undefined : workOutText(cell.text, plan, byId, results, guest));
        return 'problem' in range ? { error: range.problem } : { value: padValue(range, cell.notch ?? 0, cell.notchY ?? 0, cell.touching === true) };
    }
    if (cell.kind === 'state' && cell.held !== undefined) return { value: cell.held };
    // A state's start typed as a date, a time or a time zone is that value,
    // as in a value shape (S-03); anything else is a formula, as before, so
    // no start a workbook already holds changes its value.
    if (cell.kind === 'state') {
        const typed = timeLiteral(cell.text);
        if (typed !== null) return { value: typed };
    }
    // A table typed into is the Record of its columns; one with a formula shows what the formula gives.
    if (cell.kind === 'table' && cell.text.trim() === '') return { value: tableValue(cell.table ?? []) };
    return workOutText(cell.text, plan, byId, results, guest);
};

/** A keys shape's value: `{held, pressed}`, each a List of key codes as Strings. */
export const keysValue = (held: readonly string[], pressed: readonly string[]): GuestValue => {
    const list = (codes: readonly string[]): GuestValue => ({ t: 'list', items: codes.map((code) => ({ t: 'str', v: code })) });
    return { t: 'record', entries: [[{ t: 'str', v: 'held' }, list(held)], [{ t: 'str', v: 'pressed' }, list(pressed)]] };
};

/**
 * An open serial port's value: `{line, count}`, the last line it sent (NIL
 * before the first) and how many lines it has sent, so the same line sent
 * twice still moves what reads the count.
 */
export const serialValue = (line: string | undefined, count: number): GuestValue => ({
    t: 'record',
    entries: [[{ t: 'str', v: 'line' }, line === undefined ? NIL : { t: 'str', v: line }], [{ t: 'str', v: 'count' }, { t: 'num', n: String(count), d: '1' }]]
});

/** The value of the formula `text`, given the values `results` holds of what it reads. */
const workOutText = (
    text: string,
    { reads, problem, gone, globals: used }: Plan,
    byId: ReadonlyMap<string, EngineShape>,
    results: ReadonlyMap<string, ShapeResult>,
    guest: GuestLanguage,
    globals: ReadonlyMap<string, GuestValue> = new Map(),
    /** A Next value's random numbers, which a guest's own random function draws from too. */
    stream: ReturnType<typeof randomStream> | null = null
): ShapeResult => {
    if (problem !== null) return { error: problem };
    const values: Record<string, GuestValue> = {};
    for (const name of used ?? []) values[name] = globals.get(name.toUpperCase())!;
    for (const [name, source] of reads) {
        const read = results.get(source);
        if (!read || read.error !== undefined) {
            // Read through its sheet, it is named with its sheet, so one name on several sheets is told apart (M-04).
            const target = byId.get(source);
            const said = !target ? name : name.includes('.') ? `${target.sheet}.${target.name}` : target.name;
            return { error: `Refers to ${said}, which has an error` };
        }
        values[name] = read.value;
    }
    const value = stream ? guest.evaluate(text, values, () => stream.draw() / 2 ** 32) : guest.evaluate(text, values);
    if (isGuestError(value)) return { error: gone ?? value.error };
    return stream ? { value, seed: stream.seed } : { value };
};

/**
 * Whether `text`, entered in a shape, is plain text rather than a formula:
 * its language reads it as plain words, the first of which names no shape
 * (`Unit cost` is text whatever shapes there are; `price` and `price FOO`
 * are formulas, as a formula starts from what it reads). Text its language
 * cannot read is a formula in error, never text: a slip of the keyboard is
 * shown, not kept as words. A date, a time or a time zone typed in
 * (`2023-12-02`, `12:00`, `Asia/Tokyo`) is text, which names that value,
 * and so is a JSON object or array (`{"price": 120}`).
 * Decided once, when the text is entered.
 */
export const isPlainText = (text: string, shapeNames: ReadonlySet<string>, guest: GuestLanguage): boolean => {
    if (timeLiteral(text) !== null || jsonLiteral(text) !== null) return true;
    const read = guest.read(text);
    if (isGuestError(read) || !read.plain) return false;
    const first = read.names[0];
    return first === undefined || !shapeNames.has(first.toUpperCase());
};

/** What is said after a formula that cannot be read, so its writer knows how to keep it as words. */
export const AS_TEXT_HINT = "to show it as text, write it in quotes: 'like this'";
