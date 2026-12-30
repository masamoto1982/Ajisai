/**
 * Effects: one shape, by a formula, drives a part of another shape (its
 * place, size, outline, fill, line, text, whether it shows, whether it is
 * in front) or what it does (a clock's running, a state's start over,
 * what a serial port sends).
 *
 * The formula's value is the signal. NIL drives nothing: the part is left
 * to the shape's own setting, as a pin no one drives is left floating (Z).
 * Any other value drives the part, as long as it is one the part can take.
 * Two shapes driving one part with the same value agree; with different
 * values they conflict, and the part is left to its own setting while both
 * drivers are marked. A driven part is not saved: it lasts while the
 * formula gives it.
 *
 * Most parts are level-triggered: the part is what the value says for as
 * long as it says so. Start over is edge-triggered: it happens once when
 * the signal turns from FALSE to TRUE (1 and 0 too), NIL keeping the level
 * it had.
 *
 * Every language drives effects the same way: the value of a formula,
 * which crosses as a GuestValue.
 */

import type { GuestValue, Notation } from './guest-language';
import { DECAYS, TIMBRES, VOICE_ATTACK, VOICE_HZ, VOICE_RELEASE, type Decay, type ToneSpec, type VoiceSpec } from './rule-sounds';
import {
    colourOf,
    type Card,
    type CardColor,
    type CardFont,
    FONTS,
    isCorners,
    MAX_COLUMNS,
    MAX_ROWS,
    RULE_SOUNDS,
    type RuleSound,
    SQUARE,
    type AlignAcross,
    type AlignDown,
    type TextSize
} from './card-model';

/** The parts an effect can drive, in the order the effects panel offers them. */
export const EFFECT_ITEMS = [
    'position', 'size', 'outline', 'fill', 'image', 'line', 'lineWidth',
    'textColor', 'textSize', 'bold', 'font', 'textPosition',
    'shown', 'opacity', 'front', 'running', 'startOver',
    'play', 'soundOn', 'sound', 'pitch', 'volume', 'length', 'timbre', 'decay', 'attack', 'release', 'filter', 'resonance',
    'send'
] as const;
export type EffectItem = (typeof EFFECT_ITEMS)[number];

/** Each part's name in the panel, and the values it takes, as a hint. */
export const EFFECT_ITEM_NAMES: Readonly<Record<EffectItem, string>> = {
    position: 'Position', size: 'Size', outline: 'Outline', fill: 'Fill', image: 'Background image',
    line: 'Line colour', lineWidth: 'Line width', textColor: 'Text colour', textSize: 'Text size',
    bold: 'Bold text', font: 'Font', textPosition: 'Text position', shown: 'Shown', opacity: 'Opacity',
    front: 'In front', running: 'Clock running', startOver: 'Start over',
    play: 'Play sound', soundOn: 'Sound on', sound: 'Sound', pitch: 'Pitch', volume: 'Volume', length: 'Sound length', timbre: 'Timbre', decay: 'Decay',
    attack: 'Attack', release: 'Release', filter: 'Filter', resonance: 'Resonance', send: 'Send'
};
/**
 * What each part takes, as a noun phrase that reads after "takes" and
 * "giving"; names are written bare, so the hint holds in any language
 * (each writes a String its own way).
 */
