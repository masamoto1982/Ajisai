// Just enough of Lua's lexical grammar (the Lua 5.4 reference manual's Lexical Conventions) to
// find the names a formula refers to and to rewrite one of them: names,
// keywords, strings (short and long), comments (short and long), numbers,
// and every other symbol one character at a time. Quoted text and comments
// are kept whole, so a name inside them is never read or rewritten.
//
// Whether the formula is Lua at all is Lua's own to say (`load`); this only
// reads its words.

export const KEYWORDS = new Set([
    'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in',
    'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while'
]);

export type LuaToken =
    | { readonly kind: 'name'; readonly text: string; readonly start: number; readonly end: number }
    | { readonly kind: 'keyword' | 'string' | 'number' | 'symbol'; readonly text: string; readonly start: number; readonly end: number };

const NAME_START = /[A-Za-z_]/u;
const NAME_PART = /[A-Za-z0-9_]/u;
const DIGIT = /[0-9]/u;

/** The level of a long bracket opening at `at` (`[[` is 0, `[==[` is 2), or -1 if none opens there. */
const longOpening = (text: string, at: number): number => {
    if (text[at] !== '[') return -1;
    let level = 0;
    let index = at + 1;
    while (text[index] === '=') {
        level += 1;
        index += 1;
    }
    return text[index] === '[' ? level : -1;
};

/** Where the long bracket of `level` opened at `at` closes, past its last `]`; the text's end if it never does. */
const longEnd = (text: string, at: number, level: number): number => {
    const close = `]${'='.repeat(level)}]`;
    const found = text.indexOf(close, at + level + 2);
    return found === -1 ? text.length : found + close.length;
};

/** The tokens of `text`, comments and whitespace left out. Text Lua could not read still gives tokens. */
export const luaTokens = (text: string): LuaToken[] => {
    const tokens: LuaToken[] = [];
    let at = 0;
    while (at < text.length) {
        const char = text[at]!;
        if (/\s/u.test(char)) {
            at += 1;
            continue;
        }
        if (text.startsWith('--', at)) {
            const level = longOpening(text, at + 2);
            if (level >= 0) {
                at = longEnd(text, at + 2, level);
            } else {
                const line = text.indexOf('\n', at);
                at = line === -1 ? text.length : line + 1;
            }
            continue;
        }
        const start = at;
        if (NAME_START.test(char)) {
            while (at < text.length && NAME_PART.test(text[at]!)) at += 1;
            const word = text.slice(start, at);
            tokens.push({ kind: KEYWORDS.has(word) ? 'keyword' : 'name', text: word, start, end: at });
            continue;
        }
        if (DIGIT.test(char) || (char === '.' && DIGIT.test(text[at + 1] ?? ''))) {
            // A numeral runs on through letters, digits, points and an exponent's sign.
            at += 1;
            while (at < text.length) {
                const next = text[at]!;
                const previous = text[at - 1]!.toLowerCase();
                if (/[A-Za-z0-9_.]/u.test(next) || ((next === '+' || next === '-') && (previous === 'e' || previous === 'p'))) at += 1;
                else break;
            }
            tokens.push({ kind: 'number', text: text.slice(start, at), start, end: at });
            continue;
        }
        if (char === '"' || char === "'") {
            at += 1;
            while (at < text.length && text[at] !== char && text[at] !== '\n') at += text[at] === '\\' ? 2 : 1;
            at = Math.min(at + 1, text.length);
            tokens.push({ kind: 'string', text: text.slice(start, at), start, end: at });
            continue;
        }
        const level = longOpening(text, at);
        if (level >= 0) {
            at = longEnd(text, at, level);
            tokens.push({ kind: 'string', text: text.slice(start, at), start, end: at });
            continue;
        }
        at += 1;
        tokens.push({ kind: 'symbol', text: char, start, end: at });
    }
    return tokens;
};

/** A name a formula refers to: where it stands, and the part after a point that follows it (`Sheet1.price`), if any. */
export interface LuaReference {
    readonly head: Extract<LuaToken, { kind: 'name' }>;
    readonly field: Extract<LuaToken, { kind: 'name' }> | null;
}

/**
 * Every name that stands for a variable rather than a field: not after a
 * point or a colon (`t.x`, `s:upper()`), and not a key in a table
 * constructor (`{ x = 1 }`). A local's name is counted too, which can only
 * make a formula wait for a shape it did not need.
 */
/**
 * The names `tokens` declare for themselves: after `local` (and `local
 * function`), a function's parameters, and a `for` loop's variables. Lua
 * tells names apart by case, so `local g = G` declares `g` and reads `G`.
 */
export const luaDeclared = (tokens: readonly LuaToken[]): Set<string> => {
    const declared = new Set<string>();
    /** The names listed from `from`, a comma between each (`local function f` lists `f`). */
    const names = (from: number): void => {
        for (let at = from; at < tokens.length; at += 1) {
            const token = tokens[at]!;
            if (token.kind === 'name') declared.add(token.text);
            else if (!(token.kind === 'keyword' && token.text === 'function') && !(token.kind === 'symbol' && token.text === ',')) return;
        }
    };
    tokens.forEach((token, index) => {
        if (token.kind !== 'keyword') return;
        if (token.text === 'local' || token.text === 'for') names(index + 1);
        if (token.text === 'function') {
            const open = tokens.findIndex((each, at) => at > index && each.kind === 'symbol' && each.text === '(');
            if (open < 0) return;
            for (let at = open + 1; at < tokens.length && tokens[at]!.text !== ')'; at += 1) {
                if (tokens[at]!.kind === 'name') declared.add(tokens[at]!.text);
            }
        }
    });
    return declared;
};

export const luaReferences = (tokens: readonly LuaToken[]): LuaReference[] => {
    const references: LuaReference[] = [];
    // A name the formula declares is its own, never a shape's.
    const declared = luaDeclared(tokens);
    /** How many braces are open: inside one, `name =` after `{`, `,` or `;` is a key. */
    let braces = 0;
    tokens.forEach((token, index) => {
        if (token.kind === 'symbol' && token.text === '{') braces += 1;
        if (token.kind === 'symbol' && token.text === '}') braces = Math.max(0, braces - 1);
        if (token.kind !== 'name' || declared.has(token.text)) return;
        const before = tokens[index - 1];
        // `..` is concatenation, not a field: its second point is a token of its own.
        const afterPoint = before?.kind === 'symbol' && (before.text === ':' || (before.text === '.' && tokens[index - 2]?.text !== '.'));
        if (afterPoint) return;
        const after = tokens[index + 1];
        const afterThat = tokens[index + 2];
        const isKey = braces > 0 && after?.kind === 'symbol' && after.text === '=' && !(afterThat?.kind === 'symbol' && afterThat.text === '=')
            && (before?.text === '{' || before?.text === ',' || before?.text === ';');
        if (isKey) return;
        const field = after?.kind === 'symbol' && after.text === '.' && afterThat?.kind === 'name' ? afterThat : null;
        references.push({ head: token, field });
    });
    return references;
};
