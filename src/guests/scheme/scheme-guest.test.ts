// Scheme as a guest: the four calls, answered by Chibi-Scheme (WebAssembly),
// and a workbook of Scheme formulas worked out by the same engine Ajisai's
// and Lua's are.

import { beforeAll, describe, expect, it } from 'vitest';
import type { GuestLanguage, GuestValue } from '../../rikyu-builder/guest-language';
import { evaluateShapes, isPlainText, SheetEngine, type EngineShape } from '../../rikyu-builder/sheet-engine';
import { showValue } from '../../rikyu-builder/value-display';
import { zoneValue } from '../../rikyu-builder/time-values';
import { readDrawing } from '../../rikyu-builder/draw-items';
import { HAND_OVER_LIMIT, loadSchemeGuest, PIECE_BYTES, pieces, schemeGuestOf, schemeLiteral, stringLiteral, type SchemeEngine } from './scheme-guest';
import { schemeDefinitions } from './scheme-lexer';

let scheme: GuestLanguage;
beforeAll(async () => {
    scheme = await loadSchemeGuest();
});

const value = (text: string, values: Record<string, GuestValue> = {}): GuestValue | { error: string } => scheme.evaluate(text, values);
const shown = (text: string, values: Record<string, GuestValue> = {}): string => {
    const result = value(text, values);
    return 'error' in result ? `error: ${result.error}` : showValue(result, { notation: scheme.notation });
};
const num = (n: string, d = '1'): GuestValue => ({ t: 'num', n, d });
const str = (v: string): GuestValue => ({ t: 'str', v });

describe('reading a Scheme formula', () => {
    it('names the variables it refers to, not strings, quoted data, comments or what it binds', () => {
        expect(scheme.read('(* price qty) ; total\n"tax" \'(rate) Sheet1.cost')).toEqual({ names: ['*', 'price', 'qty', 'Sheet1.cost'], plain: false });
        expect(scheme.read('(let ((x price) (y x)) (+ x y))')).toEqual({ names: ['price', 'x', '+'], bound: ['x', 'y'], plain: false });
        expect(scheme.read('(define (twice n) (* n 2)) (twice total)')).toMatchObject({ names: ['*', 'total'], bound: ['twice', 'n'] });
        expect(scheme.read('(let loop ((i 0)) (if (< i n) (loop (+ i 1)) i))')).toMatchObject({ names: ['<', 'n', '+'] });
        expect(scheme.read('`(1 ,a ,@(list b) c)')).toMatchObject({ names: ['a', 'list', 'b'] });
        expect(scheme.read('(cond ((> a 0) => abs) (else b))')).toMatchObject({ names: ['>', 'a', 'abs', 'b'] });
        expect(scheme.read('(case k ((x y) 1) (else z))')).toMatchObject({ names: ['k', 'z'] });
        expect(scheme.read('(do ((i 0 (+ i 1))) ((= i n) acc) (set! acc i))')).toMatchObject({ names: ['+', '=', 'n', 'acc'] });
        expect(scheme.read('(guard (e (#t fallback)) (car e2))')).toMatchObject({ names: ['fallback', 'car', 'e2'] });
    });

    it('tells a shape from a binding of the same name in another case', () => {
        expect(scheme.read('(let ((g G)) g)')).toMatchObject({ names: ['G'], bound: ['g'] });
        expect(scheme.rename('(let ((g G)) g)', new Map([['G', 'Game']]))).toBe('(let ((g Game)) g)');
    });

    it('takes plain words for text, and says why it cannot read what is not Scheme', () => {
        expect(scheme.read('Unit cost')).toMatchObject({ plain: true });
        expect(scheme.read('price')).toMatchObject({ names: ['price'], plain: true });
        expect(scheme.read('(* price')).toMatchObject({ error: expect.stringMatching(/./u) });
        expect(isPlainText('Unit cost', new Set(), scheme)).toBe(true);
        expect(isPlainText('(* price 2)', new Set(['PRICE']), scheme)).toBe(false);
        expect(isPlainText('(* price', new Set(['PRICE']), scheme)).toBe(false);
        for (const words of ['株式会社山田', '東京都港区1-2-3', 'みずほ銀行 本店 (普) 1234567']) expect(scheme.read(words)).toMatchObject({ plain: true });
        expect(scheme.read('(string-append "山田" "様")')).toMatchObject({ plain: false });
    });
});