export const EFFECT_ITEM_HINTS: Readonly<Record<EffectItem, string>> = {
    position: '[column row], in squares from the page\'s top-left',
    size: '[columns rows], in squares',
    outline: 'a count of corners, 1 (an ellipse) or 2 (a lens) to 12',
    fill: 'a colour\'s name such as red, blue-2, #ff8800 or none',
    image: 'the name of a shape whose background image it shows (an empty String for none)',
    line: 'a colour\'s name such as grey-4, blue or none',
    lineWidth: '0 to 4 pixels',
    textColor: 'a colour\'s name such as red-4, blue or white',
    textSize: '1 (small) to 4 (extra large)',
    bold: 'TRUE or FALSE',
    font: 'the name mono, sans, serif or rounded',
    textPosition: 'a place such as top left, middle or bottom right',
    shown: 'TRUE or FALSE',
    opacity: '0 (unseen) to 1 (solid)',
    front: 'TRUE (in front of every shape) or FALSE (behind every shape)',
    running: 'TRUE (it runs) or FALSE (it stops), for a clock',
    startOver: 'TRUE or a growing count, for a state: it starts over as the value rises (FALSE to TRUE, or a count going up, as a button\'s presses)',
    play: 'TRUE or a growing count: the shape\'s sound plays as the value rises (FALSE to TRUE, or a count going up, as a button\'s presses)',
    sound: 'the name notice, done, alarm or attention',
    pitch: 'hertz (440) or a note\'s name such as A4 or C#5, played as one note in place of the sound',
    volume: '0 (silent) to 1 (as loud as the four sounds)',
    length: 'seconds, up to 10',
    timbre: 'the name sine, triangle, square or sawtooth',
    decay: 'the name linear or exponential',
    soundOn: 'TRUE (the shape sounds for as long as the value stays TRUE, at its Pitch, A4 when none) or FALSE',
    attack: 'seconds a sound takes to rise, up to 10',
    release: 'seconds a held sound takes to fade once let go, up to 10',
    filter: 'hertz above which the sound is cut, 20 to 20000',
    resonance: '0 (none) to 30: how much the filter rings at its hertz',
    send: 'a String or a number (sent as a line), or a List of whole numbers 0 to 255 (sent as those bytes), for a serial port: sent each time it changes'
};

/** An example formula for each part, its Strings written by `quote`, the language's way. */
export const effectExample = (item: EffectItem, notation: Notation): string => {
    const quote = (text: string): string => notation.quote(text);
    const list = (items: string[]): string => notation.list(items);
    switch (item) {
        case 'position': return list(['10', '4']);
        case 'size': return list(['12', '4']);
        case 'outline': return '3';
        case 'fill': case 'line': case 'textColor': return quote('red');
        case 'image': return quote('ship');
        case 'lineWidth': return '2';
        case 'textSize': return '3';
        case 'font': return quote('serif');
        case 'textPosition': return quote('top left');
        case 'opacity': return '0.5';
        case 'sound': return quote('alarm');
        case 'pitch': return quote('A4');
        case 'volume': return '0.5';
        case 'length': return '0.3';
        case 'timbre': return quote('square');
        case 'decay': return quote('linear');
        case 'attack': return '0.05';
        case 'release': return '0.3';
        case 'filter': return '2000';
        case 'resonance': return '5';
        case 'send': return quote('on');
        default: return notation.true;
    }
};

/** Whether a part is edge-triggered: done once as its signal rises, not held. */
export const isEdgeItem = (item: EffectItem): boolean => item === 'startOver' || item === 'play';

/** One effect a shape holds: the shape it drives (by id, so a rename keeps it), the part, and the formula. */
export interface Effect {
    readonly target: string;
    readonly item: EffectItem;
    readonly when: string;
}

/** The name an effect's formula is worked out under, among its shape's other formulas. */
export const effectExtra = (index: number): string => `effect:${index}`;

/** What a driven part is set to. */
export interface Drive {
    readonly x?: number;
    readonly y?: number;
    readonly columns?: number;
    readonly rows?: number;
    readonly corners?: number;
    readonly fill?: CardColor;
    /** The name of the shape whose image is shown; '' for none. */
    readonly image?: string;
    readonly line?: CardColor;
    readonly lineWidth?: number;
    readonly textColor?: CardColor;
    readonly textSize?: TextSize;
    readonly bold?: boolean;
    readonly font?: CardFont;
    readonly across?: AlignAcross;
    readonly down?: AlignDown;
    readonly shown?: boolean;
    readonly opacity?: number;
    readonly front?: boolean;
    readonly running?: boolean;
    /** An edge-triggered part's level: FALSE is 0, TRUE 1, a count its own number; it fires as the level rises. */
    readonly startOver?: number;
    readonly play?: number;
    readonly sound?: RuleSound;
    readonly pitch?: number;
    readonly volume?: number;
    readonly length?: number;
    readonly timbre?: OscillatorType;
    readonly decay?: Decay;
    /** A level: whether the shape's held sound sounds. */
    readonly soundOn?: boolean;
    readonly attack?: number;
    readonly release?: number;
    readonly filter?: number;
    readonly resonance?: number;
    /** The bytes a serial port is to send, as long as they stay the same: sent once each time they change. */
    readonly send?: readonly number[];
}

