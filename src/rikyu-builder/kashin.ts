/**
 * 仮身 (kashin), as BTRON names them: a shape's connections shown as small
 * stand-ins for the shapes at their other ends (their 実身, the real
 * bodies), never as lines, which grow unreadable as a workbook grows. A
 * stand-in names its shape and shows its value now; pressed, it goes to
 * the shape. A shape is found by its identity, never by a line drawn to
 * it, so a rename or a move never leaves a stand-in pointing nowhere.
 *
 * Every shape has four kinds of connection: the shapes its formulas read
 * (読む), those whose formulas read it (読まれる), those its effects drive
 * (動かす), and those whose effects drive it (動かされる).
 */

import { namesReach, namesTrigger, scopeOf, type Card, type Scope, type Sheet } from './card-model';

/** The kinds of shape a person uses, each of which moves on a state that reads TRIGGER on its sheet. */
const INPUT_KINDS = new Set(['checkbox', 'dropdown', 'button', 'slider', 'knob', 'pad', 'board', 'clock', 'keys', 'serial']);

/** A shape's connections, each a set of shape ids. */
export interface Connections {
    readonly reads: Set<string>;
    readonly readBy: Set<string>;
    readonly drives: Set<string>;
    readonly drivenBy: Set<string>;
}

/** Every formula a shape holds: its own, its rules', validation's, Show when's, Next value's and effects'. */
export const shapeFormulas = (card: Card): string[] => {
    const texts: string[] = [];
    const cell = card.cell;
    if (cell && cell.kind !== 'text' && cell.kind !== 'string' && cell.kind !== 'checkbox' && cell.kind !== 'button') texts.push(cell.text);
    for (const rule of card.rules ?? []) texts.push(rule.when);
    if (card.check) texts.push(card.check.when);
    if (card.showWhen) texts.push(card.showWhen);
    if (card.next) texts.push(card.next);
    for (const effect of card.effects ?? []) texts.push(effect.when);
    return texts.filter((text) => text.trim() !== '');
};

/**
 * Every shape's connections in the workbook `sheets`, `read` giving the
 * names a formula writes (null where it cannot be read).
 */
export const connectionsOf = (sheets: readonly Sheet[], read: (text: string, scope: Scope) => readonly string[] | null): Map<string, Connections> => {
    const all = new Map<string, Connections>();
    const of = (id: string): Connections => {
        let found = all.get(id);
        if (!found) {
            found = { reads: new Set(), readBy: new Set(), drives: new Set(), drivenBy: new Set() };
            all.set(id, found);
        }
        return found;
    };
    const everyCard = sheets.flatMap((sheet) => sheet.children.map((card) => [card, sheet] as const));
    const ids = new Set(everyCard.map(([card]) => card.id));
    for (const sheet of sheets) {
        for (const card of sheet.children) {
            of(card.id);
            const names = shapeFormulas(card).flatMap((text) => read(text, scopeOf(card, sheet)) ?? []);
            if (names.length > 0) {
                // TRIGGER reads every input on the shape's sheet: any of them moves it.
                const anyInput = namesTrigger(names, sheet);
                for (const [other, home] of everyCard) {
                    // An input unticked under its Moves on when used does not move it (R-5).
                    const triggered = anyInput && home === sheet && INPUT_KINDS.has(other.cell?.kind ?? '') && !(card.still ?? []).includes(other.id);
                    if (other === card || !(triggered || namesReach(names, other, home, sheet))) continue;
                    of(card.id).reads.add(other.id);
                    of(other.id).readBy.add(card.id);
                }
            }
            for (const effect of card.effects ?? []) {
                if (!ids.has(effect.target)) continue;
                of(card.id).drives.add(effect.target);
                of(effect.target).drivenBy.add(card.id);
            }
        }
    }
    return all;
};

/** A piece of a formula as the formula bar shows it at rest: words as written, or a shape's name, shown as its 仮身. */
export type FormulaPart = { readonly text: string } | { readonly name: string; readonly written: string };

/**
 * `text` cut into its words and the shape names in it (`names`, as the
 * formula writes them), outside quotes; the longest name wins where two
 * start together, so `Sheet2.price` is one name, not `price`.
 */
export const formulaParts = (text: string, names: readonly string[]): FormulaPart[] => {
    const wanted = [...new Set(names)].sort((a, b) => b.length - a.length);
    const parts: FormulaPart[] = [];
    let plain = '';
    let quote: string | null = null;
    const word = /[\p{L}\p{N}_]/u;
    for (let at = 0; at < text.length;) {
        const char = text[at]!;
        if (quote) {
            plain += char;
            if (char === quote) quote = null;
            at += 1;
            continue;
        }
        if (char === '\'' || char === '"') {
            quote = char;
            plain += char;
            at += 1;
            continue;
        }
        const before = at > 0 ? text[at - 1]! : '';
        const free = before === '' || !(word.test(before) || before === '.');
        const found = free
            ? wanted.find((name) => {
                const end = at + name.length;
                return text.slice(at, end).toUpperCase() === name.toUpperCase() && (end >= text.length || !word.test(text[end]!));
            })
            : undefined;
        if (found) {
            if (plain) parts.push({ text: plain });
            plain = '';
            parts.push({ name: found, written: text.slice(at, at + found.length) });
            at += found.length;
            continue;
        }
        plain += char;
        at += 1;
    }
    if (plain) parts.push({ text: plain });
    return parts;
};