describe('working a Scheme formula out', () => {
    it('keeps exact numbers exact, inexact ones as floats, and uses the values it is given', () => {
        expect(value('(* 6 7)')).toEqual(num('42'));
        expect(value('(/ 1 3)')).toEqual(num('1', '3'));
        expect(value('(+ 1/3 1/6)')).toEqual(num('1', '2'));
        expect(value('(expt 2 100)')).toEqual(num('1267650600228229401496703205376'));
        expect(value('(+ .1 .2)')).toEqual({ t: 'float', v: 0.30000000000000004 });
        expect(value('(* price qty)', { price: num('120'), qty: num('1', '3') })).toEqual(num('40'));
        expect(value('(+ Sheet1.price 1)', { 'Sheet1.price': num('120') })).toEqual(num('121'));
        expect(value('(/ 1. 0.)')).toEqual({ t: 'float', v: Infinity });
        expect(value('(string-append name "!")', { name: str('紫陽花 "x"\n') })).toEqual(str('紫陽花 "x"\n!'));
        expect(value('(define x 2) (* x price)', { price: num('21') })).toEqual(num('42'));
    });

    it('gives lists and vectors as Lists, Records with their keys in order, symbols as text', () => {
        expect(value('(list 1 "a" #t nil)')).toEqual({ t: 'list', items: [num('1'), str('a'), { t: 'bool', v: true }, { t: 'nil' }] });
        expect(value('(vector 1 (vector 2))')).toEqual({ t: 'list', items: [num('1'), { t: 'list', items: [num('2')] }] });
        expect(value("(record 'b 2 'a 1 3 \"x\")")).toEqual({ t: 'record', entries: [[str('b'), num('2')], [str('a'), num('1')], [num('3'), str('x')]] });
        expect(value("'blue-3")).toEqual(str('blue-3'));
        expect(shown('(list 1 2)')).toBe('(list 1 2)');
        expect(shown("(record 'b \"x\" 'a 1)")).toBe("(record 'b \"x\" 'a 1)");
        expect(shown('nil')).toBe('nil');
        expect(shown('(if #f #f)')).toBe('nil');
    });

    it('reads a Record by its keys, a symbol and a string being one key', () => {
        const r: GuestValue = { t: 'record', entries: [[str('name'), str('tea')], [str('price'), num('120')]] };
        expect(shown("(record-ref r 'price)", { r })).toBe('120');
        expect(shown('(record-ref r "name")', { r })).toBe('tea');
        expect(shown("(record-ref r 'none)", { r })).toBe('nil');
        expect(shown("(record-keys (record-set r 'qty 3))", { r })).toBe('(list "name" "price" "qty")');
    });

    it('replaces only the value of the key it is given, keeping the keys in order (K-01)', () => {
        expect(shown("(record-set (record 'a 1 'b 2) 'a 9)")).toBe("(record 'a 9 'b 2)");
        expect(shown("(record 'a 1 'b 2 'a 9)")).toBe("(record 'a 9 'b 2)");
        expect(shown("(alist->record (list (cons 'a 1) (cons 'b 2) (cons 'a 9)))")).toBe("(record 'a 9 'b 2)");
        const keys = ['a', 'b', 'c', 'd'];
        for (let size = 2; size <= 4; size += 1) {
            const made = `(record ${keys.slice(0, size).map((k, i) => `'${k} ${i + 1}`).join(' ')})`;
            keys.slice(0, size).forEach((key, at) => {
                const expected = `(record ${keys.slice(0, size).map((k, i) => `'${k} ${i === at ? 9 : i + 1}`).join(' ')})`;
                expect(shown(`(record-set ${made} '${key} 9)`)).toBe(expected);
            });
        }
    });

    it('refuses more than one value, a procedure and a runaway loop, and has nothing it was not given', () => {
        expect(shown('(values 1 2)')).toBe('error: A shape holds one value; this formula gives 2');
        expect(shown('(lambda (x) x)')).toMatch(/^error: a shape holds a value, not a procedure/u);
        expect(shown('(let loop () (loop))')).toBe('error: This formula ran too long (more than 100000000 steps)');
        expect(shown('(guard (e (#t 0)) (let loop () (loop)))')).toBe('error: This formula ran too long (more than 100000000 steps)');
        expect(shown('(let f ((n 10000000)) (if (= n 0) 0 (+ 1 (f (- n 1)))))')).toMatch(/^error: This formula calls itself too deeply/u);
        expect(shown('(make-vector 100000000 0)')).toMatch(/more than 16777216 elements/u);
        expect(shown('(display 1)')).toMatch(/^error: display is not available in Rikyu Builder: /u);
        expect(shown('(open-input-file "x")')).toMatch(/^error: open-input-file is not available/u);
        expect(shown('(no-such-thing 1)')).toBe('error: no-such-thing is not defined: no shape, shared code or Scheme procedure has that name');
        expect(shown('(car 1)')).toBe('error: car: not a pair: 1');
        expect(shown('(error "bad price" 1 "x")')).toBe('error: bad price: 1 "x"');
        expect(shown('(random)')).toMatch(/^error: random is available only in a state's Next value/u);
        // A state's Next value is given random numbers: random draws from them, the same each time.
        const queue = [0.5, 0.999];
        expect(scheme.evaluate('(let* ((a (random)) (b (random 6))) (list a b))', {}, () => queue.shift()!)).toEqual({ t: 'list', items: [{ t: 'float', v: 0.5 }, num('5')] });
    });

    it('keeps each formula apart from every other: what Scheme defines cannot be changed', () => {
        expect(shown('(set! car 1)')).toBe("error: car is Scheme's own and cannot be set!: define a name of your own instead");
        expect(shown('(define (f) (set! map 1)) 2')).toMatch(/^error: map is Scheme's own/u);
        expect(shown('(define car 1) car')).toBe('1');
        expect(shown('(car (list 7))')).toBe('7');
    });

    it('hands a value back as the same value', () => {
        for (const given of [
            num('-9223372036854775808'),
            num('12345678901234567890123', '7'),
            { t: 'float', v: 0.1 },
            { t: 'float', v: -Infinity },
            str('tab\there'),
            str('白のキング♔'),
            { t: 'list', items: [num('1'), { t: 'nil' }] },
            { t: 'record', entries: [[str('k'), { t: 'bool', v: false }]] }
        ] as GuestValue[]) expect(value('x', { x: given })).toEqual(given);
        expect(schemeLiteral(num('1', '3'))).toBe('1/3');
        expect(schemeLiteral(num('1', '0'))).toBe('+inf.0');
        // Japanese is written as itself, never escaped; a control character is.
        expect(schemeLiteral(str('白\n'))).toBe('"白\\xa;"');
    });
});

describe('large values, formulas and shared code (K-02)', () => {
    const ints = (n: number): GuestValue => ({ t: 'list', items: Array.from({ length: n }, (_, i) => num(String(i))) });

    it('cuts long text into pieces that each fit one call, never inside a character', () => {
        const text = `${'紫陽花"\\\n'.repeat(3000)}😀`;
        const parts = pieces(text);
        expect(parts.length).toBeGreaterThan(1);
        expect(parts.join('')).toBe(text);
        for (const part of parts) expect(new TextEncoder().encode(stringLiteral(part)).length).toBeLessThanOrEqual(PIECE_BYTES);
        expect(pieces('(+ 1 2)')).toEqual(['(+ 1 2)']);
    });

    it('takes a List of 30,000 numbers and a 100 KB string, and works on afterwards', () => {
        expect(value('(fold + 0 big)', { big: ints(30_000) })).toEqual(num('449985000'));
        const long = '紫陽花の"庭"\\と\n'.repeat(10_000);
        expect(value('s', { s: str(long) })).toEqual(str(long));
        expect(value('(string-length s)', { s: str(long) })).toEqual(num(String([...long].length)));
        expect(value('(+ 1 2)')).toEqual(num('3'));
    });

    it('works 100,000 numbers out, refuses more than it can hand over as that formula\'s error, and works on afterwards', () => {
        expect(value('(fold + 0 big)', { big: ints(100_000) })).toEqual(num('4999950000'));
        expect(value('(+ 1 2)')).toEqual(num('3'));
        const huge = value('(fold + 0 big)', { big: ints(200_000) });
        expect(huge).toMatchObject({ error: expect.stringContaining(`too large to hand to Scheme`) });
        expect((huge as { error: string }).error).toContain(`at most ${HAND_OVER_LIMIT.toLocaleString('en')}`);
        expect(value('(+ 1 2)')).toEqual(num('3'));
    }, 30_000);

    it('reads a formula and shared code longer than one call', () => {
        const formula = `(+ ${'1 '.repeat(10_000)})`;
        expect(scheme.read(formula)).toMatchObject({ plain: false });
        expect(value(formula)).toEqual(num('10000'));
        const code = `${';; '.padEnd(20_000, 'x')}\n(define (twice n) (* n 2))`;
        expect(scheme.setLibrary!(code)).toBeNull();
        expect(value('(twice 21)')).toEqual(num('42'));
        expect(scheme.setLibrary!('')).toBeNull();
        expect(value('(+ 1 2)')).toEqual(num('3'));
    });

    it('starts a fresh engine when the engine stops, and sets the shared code on it again', async () => {
        const calls: string[] = [];
        let broken = false;
        let restarted!: () => void;
        const restarting = new Promise<void>((resolve) => { restarted = resolve; });
        const engine: SchemeEngine = {
            run: (code) => {
                calls.push(code);
                if (broken) throw new Error('memory access out of bounds');
                if (code === '(rikyu-words)') return '';
                return code.startsWith('(rikyu-run') ? '{"t":"num","n":"3","d":"1"}' : '';
            },
            setRandom: () => undefined,
            restart: async () => {
                broken = false;
                restarted();
                await Promise.resolve();
            }
        };
        const guest = schemeGuestOf(engine);
        expect(guest.setLibrary!('(define x 1)')).toBeNull();
        broken = true;
        expect(guest.evaluate('(+ 1 2)', {})).toMatchObject({ error: expect.stringMatching(/^The Scheme engine stopped \(memory access out of bounds\) and is starting again/u) });
        // While it starts, a formula is told so, and the stopped engine is not called.
        const before = calls.length;
        expect(guest.evaluate('(+ 1 2)', {})).toMatchObject({ error: expect.stringMatching(/is starting again/u) });
        expect(calls.length).toBe(before);
        await restarting;
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(calls.at(-1)).toBe('(rikyu-set-library "(define x 1)")');
        expect(guest.evaluate('(+ 1 2)', {})).toEqual(num('3'));
        // Without a way to start again, it says to reload the page.
        const lasting = schemeGuestOf({ run: (code) => { if (code === '(rikyu-words)') return ''; throw new Error('boom'); }, setRandom: () => undefined });
        expect(lasting.evaluate('1', {})).toMatchObject({ error: expect.stringMatching(/reload the page/u) });
    });
});

describe('formulas that used to hold the engine for seconds (K-04)', () => {
    const timed = (text: string): { result: GuestValue | { error: string }; ms: number } => {
        const start = performance.now();
        const result = value(text);
        return { result, ms: performance.now() - start };
    };

    it('writes a long List, and applies + and * to a long List, within a second', () => {
        const listed = timed('(iota 30000)');
        expect(listed.result).toMatchObject({ t: 'list' });
        expect((listed.result as unknown as { items: unknown[] }).items).toHaveLength(30_000);
        expect(listed.ms).toBeLessThan(3000);
        const summed = timed('(apply + (iota 50000))');
        expect(summed.result).toEqual(num('1249975000'));
        expect(summed.ms).toBeLessThan(1000);
    });

    it('applies as Scheme does', () => {
        expect(value("(apply + '())")).toEqual(num('0'));
        expect(value("(apply * '())")).toEqual(num('1'));
        expect(value("(apply + 1 2 '(3 4))")).toEqual(num('10'));
        expect(value("(apply * 1 2 '(3 4))")).toEqual(num('24'));
        expect(value("(apply max '(1 5 2))")).toEqual(num('5'));
        expect(value("(apply list 1 '(2))")).toEqual({ t: 'list', items: [num('1'), num('2')] });
        expect(value("(apply + '(1.5 2))")).toEqual({ t: 'float', v: 3.5 });
        expect(shown("(apply + 1 'x)")).toMatch(/^error: apply: /u);
        expect(shown("(apply + '(1 \"a\"))")).toMatch(/^error: /u);
    });

    it('refuses an exact power of more than 100,000 bits at once, and gives every other as before', () => {
        const huge = timed('(expt 3 1000000)');
        expect(huge.result).toMatchObject({ error: expect.stringMatching(/^expt: an exact result of more than 100000 bits/u) });
        expect(huge.ms).toBeLessThan(1000);
        expect(shown('(expt 2 100001)')).toMatch(/more than 100000 bits/u);
        expect(shown('(expt 1/2 100001)')).toMatch(/more than 100000 bits/u);
        expect(value('(expt 2 100)')).toEqual(num('1267650600228229401496703205376'));
        expect(value('(expt 3/2 5)')).toEqual(num('243', '32'));
        expect(value('(expt 2 1/12)')).toEqual({ t: 'float', v: 2 ** (1 / 12) });
        expect(value('(expt 2 -3)')).toEqual(num('1', '8'));
        expect(value('(expt 1 100000000000)')).toEqual(num('1'));
        expect(value('(expt 0 5)')).toEqual(num('0'));
        expect(value('(expt 2.5 2)')).toEqual({ t: 'float', v: 6.25 });
        expect(value('(string-length (number->string (expt 2 100000)))')).toEqual(num('30103'));
    });

    it('adds fractions of thousands of digits at once, and stops arithmetic on long numbers that runs on (R-1)', () => {
        const sum = (n: number): string => `(let* ((a (/ (+ (expt 7 ${n}) 1) (expt 3 ${n}))) (b (/ (+ (expt 11 ${n}) 1) (expt 5 ${n})))) (string-length (number->string (denominator (+ a b)))))`;
        const quick = timed(sum(8000));
        expect(quick.result).toEqual(num('9409'));
        expect(quick.ms).toBeLessThan(1000);
        // A fraction squared again and again doubles its digits each time: stopped, saying why.
        const runaway = timed('(let loop ((i 0) (x 1/3)) (if (= i 60) (denominator x) (loop (+ i 1) (+ (* x x) 1/7))))');
        expect(runaway.result).toMatchObject({ error: expect.stringMatching(/^This formula did too much arithmetic on long numbers/u) });
        expect(runaway.ms).toBeLessThan(1000);
        // The same sum of 5,000 unit fractions as Ajisai's, and the count starts afresh for each formula.
        expect(value('(let loop ((i 1) (s 0)) (if (> i 5000) (string-length (number->string (denominator s))) (loop (+ i 1) (+ s (/ 1 i)))))')).toEqual(num('2165'));
        expect(value('(+ 1/6 1/10)')).toEqual(num('4', '15'));
        expect(value('(- 1/6 1/6)')).toEqual(num('0'));
        expect(value('(* 4/9 -3/8)')).toEqual(num('-1', '6'));
        expect(value('(/ 4/9 -2/3)')).toEqual(num('-2', '3'));
        expect(value('(+ 1/2 1/2)')).toEqual(num('1'));
        expect(value('(quotient (expt 10 100) (+ (expt 10 50) 7))')).toEqual(num('99999999999999999999999999999999999999999999999993'));
        expect(value('(gcd (* (expt 2 200) 15) (* (expt 2 150) 21))')).toEqual(num(String(3n * 2n ** 150n)));
        expect(shown('(/ 1/2 0)')).toMatch(/^error: /u);
    });

    it('still stops a loop that never ends at the step limit', () => {
        expect(shown('(let loop () (loop))')).toBe('error: This formula ran too long (more than 100000000 steps)');
    });
});

describe('renaming and reserved names', () => {
    it('rewrites only the references named: never a string, quoted data or a binding', () => {
        expect(scheme.rename('(+ price (* 2 Sheet1.price) Sheet2.price "price" \'price)', new Map([['PRICE', 'cost'], ['SHEET1.PRICE', 'Sheet1.cost']]))).toBe(
            '(+ cost (* 2 Sheet1.cost) Sheet2.price "price" \'price)'
        );
        expect(scheme.rename('(let ((price 1)) price)', new Map([['PRICE', 'cost']]))).toBe('(let ((price 1)) price)');
    });

    it('keeps keywords, procedures and the common functions', () => {
        for (const name of ['lambda', 'define', 'car', 'List', 'fold', 'sort', 'record', 'nil', 'cell', 'number-text', 'else']) expect(scheme.reserved(name)).toBe(true);
        for (const name of ['price', 'total', 'date', 'display', 'qty']) expect(scheme.reserved(name)).toBe(false);
        expect(scheme.words!()).toEqual(expect.arrayContaining(['map', 'record-ref', 'as-date', 'lambda']));
    });
});

describe('a Scheme workbook', () => {
    it('is worked out by the same engine', () => {
        let id = 0;
        const shape = (name: string, text: string): EngineShape => ({ id: `s${(id += 1)}`, name, sheet: 'Sheet1', cell: { kind: 'formula', text } });
        const shapes = [shape('price', '120'), shape('qty', '3'), shape('total', '(* price qty 11/10)'), shape('loop', '(+ loop 1)')];
        const results = evaluateShapes(shapes, scheme);
        expect(showValue(results.get('s3')!.value!)).toBe('396');
        expect(results.get('s4')?.error).toBe('Circular reference');
    });

    it('reads another sheet through its name, an empty shape there being nil', () => {
        const at = (id: string, name: string, sheet: string, text: string | null): EngineShape =>
            ({ id, name, sheet, cell: text === null ? null : { kind: 'formula', text } });
        const result = evaluateShapes([at('p', 'price', 'Sheet2', null), at('t', 'total', 'Sheet1', '(coalesce Sheet2.price 100)')], scheme).get('t')!;
        expect(showValue(result.value!)).toBe('100');
    });

    it('works a state out from its Next value', () => {
        const state: EngineShape = { id: 'g', name: 'G', sheet: 'Sheet1', cell: { kind: 'state', text: "(record 'n 5)" }, extras: [['next', "(record 'n (+ (record-ref G 'n) 1))"]] };
        const { extras } = new SheetEngine(scheme).update([state], {}, new Set(['g']));
        expect(extras.get('g')!.get('next')!.value).toMatchObject({ t: 'record', entries: [[str('n'), num('6')]] });
    });

    it('lets a Next value call random and read RANDOM, telling the two apart by case (R-3)', () => {
        const button: EngineShape = { id: 'b', name: 'b', sheet: 'Sheet1', cell: { kind: 'button', text: '', presses: 1 } };
        const next = (text: string): GuestValue | undefined => {
            const state: EngineShape = { id: 's', name: 's', sheet: 'Sheet1', cell: { kind: 'state', text: '0' }, seed: 7, extras: [['next', text]] };
            const result = new SheetEngine(scheme).update([button, state], { TRIGGER: num('0') }, new Set(['s'])).extras.get('s')!.get('next')!;
            expect(result.error).toBeUndefined();
            return result.value;
        };
        const drawn = next('(begin b (random))');
        expect(drawn).toMatchObject({ t: 'float' });
        expect((drawn as { v: number }).v).toBeGreaterThanOrEqual(0);
        expect((drawn as { v: number }).v).toBeLessThan(1);
        const die = next('(begin b (random 6))') as { t: string; n: string; d: string };
        expect(die).toMatchObject({ t: 'num', d: '1' });
        expect(Number(die.n)).toBeGreaterThanOrEqual(0);
        expect(Number(die.n)).toBeLessThanOrEqual(6);
        expect(next('(begin b RANDOM)')).toMatchObject({ t: 'num' });
        // random is Scheme's own, and the workbook's RANDOM is only RANDOM spelled so.
        expect(scheme.evaluate('(begin b (random))', { b: num('1') })).toMatchObject({ error: expect.stringMatching(/^random is available only/u) });
    });

    it('reads a checkbox and a dropdown, and works out a dropdown\'s options as a List', () => {
        const done: EngineShape = { id: 'done', name: 'done', sheet: 'Sheet1', cell: { kind: 'checkbox', text: '', checked: true } };
        const drink: EngineShape = {
            id: 'drink', name: 'drink', sheet: 'Sheet1',
            cell: { kind: 'dropdown', text: '(list "Tea" "Coffee")', choice: str('Tea') },
            extras: [['options', '(list "Tea" "Coffee")']]
        };
        const total: EngineShape = { id: 'total', name: 'total', sheet: 'Sheet1', cell: { kind: 'formula', text: '(if done (string-append drink "!") "-")' } };
        const { results, extras } = new SheetEngine(scheme).update([done, drink, total]);
        expect(results.get('total')!.value).toEqual(str('Tea!'));
        expect(extras.get('drink')!.get('options')!.value).toEqual({ t: 'list', items: [str('Tea'), str('Coffee')] });
    });
});

describe('shared code in a Scheme workbook', () => {
    it('lets every formula use its definitions, which read no shape, and says why it cannot be read', () => {
        expect(scheme.setLibrary!(';; Twice n.\n(define (twice n) (* n 2))\n(define pieces (list "K"))\n(define (peek) price)')).toBeNull();
        expect(shown('(twice price)', { price: num('4') })).toBe('8');
        expect(scheme.describe!('twice')).toBe('Twice n.');
        expect(scheme.words!()).toContain('twice');
        // A definition finds no shape: `price` inside it is no name of the shared code.
        expect(shown('(peek)', { price: num('4') })).toMatch(/^error: price is not defined/u);
        // A shape's value goes before a definition of the same name.
        expect(shown('twice', { twice: num('5') })).toBe('5');
        expect(scheme.setLibrary!('(define (f')).toMatch(/^Shared code: /u);
        expect(scheme.setLibrary!('')).toBeNull();
        expect(shown('(twice 1)')).toMatch(/^error: twice is not defined/u);
    });

    it('finds what shared code defines', () => {
        expect(schemeDefinitions('(define (tax x) x)\n(define half (lambda (x) (/ x 2)))\n(define-record-type point (make-point x y) point? (x point-x))'))
            .toEqual(['tax', 'half', 'point', 'make-point', 'point?', 'point-x']);
    });
});

describe('a drawing written in Scheme', () => {
    it('is a List of Records Rikyu Builder draws', () => {
        const drawing = readDrawing(value("(list (record 'view (list 42 100)) (record 'rect (list (list 2 12) 100 8 (list -30 -60)) 'fill 'blue) (record 'text \"a\" 'at (list 1 2)))") as GuestValue, (each) => JSON.stringify(each))!;
        expect(drawing.view).toEqual([42, 100]);
        expect(drawing.problems).toEqual([]);
        expect(drawing.items.map((item) => item.kind)).toEqual(['rect', 'rect', 'text']);
    });

    it('draws the chart code', () => {
        expect(scheme.setLibrary!(scheme.chartCode!.code)).toBeNull();
        for (const formula of ["(bar-chart (list 1200 nil 3400 2650) (list \"Jan\" \"Feb\" \"Mar\" \"Apr\"))", '(line-chart (list 3 5 nil 4 6) nil)', '(meter 1234.5 0 2000 1)']) {
            const drawing = readDrawing(value(formula) as GuestValue, (each) => JSON.stringify(each))!;
            expect(drawing.problems).toEqual([]);
        }
        expect(shown('(nice-step 3400 5)')).toBe('1000');
        expect(scheme.chartCode!.definedIn('(define (meter v) v)\n(define bar-chart 1)')).toEqual(['bar-chart', 'meter']);
        expect(scheme.setLibrary!('')).toBeNull();
    });
});

describe("Rikyu Builder's common functions in Scheme", () => {
    it('reads a board cell, nil outside it, counting from 0 as Scheme does', () => {
        const board = { b: value('(list (list 1 2) (list 3 4))') as GuestValue };
        expect(shown('(cell b 1 0)', board)).toBe('3');
        for (const [r, c] of [[-1, 0], [0, -1], [2, 0], [0, 2]]) expect(shown(`(cell b ${r} ${c})`, board)).toBe('nil');
    });

    it('gives a stand-in for nil, asks for a pressed key, chooses, and takes the last n', () => {
        expect(shown('(coalesce nil 9)')).toBe('9');
        expect(shown('(coalesce 4 9)')).toBe('4');
        expect(shown("(pressed (record 'held '() 'pressed (list \"ArrowUp\")) \"ArrowUp\")")).toBe('#t');
        expect(shown("(pressed (record 'held (list \"ArrowUp\") 'pressed '()) \"ArrowUp\")")).toBe('#f');
        expect(shown('(choose #f (list 1 2 3) (list 9))')).toBe('(list 9)');
        expect(shown('(latest (list 1 2 3 4 5) 3)')).toBe('(list 3 4 5)');
        expect(shown('(latest (list 1 2) 32)')).toBe('(list 1 2)');
        expect(shown('(latest nil 3)')).toBe('nil');
    });

    it('writes a number with commas and a fixed number of places, rounding as Decimal places does', () => {
        expect(shown('(number-text 1276241.9 2)')).toBe('1,276,241.90');
        expect(shown('(number-text -1234.5 0)')).toBe('-1,235');
        expect(shown('(number-text -0.004 2)')).toBe('0.00');
        expect(shown('(number-text 999.995 2)')).toBe('1,000.00');
        expect(shown('(number-text 2.675 2)')).toBe('2.68');
        expect(shown('(number-text 1/3 4)')).toBe('0.3333');
        expect(shown('(number-text 2/3)')).toBe('1');
        expect(shown('(number-text (list 1 4444) 0)')).toBe('(list "1" "4,444")');
        expect(shown('(number-text nil 2)')).toBe('nil');
        expect(shown('(number-text 1 1/2)')).toMatch(/whole number of places/u);
    });
});

describe("Rikyu Builder's dates and times in Scheme", () => {
    const tokyo = zoneValue('Asia/Tokyo')!;
    const newYork = zoneValue('America/New_York')!;
    const at = (text: string): string => {
        const result = scheme.evaluate(text, { tokyo, ny: newYork });
        return 'error' in result ? `error: ${result.error}` : showValue(result);
    };

    it('makes and takes apart dates and times, as the Ajisai Words do', () => {
        expect(at('(as-date (list 2023 12 2))')).toBe('2023-12-02');
        expect(at('(as-date "2023-12-02")')).toBe('2023-12-02');
        expect(at('(time-parts (as-datetime (list 1969 12 31 23 59 30)))')).toBe(showValue({ t: 'list', items: ['1969', '12', '31', '23', '59', '30'].map((n) => num(n)) }));
        expect(at('(as-datetime (list (as-date (list 2023 12 2)) (as-time (list 9 0))))')).toBe('2023-12-02 09:00:00');
        expect(at('(day-of-week (as-date (list 2024 2 29)))')).toBe('4');
        expect(at('(add-months (as-date (list 2024 1 31)) 1)')).toBe('2024-02-29');
        expect(at('(days-between (as-date (list 2023 1 1)) (as-date (list 2024 1 1)))')).toBe('365');
        expect(at('(add-seconds (as-time (list 22 13 20)) 10000)')).toBe('01:00:00');
        // A second's fraction stays exact.
        expect(at('(date-text (as-datetime "2027-01-04 12:30:15.5"))')).toBe('2027-01-04 12:30:15.5');
        expect(at('(as-date (list 2023 2 29))')).toMatch(/that month has no such day$/u);
    });

    it('turns an instant into a datetime and back only with a time zone', () => {
        expect(at("(to-datetime (record 'timestamp 1701486000) tokyo)")).toBe('2023-12-02 12:00:00');
        expect(at('(to-timestamp (as-datetime (list 2023 12 2 12 0 0)) tokyo)')).toBe('2023-12-02T03:00:00Z');
        expect(at('(to-timestamp (as-datetime (list 2023 3 12 2 30 0)) ny)')).toBe('2023-03-12T07:30:00Z');
        expect(at('(to-timestamp (as-datetime (list 2023 11 5 1 30 0)) ny)')).toBe('2023-11-05T05:30:00Z');
        expect(at("(to-datetime (record 'timestamp 0) \"Asia/Tokyo\")")).toMatch(/to-datetime needs a time zone/u);
        expect(at("(time-parts (record 'timestamp 0))")).toMatch(/a timestamp is an instant and has no date or hour until a time zone names it/u);
        expect(at("(add-days (record 'timestamp 0) 1)")).toMatch(/a day is not always 86400 seconds/u);
        expect(at("(earlier (as-date \"2023-01-01\") (list (as-date \"2022-01-01\") (as-date \"2024-01-01\")))")).toBe(showValue({ t: 'list', items: [{ t: 'bool', v: false }, { t: 'bool', v: true }] }));
    });
});