// ── Reading a signal ────────────────────────────────────────────────────────

/** A number a value holds, whatever the language wrote it as; null for any other value. */
export const numberOf = (value: GuestValue): number | null => {
    if (value.t === 'num') {
        const n = Number(value.n) / Number(value.d);
        return Number.isFinite(n) ? n : null;
    }
    if (value.t === 'float') return Number.isFinite(value.v) ? value.v : null;
    if (value.t === 'real') {
        // Its leading digits with the point after the first, times 10 to its exponent (guest-language.ts); no exponent: too small to find, 0 (K-03).
        if (value.exponent === null || value.digits === '') return 0;
        const n = Number(`${value.sign}${value.digits[0]}.${value.digits.slice(1)}e${value.exponent}`);
        return Number.isFinite(n) ? n : null;
    }
    return null;
};

/** A truth a value holds: TRUE or FALSE, 1 or 0; null for any other value. */
export const truthOf = (value: GuestValue): boolean | null => {
    if (value.t === 'bool') return value.v;
    const n = numberOf(value);
    return n === 1 ? true : n === 0 ? false : null;
};

const pairOf = (value: GuestValue): [number, number] | null => {
    const items = value.t === 'list' ? value.items : null;
    if (!items || items.length !== 2) return null;
    const a = numberOf(items[0]!);
    const b = numberOf(items[1]!);
    return a === null || b === null ? null : [a, b];
};

/** The colour `value` names where a colour goes (`card-model.ts`, shared with boards and drawings). */
export { colourOf };

