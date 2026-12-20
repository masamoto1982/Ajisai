// JSON typed into a shape is that value for every language, numbers exact.

import { describe, expect, it } from 'vitest';
import { jsonLiteral } from './json-values';

const num = (n: string, d = '1') => ({ t: 'num', n, d });
const str = (v: string) => ({ t: 'str', v });

describe('a JSON object or array typed into a shape', () => {
    it('reads objects as Records in order, arrays as Lists and numbers exactly', () => {
        expect(jsonLiteral('{"a": 1, "b": [true, null, "x"]}')).toEqual({
            t: 'record',
            entries: [[str('a'), num('1')], [str('b'), { t: 'list', items: [{ t: 'bool', v: true }, { t: 'nil' }, str('x')] }]]
        });
        expect(jsonLiteral('[0.1, -1.5e2, 0e999, 2.50]')).toEqual({ t: 'list', items: [num('1', '10'), num('-150'), num('0'), num('5', '2')] });
        expect(jsonLiteral(' [] ')).toEqual({ t: 'list', items: [] });
        expect(jsonLiteral('{}')).toEqual({ t: 'record', entries: [] });
        expect(jsonLiteral('["caf\\u00e9", "a\\"b"]')).toEqual({ t: 'list', items: [str('café'), str('a"b')] });
    });

    it('leaves out an object member that is null, as a Record or a Lua table holds no key with nothing under it', () => {
        expect(jsonLiteral('{"d": null, "v": 2}')).toEqual({ t: 'record', entries: [[str('v'), num('2')]] });
    });

    it('is no value for anything else: not JSON, a bare scalar, a repeated key, trailing text', () => {
        for (const text of ['[1,', '[ 1 2 ]', '{a: 1}', '42', '"x"', 'true', '{"a": 1, "a": 2}', '[1] x', '[01]', '[1.]', '']) {
            expect(jsonLiteral(text)).toBeNull();
        }
        expect(jsonLiteral(`${'['.repeat(300)}${']'.repeat(300)}`)).toBeNull();
    });
});
