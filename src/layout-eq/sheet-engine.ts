// How Layout Eq works a workbook out (spec/gui-semantics.md, Sheet), the
// same whatever language its formulas are written in: each formula is read
// by its guest language for the names it refers to; a name that is a
// shape's (or `Sheet1.price`, a shape through its sheet) is a reference;
// shapes are worked out in the order their references need, each given the
// values it refers to; a shape that reaches itself is a circular reference,
// and one that reads a shape in error is in error too. A text shape is its
// text, and an empty shape is NIL.

import { isGuestError, type GuestLanguage, type GuestValue } from './guest-language';

/** A shape as the engine reads it. */
export interface EngineShape {
    readonly id: string;
    readonly name: string;
    /** The name of the sheet it stands on. */
    readonly sheet: string;
    /** What it holds: a formula, plain text, or nothing. */
    readonly cell: { readonly kind: 'formula' | 'text'; readonly text: string } | null;
}

export type ShapeResult = { readonly value: GuestValue; readonly error?: undefined } | { readonly error: string; readonly value?: undefined };

interface Plan {
    /** The value each reference reads, by the name as written, from the shape that holds it. */
    readonly reads: readonly (readonly [string, string])[];
    readonly problem: string | null;
}

const NIL: GuestValue = { t: 'nil' };

/**
 * Every shape of the workbook, worked out: its value or the error that
 * stopped it, by shape id.
 */
export const evaluateShapes = (shapes: readonly EngineShape[], guest: GuestLanguage): Map<string, ShapeResult> => {
    const byName = new Map(shapes.map((shape) => [shape.name.toUpperCase(), shape]));
    const sheets = new Set(shapes.map((shape) => shape.sheet.toUpperCase()));
    const plans = new Map<string, Plan>();
    for (const shape of shapes) {
        plans.set(shape.id, plan(shape, byName, sheets, guest));
    }

    // Kahn's order over the references: a shape runs once every shape it reads has.
    const waiting = new Map<string, number>();
    const readers = new Map<string, string[]>();
    for (const shape of shapes) {
        const sources = new Set(plans.get(shape.id)!.reads.map(([, source]) => source));
        waiting.set(shape.id, sources.size);
        for (const source of sources) readers.set(source, [...(readers.get(source) ?? []), shape.id]);
    }
    const ready = shapes.filter((shape) => waiting.get(shape.id) === 0).map((shape) => shape.id);
    const byId = new Map(shapes.map((shape) => [shape.id, shape]));
    const results = new Map<string, ShapeResult>();
    while (ready.length > 0) {
        const id = ready.shift()!;
        results.set(id, workOut(byId.get(id)!, plans.get(id)!, byId, results, guest));
        for (const reader of readers.get(id) ?? []) {
            const left = waiting.get(reader)! - 1;
            waiting.set(reader, left);
            if (left === 0) ready.push(reader);
        }
    }
    for (const shape of shapes) {
        if (!results.has(shape.id)) results.set(shape.id, { error: 'Circular reference' });
    }
    return results;
};

/** What `shape` reads, and what keeps it from running if anything does. */
const plan = (
    shape: EngineShape,
    byName: ReadonlyMap<string, EngineShape>,
    sheets: ReadonlySet<string>,
    guest: GuestLanguage
): Plan => {
    if (guest.reserved(shape.name)) {
        return { reads: [], problem: `'${shape.name}' already means something in ${guest.name}; rename this shape` };
    }
    if (shape.cell?.kind !== 'formula') return { reads: [], problem: null };
    const read = guest.read(shape.cell.text);
    if (isGuestError(read)) return { reads: [], problem: read.error };
    const reads: [string, string][] = [];
    for (const name of read.names) {
        const dot = name.indexOf('.');
        if (dot > 0 && sheets.has(name.slice(0, dot).toUpperCase())) {
            const sheet = name.slice(0, dot);
            const target = byName.get(name.slice(dot + 1).toUpperCase());
            if (!target || target.sheet.toUpperCase() !== sheet.toUpperCase()) {
                return { reads: [], problem: `${sheet} has no shape named '${name.slice(dot + 1)}'` };
            }
            reads.push([name, target.id]);
            continue;
        }
        const target = byName.get(name.toUpperCase());
        // A name that is no shape's is the language's to answer for.
        if (target) reads.push([name, target.id]);
    }
    return { reads, problem: null };
};

const workOut = (
    shape: EngineShape,
    { reads, problem }: Plan,
    byId: ReadonlyMap<string, EngineShape>,
    results: ReadonlyMap<string, ShapeResult>,
    guest: GuestLanguage
): ShapeResult => {
    if (problem !== null) return { error: problem };
    if (!shape.cell) return { value: NIL };
    if (shape.cell.kind === 'text') return { value: { t: 'str', v: shape.cell.text.trim() } };
    const values: Record<string, GuestValue> = {};
    for (const [name, source] of reads) {
        const read = results.get(source);
        if (!read || read.error !== undefined) {
            return { error: `Refers to ${byId.get(source)?.name ?? name}, which has an error` };
        }
        values[name] = read.value;
    }
    const value = guest.evaluate(shape.cell.text, values);
    return isGuestError(value) ? { error: value.error } : { value };
};

/**
 * Whether `text`, entered in a shape, is plain text rather than a formula:
 * its language reads it as plain words (or cannot read it at all) and none
 * of its words names a shape. Decided once, when the text is entered.
 */
export const isPlainText = (text: string, shapeNames: ReadonlySet<string>, guest: GuestLanguage): boolean => {
    const read = guest.read(text);
    if (isGuestError(read)) return true;
    return read.plain && !read.names.some((name) => shapeNames.has(name.toUpperCase()));
};