/** A note's pitch in hertz, by its name and octave (`A4` is 440, `C#5`, `Bb3`); null for anything else. */
export const noteHz = (name: string): number | null => {
    const match = /^([A-Ga-g])([#b]?)(-?\d)$/u.exec(name.trim());
    if (!match) return null;
    const steps: Readonly<Record<string, number>> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
    const semitone = steps[match[1]!.toUpperCase()]! + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12 * (Number(match[3]) - 4);
    return Math.round(440 * 2 ** (semitone / 12) * 100) / 100;
};

/** The sound a shape plays, as its effects drive it. */
export const toneOf = (drive: Drive | undefined): ToneSpec => ({
    ...(drive?.sound !== undefined ? { preset: drive.sound } : {}),
    ...(drive?.pitch !== undefined ? { hz: drive.pitch } : {}),
    ...(drive?.length !== undefined ? { length: drive.length } : {}),
    ...(drive?.volume !== undefined ? { volume: drive.volume } : {}),
    ...(drive?.timbre !== undefined ? { wave: drive.timbre } : {}),
    ...(drive?.decay !== undefined ? { decay: drive.decay } : {}),
    ...(drive?.attack !== undefined ? { attack: drive.attack } : {}),
    ...(drive?.filter !== undefined ? { filter: drive.filter } : {}),
    ...(drive?.resonance !== undefined ? { resonance: drive.resonance } : {})
});

/** The held sound a shape makes while its Sound on is driven TRUE, as its effects drive it; null while it is not. */
export const voiceOf = (drive: Drive | undefined): VoiceSpec | null =>
    drive?.soundOn !== true ? null : {
        hz: drive.pitch ?? VOICE_HZ,
        volume: drive.volume ?? 1,
        wave: drive.timbre ?? 'sine',
        attack: drive.attack ?? VOICE_ATTACK,
        release: drive.release ?? VOICE_RELEASE,
        ...(drive.filter !== undefined ? { filter: drive.filter } : {}),
        ...(drive.resonance !== undefined ? { resonance: drive.resonance } : {})
    };

/** The parts that only make sound: what they drive is heard, never drawn. */
export const SOUND_ITEMS: ReadonlySet<EffectItem> = new Set(['play', 'soundOn', 'sound', 'pitch', 'volume', 'length', 'timbre', 'decay', 'attack', 'release', 'filter', 'resonance']);

const ACROSS_WORDS: Readonly<Record<string, AlignAcross>> = { left: 'left', centre: 'center', center: 'center', right: 'right' };
const DOWN_WORDS: Readonly<Record<string, AlignDown>> = { top: 'top', middle: 'middle', bottom: 'bottom' };

/**
 * What `value` drives `item` to, or why it cannot. `null` is NIL: it
 * drives nothing.
 */
export const readDrive = (item: EffectItem, value: GuestValue): Drive | { problem: string } | null => {
    if (value.t === 'nil') return null;
    const wrong = { problem: `${EFFECT_ITEM_NAMES[item]} takes ${EFFECT_ITEM_HINTS[item]}` };
    const whole = (n: number | null, low: number, high: number): number | null =>
        n !== null && Number.isInteger(n) && n >= low && n <= high ? n : null;
    switch (item) {
        case 'position': {
            const pair = pairOf(value);
            if (!pair || pair.some((n) => !Number.isInteger(n) || n < 0)) return wrong;
            return { x: pair[0] * SQUARE, y: pair[1] * SQUARE };
        }
        case 'size': {
            const pair = pairOf(value);
            if (!pair || !Number.isInteger(pair[0]) || !Number.isInteger(pair[1])) return wrong;
            if (pair[0] < 1 || pair[1] < 1 || pair[0] > MAX_COLUMNS || pair[1] > MAX_ROWS) return wrong;
            return { columns: pair[0], rows: pair[1] };
        }
        case 'outline': {
            const n = numberOf(value);
            return n !== null && isCorners(n) ? { corners: n } : wrong;
        }
        case 'fill':
        case 'line':
        case 'textColor': {
            const colour = colourOf(value);
            if (!colour || (item === 'textColor' && colour === 'none')) return wrong;
            return { [item]: colour };
        }
        case 'image':
            return value.t === 'str' ? { image: value.v.trim() } : wrong;
        case 'lineWidth': {
            const n = whole(numberOf(value), 0, 4);
            return n === null ? wrong : { lineWidth: n };
        }
        case 'textSize': {
            const n = whole(numberOf(value), 1, 4);
            return n === null ? wrong : { textSize: n as TextSize };
        }
        case 'font': {
            const name = value.t === 'str' ? value.v.trim().toLowerCase() : '';
            return (FONTS as readonly string[]).includes(name) ? { font: name as CardFont } : wrong;
        }
        case 'textPosition': {
            if (value.t !== 'str') return wrong;
            const words = value.v.trim().toLowerCase().split(/[\s-]+/u).filter((word) => word !== '');
            let across: AlignAcross | undefined;
            let down: AlignDown | undefined;
            for (const word of words) {
                if (word in ACROSS_WORDS && across === undefined) across = ACROSS_WORDS[word];
                else if (word in DOWN_WORDS && down === undefined) down = DOWN_WORDS[word];
                else return wrong;
            }
            // "middle" alone is the very centre; "left" alone is left, middle.
            if (words.length === 1 && words[0] === 'middle') across = 'center';
            if (words.length === 1 && (words[0] === 'centre' || words[0] === 'center')) down = 'middle';
            return across === undefined && down === undefined ? wrong : { across: across ?? 'center', down: down ?? 'middle' };
        }
        case 'opacity': {
            const n = numberOf(value);
            return n === null || n < 0 || n > 1 ? wrong : { opacity: n };
        }
        case 'sound': {
            const name = value.t === 'str' ? value.v.trim().toLowerCase() : '';
            return (RULE_SOUNDS as readonly string[]).includes(name) ? { sound: name as RuleSound } : wrong;
        }
        case 'pitch': {
            const hz = value.t === 'str' ? noteHz(value.v) : numberOf(value);
            return hz === null || hz < 20 || hz > 20000 ? wrong : { pitch: hz };
        }
        case 'volume': {
            const n = numberOf(value);
            return n === null || n < 0 || n > 1 ? wrong : { volume: n };
        }
        case 'length': {
            const n = numberOf(value);
            return n === null || n <= 0 || n > 10 ? wrong : { length: n };
        }
        case 'timbre': {
            const name = value.t === 'str' ? value.v.trim().toLowerCase() : '';
            return (TIMBRES as readonly string[]).includes(name) ? { timbre: name as OscillatorType } : wrong;
        }
        case 'decay': {
            const name = value.t === 'str' ? value.v.trim().toLowerCase() : '';
            return (DECAYS as readonly string[]).includes(name) ? { decay: name as Decay } : wrong;
        }
        case 'attack':
        case 'release': {
            const n = numberOf(value);
            return n === null || n < 0 || n > 10 ? wrong : { [item]: n };
        }
        case 'filter': {
            const n = numberOf(value);
            return n === null || n < 20 || n > 20000 ? wrong : { filter: n };
        }
        case 'resonance': {
            const n = numberOf(value);
            return n === null || n < 0 || n > 30 ? wrong : { resonance: n };
        }
        case 'send': {
            const bytes = bytesOf(value);
            return bytes === null ? wrong : { send: bytes };
        }
        case 'startOver':
        case 'play': {
            // A truth, or a count that grows (a button's presses, a clock's ticks): each rise fires.
            if (value.t === 'bool') return { [item]: value.v ? 1 : 0 };
            const n = numberOf(value);
            return n === null || n < 0 ? wrong : { [item]: n };
        }
        case 'bold':
        case 'shown':
        case 'front':
        case 'soundOn':
        case 'running': {
            const truth = truthOf(value);
            return truth === null ? wrong : { [item]: truth };
        }
    }
};

/** The most bytes one Send sends at once. */
export const MAX_SEND = 4096;

/**
 * The bytes `value` sends down a serial port, or null for a value it cannot
 * send: a String as its UTF-8 and a line end; a number written exactly, as
 * the value display writes it (an integer as itself, a fraction as `n/d`),
 * and a line end, so a microcontroller reads it as a line of text (an
 * irrational as the decimal of the float nearest it); a List
 * of whole numbers 0 to 255 as those bytes, nothing added.
 */
export const bytesOf = (value: GuestValue): number[] | null => {
    const line = (text: string): number[] => [...new TextEncoder().encode(`${text}\n`)];
    let bytes: number[] | null = null;
    if (value.t === 'str') bytes = line(value.v);
    else if (value.t === 'num') bytes = line(value.d === '1' ? value.n : `${value.n}/${value.d}`);
    else if (value.t === 'float' && Number.isFinite(value.v)) bytes = line(String(value.v));
    else if (value.t === 'real') {
        // An irrational as the float nearest it, as a microcontroller reads a decimal (K-03).
        const n = numberOf(value);
        bytes = n === null ? null : line(String(n));
    } else if (value.t === 'list') {
        const each = value.items.map((item) => (item.t === 'num' && item.d === '1' ? Number(item.n) : numberOf(item)));
        bytes = each.every((n) => n !== null && Number.isInteger(n) && n >= 0 && n <= 255) ? (each as number[]) : null;
    }
    return bytes !== null && bytes.length <= MAX_SEND ? bytes : null;
};

// ── Working out what drives what ────────────────────────────────────────────

/** The worked-out formulas of a shape, by name, as the sheet engine gives them. */
export type Worked = ReadonlyMap<string, ReadonlyMap<string, { readonly value?: GuestValue; readonly error?: string }>>;

export interface Driven {
    /** Each driven shape's driven parts, by its id. */
    readonly drives: ReadonlyMap<string, Drive>;
    /** What is wrong with a driving shape's effects, by its id: an error, a value the part cannot take, a conflict. */
    readonly problems: ReadonlyMap<string, readonly string[]>;
}

/**
 * What every effect of `cards` (every shape of the workbook) drives now,
 * from their formulas as `worked` has them. A shape an effect names that
 * is not there any more, or a clock's running or a state's start over on a
 * shape of another kind, is a problem of the driving shape's.
 */
export const driveShapes = (cards: readonly Card[], worked: Worked): Driven => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    const problems = new Map<string, string[]>();
    const problem = (card: Card, text: string): void => {
        const list = problems.get(card.id) ?? [];
        if (!list.includes(text)) list.push(text);
        problems.set(card.id, list);
    };
    // Every value a part is driven to, with who drives it.
    const candidates = new Map<string, { target: string; item: EffectItem; drive: Drive; key: string; from: Card[] }[]>();
    for (const card of cards) {
        (card.effects ?? []).forEach((effect, index) => {
            if (effect.when.trim() === '') return;
            const target = byId.get(effect.target);
            if (!target) {
                problem(card, `Effect ${index + 1}: the shape it drives is gone`);
                return;
            }
            if (effect.item === 'running' && target.cell?.kind !== 'clock') {
                problem(card, `Effect ${index + 1}: ${target.name} is not a clock`);
                return;
            }
            if (effect.item === 'send' && target.cell?.kind !== 'serial') {
                problem(card, `Effect ${index + 1}: ${target.name} is not a serial port`);
                return;
            }
            if (effect.item === 'startOver' && target.cell?.kind !== 'state') {
                problem(card, `Effect ${index + 1}: ${target.name} is not a state`);
                return;
            }
            const result = worked.get(card.id)?.get(effectExtra(index));
            if (!result) return;
            if (result.error !== undefined) {
                problem(card, `Effect ${index + 1} (${EFFECT_ITEM_NAMES[effect.item]} of ${target.name}): ${result.error}`);
                return;
            }
            if (!result.value) return;
            const read = readDrive(effect.item, result.value);
            if (read === null) return;
            if ('problem' in read) {
                problem(card, `Effect ${index + 1} (${EFFECT_ITEM_NAMES[effect.item]} of ${target.name}): ${read.problem}`);
                return;
            }
            const slot = `${effect.target}\u0000${effect.item}`;
            const key = JSON.stringify(read);
            const list = candidates.get(slot) ?? [];
            const same = list.find((each) => each.key === key);
            if (same) same.from.push(card);
            else list.push({ target: effect.target, item: effect.item, drive: read, key, from: [card] });
            candidates.set(slot, list);
        });
    }
    const drives = new Map<string, Drive>();
    for (const list of candidates.values()) {
        const first = list[0]!;
        if (list.length > 1) {
            // Two values on one part: neither wins, and the part is left to its own setting.
            const name = byId.get(first.target)?.name ?? '';
            for (const each of list) {
                for (const card of each.from) {
                    const others = list.filter((other) => other !== each).flatMap((other) => other.from.map((from) => from.name));
                    problem(card, `${EFFECT_ITEM_NAMES[first.item]} of ${name} is driven to different values by ${[card.name, ...others].join(' and ')}: neither is used`);
                }
            }
            continue;
        }
        drives.set(first.target, { ...drives.get(first.target), ...first.drive });
    }
    return { drives, problems };
};

/** The edge-triggered parts. */
const EDGE_ITEMS = ['startOver', 'play'] as const;
export type EdgeItem = (typeof EDGE_ITEMS)[number];

/**
 * The edge-triggered parts that rose: each shape's Start over or Play
 * sound whose signal went up since `before` (the levels last worked out,
 * by shape and part; none yet, at a workbook's first working out, which
 * fires nothing): FALSE to TRUE, or a count to a greater one, as a
 * button's presses grow. NIL keeps the level it had, so TRUE, NIL, TRUE
 * fires once.
 */
export const risingEdges = (
    drives: ReadonlyMap<string, Drive>,
    before: ReadonlyMap<string, number> | null
): { fired: [id: string, item: EdgeItem][]; levels: Map<string, number> } => {
    const levels = new Map(before ?? []);
    const fired: [string, EdgeItem][] = [];
    for (const [id, drive] of drives) {
        for (const item of EDGE_ITEMS) {
            const level = drive[item];
            if (level === undefined) continue;
            const key = `${id}\u0000${item}`;
            const was = before?.get(key);
            if (was !== undefined && level > was) fired.push([id, item]);
            levels.set(key, level);
        }
    }
    return { fired, levels };
};

// ── A shape as driven ───────────────────────────────────────────────────────

/** A shape's look as its effects drive it: its own card if nothing drives it. */
export const drivenCard = (card: Card, drive: Drive | undefined, imageOf: (name: string) => Card['image'] | null): Card => {
    if (!drive) return card;
    const style = {
        ...card.style,
        ...(drive.fill !== undefined ? { fill: drive.fill } : {}),
        ...(drive.line !== undefined ? { line: drive.line } : {}),
        ...(drive.lineWidth !== undefined ? { lineWidth: drive.lineWidth } : {}),
        ...(drive.textColor !== undefined ? { textColor: drive.textColor } : {}),
        ...(drive.textSize !== undefined ? { textSize: drive.textSize } : {}),
        ...(drive.font !== undefined ? { font: drive.font } : {})
    };
    const shown: Card = {
        ...card,
        x: drive.x ?? card.x,
        y: drive.y ?? card.y,
        columns: drive.columns ?? card.columns,
        rows: drive.rows ?? card.rows,
        corners: drive.corners ?? card.corners,
        align: drive.across !== undefined ? { across: drive.across, down: drive.down ?? 'middle' } : card.align,
        style
    };
    // An outline driven is a stock one, in place of a form of the shape's own.
    if (drive.corners !== undefined) delete shown.path;
    if (drive.image !== undefined) {
        const image = drive.image === '' ? null : imageOf(drive.image);
        if (image) shown.image = { ...image, fit: card.image?.fit ?? image.fit };
        else delete shown.image;
    }
    return shown;
};

/**
 * The order shapes stand in, back to front, as their In front effects
 * drive them: those driven TRUE in front of all, those driven FALSE behind
 * all, each group in the sheet's order.
 */
export const drivenOrder = <T extends { readonly id: string }>(cards: readonly T[], drives: ReadonlyMap<string, Drive>): T[] => {
    const at = (card: T): number => {
        const front = drives.get(card.id)?.front;
        return front === true ? 2 : front === false ? 0 : 1;
    };
    return [...cards].sort((a, b) => at(a) - at(b));
};

// ── Saving ──────────────────────────────────────────────────────────────────

/** An effect as the workbook saves it: the shape it drives by name, since ids are not kept. */
export interface SavedEffect {
    readonly target: string;
    readonly item: EffectItem;
    readonly when: string;
}

export const saveEffects = (effects: readonly Effect[] | undefined, nameOf: (id: string) => string | undefined): SavedEffect[] | undefined => {
    const saved = (effects ?? []).flatMap((effect) => {
        const target = nameOf(effect.target);
        return target === undefined ? [] : [{ target, item: effect.item, when: effect.when }];
    });
    return saved.length > 0 ? saved : undefined;
};

/** Saved effects read back as untrusted: each well-formed one kept, its shape found by name in `idOf`. */
export const readEffects = (value: unknown, idOf: (name: string) => string | undefined): Effect[] => {
    if (!Array.isArray(value)) return [];
    return value.flatMap((each: unknown) => {
        if (each === null || typeof each !== 'object') return [];
        const { target, item, when } = each as Record<string, unknown>;
        if (typeof target !== 'string' || typeof when !== 'string') return [];
        if (!(EFFECT_ITEMS as readonly unknown[]).includes(item)) return [];
        const id = idOf(target);
        return id === undefined ? [] : [{ target: id, item: item as EffectItem, when }];
    });
};
