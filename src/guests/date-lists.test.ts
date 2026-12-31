// Dates and times given a List answer a List, value by value, as EARLIER
// does, in every language alike (src/rikyu-builder/SPECIFICATION.md): the
// List's answer is each element's own answer, an element refused refuses the
// List as it would be refused alone, and Ajisai, Lua and Scheme agree.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import { isGuestError, type GuestLanguage, type GuestValue } from '../rikyu-builder/guest-language';
import { squareValue } from '../rikyu-builder/table-values';
import { zoneValue } from '../rikyu-builder/time-values';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { loadSchemeGuest } from './scheme/scheme-guest';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

type Language = 'Ajisai' | 'Lua' | 'Scheme';
const LANGUAGES: readonly Language[] = ['Ajisai', 'Lua', 'Scheme'];
let guests: Record<Language, GuestLanguage>;
beforeAll(async () => {
    guests = {
        Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter),
        Lua: await loadLuaGuest(),
        Scheme: await loadSchemeGuest()
    };
}, 60_000);

/** A call of a common function, written in each language. */
const call = (language: Language, word: string, ...args: string[]): string => {
    if (language === 'Ajisai') return `${args.join(' ')} ${word}`;
    if (language === 'Lua') return `${word.toLowerCase().replaceAll('-', '_')}(${args.join(', ')})`;
    return `(${word.toLowerCase()} ${args.join(' ')})`;
};
/** Each element of `list` given to the word alone, written in each language. */
const eachCall = (language: Language, word: string, list: string, rest: string[], listFirst = true): string => {
    if (language === 'Ajisai') {
        const block = listFirst ? `[ ${[...rest, word].join(' ')} ]` : `[ ${rest.join(' ')} SWAP ${word} ]`;
        return `${list} ${block} MAP`;
    }
    if (language === 'Lua') {
        const fn = word.toLowerCase().replaceAll('-', '_');
        const args = listFirst ? ['x', ...rest] : [...rest, 'x'];
        return `(function() local out = {} for i = 1, #${list} do local x = ${list}[i] out[i] = ${fn}(${args.join(', ')}) end return out end)()`;
    }
    const args = listFirst ? ['x', ...rest] : [...rest, 'x'];
    return `(map (lambda (x) (${word.toLowerCase()} ${args.join(' ')})) ${list})`;
};

const plain = (value: GuestValue | { error: string }): unknown =>
    JSON.parse(JSON.stringify(value, (key, item: unknown) => (key === 'own' || key === 'exact' ? undefined : item)));
const run = (language: Language, formula: string, values: Record<string, GuestValue>): unknown =>
    plain(guests[language].evaluate(formula, values));
const list = (...texts: string[]): GuestValue => ({ t: 'list', items: texts.map(squareValue) });
const at = (amount: number, kind: string): GuestValue =>
    ({ t: 'record', entries: [[{ t: 'str', v: kind }, { t: 'num', n: String(amount), d: '1' }]] });

const VALUES: Record<string, GuestValue> = {
    dates: list('2027-01-04', '2028-02-29', '1969-12-31', '2027-12-31'),
    datetimes: list('2027-01-04 12:30', '2028-02-29T23:59:59', '1970-01-01 00:00'),
    stamps: list('2027-01-04T03:30:00Z', '1970-01-01T00:00:00Z'),
    times: list('12:30', '23:59:59', '00:00'),
    texts: { t: 'list', items: ['2027-01-04', ' 2028-02-29 ', '2027-01-04 12:30', '12:30'].map((v) => ({ t: 'str', v })) },
    badTexts: { t: 'list', items: ['2027-01-04', '2027-02-29'].map((v) => ({ t: 'str', v })) },
    mixed: list('2027-01-04', '2027-01-04 12:30'),
    counts: { t: 'list', items: [1, -3, 40, 0].map((n) => ({ t: 'num', n: String(n), d: '1' })) },
    halves: { t: 'list', items: [{ t: 'num', n: '1', d: '2' }] },
    half: { t: 'num', n: '1', d: '2' },
    empty: { t: 'list', items: [] },
    day: squareValue('2027-03-01'),
    moment: squareValue('2027-03-01 08:00'),
    later: at(1_800_000_000, 'timestamp'),
    tokyo: zoneValue('Asia/Tokyo')!
};

/** One-value words, each over the Lists it reads value by value. */
const ONE: readonly [string, readonly string[]][] = [
    ['AS-DATE', ['dates', 'datetimes', 'texts', 'badTexts', 'stamps', 'empty']],
    ['AS-TIME', ['times', 'datetimes', 'texts', 'empty']],
    ['AS-DATETIME', ['dates', 'datetimes', 'texts', 'empty']],
    ['TIME-PARTS', ['dates', 'times', 'datetimes', 'stamps']],
    ['DATE-TEXT', ['dates', 'datetimes', 'stamps', 'times', 'mixed', 'empty']],
    ['DAY-OF-WEEK', ['dates', 'datetimes', 'mixed', 'stamps', 'empty']]
];
/** Two-value words, a List against one value. */
const TWO: readonly [string, string, readonly string[]][] = [
    ['ADD-DAYS', 'dates', ['7', 'counts', 'half']],
    ['ADD-DAYS', 'datetimes', ['7']],
    ['ADD-DAYS', 'stamps', ['7']],
    ['ADD-SECONDS', 'datetimes', ['90', 'counts']],
    ['ADD-SECONDS', 'times', ['90']],
    ['ADD-MONTHS', 'dates', ['1', 'counts']],
    ['DAYS-BETWEEN', 'dates', ['day', 'moment']],
    ['SECONDS-BETWEEN', 'datetimes', ['moment', 'day']],
    ['EARLIER', 'dates', ['day', 'moment']],
    ['TO-TIMESTAMP', 'datetimes', ['tokyo']],
    ['TO-DATETIME', 'stamps', ['tokyo']]
];
const fit = (word: string, other: string): boolean => !(other === 'counts' && word !== 'ADD-DAYS' && word !== 'ADD-SECONDS' && word !== 'ADD-MONTHS');

describe('a List given where one value is taken', () => {
    for (const language of LANGUAGES) {
        it(`answers each element's own answer, in ${language}`, () => {
            for (const [word, lists] of ONE) {
                for (const name of lists) {
                    const whole = run(language, call(language, word, name), VALUES);
                    const each = run(language, eachCall(language, word, name, []), VALUES);
                    expect(whole, `${word} ${name}`).toEqual(each);
                }
            }
            for (const [word, name, others] of TWO) {
                for (const other of others) {
                    if (!fit(word, other) || other === 'counts' || VALUES[other]?.t === 'list') continue;
                    expect(run(language, call(language, word, name, other), VALUES), `${word} ${name} ${other}`)
                        .toEqual(run(language, eachCall(language, word, name, [other]), VALUES));
                    if (word === 'TO-TIMESTAMP' || word === 'TO-DATETIME') continue;
                    expect(run(language, call(language, word, other, name), VALUES), `${word} ${other} ${name}`)
                        .toEqual(run(language, eachCall(language, word, name, [other], false), VALUES));
                }
            }
        });
    }

    it('answers alike in Ajisai, Lua and Scheme', () => {
        const formulas: [string, string[]][] = [
            ...ONE.flatMap(([word, lists]) => lists.map((name): [string, string[]] => [word, [name]])),
            ...TWO.flatMap(([word, name, others]) => others.map((other): [string, string[]] => [word, [name, other]])),
            ['ADD-DAYS', ['dates', 'counts']],
            ['DAYS-BETWEEN', ['dates', 'dates']],
            ['EARLIER', ['day', 'dates']]
        ];
        for (const [word, args] of formulas) {
            const answers = LANGUAGES.map((language) => run(language, call(language, word, ...args), VALUES));
            const shown = answers.map((answer) => (isGuestError(answer as GuestValue) ? 'error' : answer));
            expect(shown[1], `${word} ${args.join(' ')} in Lua`).toEqual(shown[0]);
            expect(shown[2], `${word} ${args.join(' ')} in Scheme`).toEqual(shown[0]);
        }
    });

    it('keeps a List of numbers as one value\'s parts, and [ date time ] as a join', () => {
        expect(run('Ajisai', '[ 2027 1 4 ] AS-DATE', {})).toEqual(plain(at(20822, 'date')));
        expect(run('Lua', 'as_date({ 2027, 1, 4 })', {})).toEqual(plain(at(20822, 'date')));
        expect(run('Scheme', '(as-date (list 2027 1 4))', {})).toEqual(plain(at(20822, 'date')));
        const join = plain(at(20822 * 86400 + 45000, 'datetime'));
        expect(run('Ajisai', "'2027-01-04' AS-DATE '12:30' AS-TIME 2 COLLECT AS-DATETIME", {})).toEqual(join);
        expect(run('Lua', "as_datetime({ as_date('2027-01-04'), as_time('12:30') })", {})).toEqual(join);
        expect(run('Scheme', '(as-datetime (list (as-date "2027-01-04") (as-time "12:30")))', {})).toEqual(join);
    });

    it('refuses Lists of two lengths, saying so', () => {
        for (const language of LANGUAGES) {
            const answer = run(language, call(language, 'ADD-DAYS', 'dates', 'halves'), VALUES) as { error?: string };
            expect(answer.error, language).toMatch(/same length/u);
        }
    });

    it('gives NIL for NIL, in Ajisai and Scheme (a Lua list holds no nil)', () => {
        const holes: GuestValue = { t: 'list', items: [squareValue('2027-01-04'), { t: 'nil' }, squareValue('2027-01-05')] };
        for (const word of ['DAY-OF-WEEK', 'DATE-TEXT', 'AS-DATE', 'AS-DATETIME']) {
            expect(run('Ajisai', `holes ${word}`, { holes })).toEqual(run('Ajisai', `holes [ ${word} ] MAP`, { holes }));
            expect(run('Scheme', `(${word.toLowerCase()} holes)`, { holes })).toEqual(run('Ajisai', `holes ${word}`, { holes }));
        }
        expect(run('Ajisai', 'holes 7 ADD-DAYS', { holes })).toEqual(run('Ajisai', 'holes [ 7 ADD-DAYS ] MAP', { holes }));
        expect(run('Ajisai', 'holes day DAYS-BETWEEN', { holes, day: VALUES.day! })).toEqual(run('Ajisai', 'holes [ day DAYS-BETWEEN ] MAP', { holes, day: VALUES.day! }));
    });

    it('writes a List of numbers with NUMBER-TEXT and sorts a date column alike', () => {
        const amounts: GuestValue = { t: 'list', items: [['12762419', '10'], ['-3', '1'], ['0', '1'], ['1', '3'], ['-1', '2'], ['999999', '1']].map(([n, d]) => ({ t: 'num', n: n!, d: d! })) };
        for (const places of ['0', '2', '7']) {
            const ajisai = run('Ajisai', `amounts ${places} NUMBER-TEXT`, { amounts });
            expect(ajisai).toEqual(run('Ajisai', `amounts [ ${places} NUMBER-TEXT ] MAP`, { amounts }));
            expect(run('Lua', `number_text(amounts, ${places})`, { amounts })).toEqual(ajisai);
            expect(run('Scheme', `(number-text amounts ${places})`, { amounts })).toEqual(ajisai);
        }
        const sorted = run('Ajisai', 'dates SORT-DATES', VALUES);
        expect(run('Lua', 'sort_dates(dates)', VALUES)).toEqual(sorted);
        expect(run('Scheme', '(sort-dates dates)', VALUES)).toEqual(sorted);
    });
});
