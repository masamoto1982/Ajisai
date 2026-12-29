// Just enough of Scheme's reader (R7RS-small, its lexical structure) and its
// binding forms to find the names a formula refers to and to rewrite one
// of them: identifiers (|bar quoted| ones too), strings, characters,
// numbers, booleans, comments (`;`, `#| |#` nested, `#;` before a datum),
// and the punctuation of lists, vectors and quotation. Quoted text,
// comments and quoted data are kept whole, so a name inside them is never
// read or rewritten.
//
// Whether the formula is Scheme at all is Chibi-Scheme's own to say
// (`read`); this only reads its words.

export type SchemeToken =
    | { readonly kind: 'name'; readonly text: string; readonly start: number; readonly end: number }
    | { readonly kind: 'open' | 'close' | 'quote' | 'string' | 'atom' | 'dot' | 'skip'; readonly text: string; readonly start: number; readonly end: number };

/** A character that ends an identifier or any other datum written without delimiters of its own. */
const DELIMITER = /[\s()"';`,|]/u;

/** Whether `text`, read by itself, is a number rather than an identifier (`1/3`, `-2.5e3`, `+inf.0`, `#x1F`). */
const isNumber = (text: string): boolean =>
    /^[+-]?(?:\d+(?:\/\d+)?|\d*\.\d+(?:e[+-]?\d+)?|\d+\.?\d*(?:e[+-]?\d+)?)$/iu.test(text) || /^[+-](?:inf|nan)\.0$/iu.test(text);

/** Where the block comment opened at `at` (`#|`) closes, past its `|#`, nested ones counted; the text's end if it never does. */
const blockEnd = (text: string, at: number): number => {
    let depth = 0;
    let index = at;
    while (index < text.length) {
        if (text.startsWith('#|', index)) {
            depth += 1;
            index += 2;
        } else if (text.startsWith('|#', index)) {
            depth -= 1;
            index += 2;
            if (depth === 0) return index;
        } else index += 1;
    }
    return text.length;
};

/** The tokens of `text`, whitespace and comments left out (`#;` kept as a `skip` token). Text Scheme could not read still gives tokens. */
export const schemeTokens = (text: string): SchemeToken[] => {
    const tokens: SchemeToken[] = [];
    let at = 0;
    while (at < text.length) {
        const char = text[at]!;
        const start = at;
        if (/\s/u.test(char)) {
            at += 1;
            continue;
        }
        if (char === ';') {
            const line = text.indexOf('\n', at);
            at = line === -1 ? text.length : line + 1;
            continue;
        }
        if (text.startsWith('#|', at)) {
            at = blockEnd(text, at);
            continue;
        }
        if (text.startsWith('#;', at)) {
            at += 2;
            tokens.push({ kind: 'skip', text: '#;', start, end: at });
            continue;
        }
        if (char === '(' || char === '[') {
            at += 1;
            tokens.push({ kind: 'open', text: char, start, end: at });
            continue;
        }
        if (char === ')' || char === ']') {
            at += 1;
            tokens.push({ kind: 'close', text: char, start, end: at });
            continue;
        }
        if (text.startsWith('#(', at) || text.startsWith('#u8(', at)) {
            at = text.indexOf('(', at) + 1;
            tokens.push({ kind: 'open', text: text.slice(start, at), start, end: at });
            continue;
        }
        if (char === "'" || char === '`' || char === ',') {
            at += text.startsWith(',@', at) ? 2 : 1;
            tokens.push({ kind: 'quote', text: text.slice(start, at), start, end: at });
            continue;
        }
        if (char === '"') {
            at += 1;
            while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
            at = Math.min(at + 1, text.length);
            tokens.push({ kind: 'string', text: text.slice(start, at), start, end: at });
            continue;
        }
        if (char === '|') {
            at += 1;
            while (at < text.length && text[at] !== '|') at += text[at] === '\\' ? 2 : 1;
            at = Math.min(at + 1, text.length);
            tokens.push({ kind: 'name', text: text.slice(start + 1, Math.max(start + 1, at - 1)), start, end: at });
            continue;
        }
        if (text.startsWith('#\\', at)) {
            // A character: #\a, #\( or a name such as #\space.
            at += 3;
            while (at < text.length && !DELIMITER.test(text[at]!)) at += 1;
            tokens.push({ kind: 'atom', text: text.slice(start, at), start, end: at });
            continue;
        }
        at += 1;
        while (at < text.length && !DELIMITER.test(text[at]!) && text[at] !== '[' && text[at] !== ']') at += 1;
        const word = text.slice(start, at);
        if (word === '.') tokens.push({ kind: 'dot', text: word, start, end: at });
        else if (word.startsWith('#') || isNumber(word)) tokens.push({ kind: 'atom', text: word, start, end: at });
        else tokens.push({ kind: 'name', text: word, start, end: at });
    }
    return tokens;
};

/** A datum as the reader would make it, with where each identifier stands. */
export type Datum =
    | { readonly kind: 'name'; readonly text: string; readonly start: number; readonly end: number }
    | { readonly kind: 'list'; readonly items: readonly Datum[]; readonly vector: boolean }
    | { readonly kind: 'quoted'; readonly mark: string; readonly datum: Datum }
    | { readonly kind: 'atom' };

/** The data `tokens` hold, in order; what is left open is closed at the end, a stray `)` dropped. */
export const schemeData = (tokens: readonly SchemeToken[]): Datum[] => {
    let at = 0;
    const datum = (): Datum | null => {
        while (at < tokens.length) {
            const token = tokens[at]!;
            at += 1;
            switch (token.kind) {
                case 'name':
                    return { kind: 'name', text: token.text, start: token.start, end: token.end };
                case 'string':
                case 'atom':
                case 'dot':
                    return { kind: 'atom' };
                case 'quote': {
                    const inner = datum();
                    return { kind: 'quoted', mark: token.text, datum: inner ?? { kind: 'atom' } };
                }
                case 'skip':
                    datum();
                    continue;
                case 'open': {
                    const items: Datum[] = [];
                    while (at < tokens.length && tokens[at]!.kind !== 'close') {
                        const item = datum();
                        if (item) items.push(item);
                    }
                    at += 1;
                    return { kind: 'list', items, vector: token.text !== '(' && token.text !== '[' };
                }
                case 'close':
                    continue;
            }
        }
        return null;
    };
    const data: Datum[] = [];
    while (at < tokens.length) {
        const each = datum();
        if (each) data.push(each);
    }
    return data;
};

type NameDatum = Extract<Datum, { kind: 'name' }>;

/** The forms whose words are not all expressions, by the name that starts them. */
const SPECIAL = new Set([
    'quote', 'quasiquote', 'lambda', 'define', 'define-values', 'define-record-type', 'define-syntax', 'let-syntax', 'letrec-syntax',
    'let', 'let*', 'letrec', 'letrec*', 'let-values', 'let*-values', 'do', 'case', 'cond', 'case-lambda', 'guard', 'syntax-rules', 'begin'
]);

/** Words that are part of a form, never a reference, where they stand in one (`else`, `=>`). */
const AUXILIARY = new Set(['else', '=>', '...', '_']);

/** The syntactic keywords of the forms above and the other standard ones, which no shape may be named. */
export const SCHEME_KEYWORDS = [
    ...SPECIAL, 'if', 'set!', 'and', 'or', 'when', 'unless', 'delay', 'delay-force', 'make-promise', 'parameterize',
    'unquote', 'unquote-splicing', 'include', 'import', 'define-library', 'cond-expand', ...AUXILIARY
];

/** The names a parameter list binds: `(a b . rest)`, `args`. */
const formals = (datum: Datum | undefined): string[] => {
    if (!datum) return [];
    if (datum.kind === 'name') return [datum.text];
    if (datum.kind === 'list') return datum.items.flatMap((item) => (item.kind === 'name' ? [item.text] : []));
    return [];
};
const head = (datum: Datum): string | null => (datum.kind === 'list' && datum.items[0]?.kind === 'name' ? datum.items[0].text : null);
/** The names a body's definitions bind, `begin` spliced in. */
const defined = (body: readonly Datum[], scope: ReadonlySet<string>): string[] => {
    const names: string[] = [];
    for (const form of body) {
        const keyword = head(form);
        if (form.kind !== 'list' || keyword === null || scope.has(keyword)) continue;
        const second = form.items[1];
        if (keyword === 'begin') names.push(...defined(form.items.slice(1), scope));
        else if (keyword === 'define' || keyword === 'define-syntax') {
            // (define name …), (define (name …) …), (define ((name …) …) …)
            let target = second;
            while (target?.kind === 'list') target = target.items[0];
            if (target?.kind === 'name') names.push(target.text);
        } else if (keyword === 'define-values') names.push(...formals(second));
        else if (keyword === 'define-record-type') {
            if (second?.kind === 'name') names.push(second.text);
            const constructor = form.items[2];
            if (constructor?.kind === 'list' && constructor.items[0]?.kind === 'name') names.push(constructor.items[0].text);
            else if (constructor?.kind === 'name') names.push(constructor.text);
            if (form.items[3]?.kind === 'name') names.push((form.items[3] as NameDatum).text);
            for (const field of form.items.slice(4)) {
                if (field.kind === 'list') for (const item of field.items.slice(1)) if (item.kind === 'name') names.push(item.text);
            }
        }
    }
    return names;
};

const KEYWORD_SET: ReadonlySet<string> = new Set(SCHEME_KEYWORDS);

/** What a formula refers to: every identifier that stands for a variable none of its own forms binds. */
export interface SchemeReference {
    readonly name: NameDatum;
}

/**
 * The identifiers of `data`, read as a body (a formula, or shared code),
 * that refer to a variable the formula does not bind itself; and the names
 * it binds for itself anywhere (`define`, `let`, a `lambda`'s parameters).
 * A form whose keyword is bound by the formula is read as a call.
 */
export const schemeReferences = (data: readonly Datum[]): { references: SchemeReference[]; bound: Set<string> } => {
    const references: SchemeReference[] = [];
    const bound = new Set<string>();
    type Scope = ReadonlySet<string>;
    const extend = (scope: Scope, names: Iterable<string>): Scope => {
        const next = new Set(scope);
        for (const name of names) {
            next.add(name);
            bound.add(name);
        }
        return next;
    };
    const body = (forms: readonly Datum[], scope: Scope): void => {
        const inner = extend(scope, defined(forms, scope));
        for (const form of forms) expression(form, inner);
    };
    const quasi = (datum: Datum, scope: Scope, depth: number): void => {
        if (datum.kind === 'quoted') {
            if (datum.mark === '`') quasi(datum.datum, scope, depth + 1);
            else if (datum.mark === ',' || datum.mark === ',@') {
                if (depth === 1) expression(datum.datum, scope);
                else quasi(datum.datum, scope, depth - 1);
            } else quasi(datum.datum, scope, depth);
        } else if (datum.kind === 'list') {
            const keyword = head(datum);
            if ((keyword === 'unquote' || keyword === 'unquote-splicing') && depth === 1) datum.items.slice(1).forEach((item) => expression(item, scope));
            else datum.items.forEach((item) => quasi(item, scope, depth));
        }
    };
    /** A list of `(name init)` bindings: each init read in `scope`. */
    const inits = (bindings: Datum | undefined, scope: Scope): string[] => {
        if (bindings?.kind !== 'list') return [];
        const names: string[] = [];
        for (const binding of bindings.items) {
            if (binding.kind !== 'list') continue;
            names.push(...formals(binding.items[0]));
            binding.items.slice(1).forEach((item) => expression(item, scope));
        }
        return names;
    };
    const clauses = (items: readonly Datum[], scope: Scope, data: boolean): void => {
        for (const clause of items) {
            if (clause.kind !== 'list') {
                expression(clause, scope);
                continue;
            }
            clause.items.forEach((item, index) => {
                if (item.kind === 'name' && AUXILIARY.has(item.text) && !scope.has(item.text)) return;
                // A `case` clause starts with the data it matches.
                if (data && index === 0) return;
                expression(item, scope);
            });
        }
    };
    const expression = (datum: Datum, scope: Scope): void => {
        if (datum.kind === 'name') {
            if (!scope.has(datum.text) && !KEYWORD_SET.has(datum.text)) references.push({ name: datum });
            return;
        }
        if (datum.kind === 'atom') return;
        if (datum.kind === 'quoted') {
            if (datum.mark === '`') quasi(datum.datum, scope, 1);
            else if (datum.mark === ',' || datum.mark === ',@') expression(datum.datum, scope);
            return;
        }
        if (datum.vector) return;
        const keyword = head(datum);
        const items = datum.items;
        if (keyword === null || scope.has(keyword) || !SPECIAL.has(keyword)) {
            items.forEach((item) => expression(item, scope));
            return;
        }
        switch (keyword) {
            case 'quote':
            case 'syntax-rules':
                return;
            case 'quasiquote':
                items.slice(1).forEach((item) => quasi(item, scope, 1));
                return;
            case 'begin':
                items.slice(1).forEach((item) => expression(item, scope));
                return;
            case 'lambda':
                body(items.slice(2), extend(scope, formals(items[1])));
                return;
            case 'case-lambda':
                for (const clause of items.slice(1)) if (clause.kind === 'list') body(clause.items.slice(1), extend(scope, formals(clause.items[0])));
                return;
            case 'define': {
                // Its name is bound by the body it stands in.
                let target = items[1];
                let params: string[] = [];
                while (target?.kind === 'list') {
                    params = [...params, ...formals({ kind: 'list', items: target.items.slice(1), vector: false })];
                    target = target.items[0];
                }
                if (items[1]?.kind === 'list') body(items.slice(2), extend(scope, params));
                else items.slice(2).forEach((item) => expression(item, scope));
                return;
            }
            case 'define-values':
                items.slice(2).forEach((item) => expression(item, scope));
                return;
            case 'define-record-type':
            case 'define-syntax':
                return;
            case 'let-syntax':
            case 'letrec-syntax':
                body(items.slice(2), extend(scope, items[1]?.kind === 'list' ? items[1].items.flatMap((each) => (each.kind === 'list' && each.items[0]?.kind === 'name' ? [each.items[0].text] : [])) : []));
                return;
            case 'let': {
                if (items[1]?.kind === 'name') {
                    // A named let: its name is bound for the body, its inits read outside it.
                    const names = inits(items[2], scope);
                    body(items.slice(3), extend(scope, [items[1].text, ...names]));
                    return;
                }
                body(items.slice(2), extend(scope, inits(items[1], scope)));
                return;
            }
            case 'let*':
            case 'let*-values': {
                let inner = scope;
                if (items[1]?.kind === 'list') {
                    for (const binding of items[1].items) {
                        if (binding.kind !== 'list') continue;
                        binding.items.slice(1).forEach((item) => expression(item, inner));
                        inner = extend(inner, formals(binding.items[0]));
                    }
                }
                body(items.slice(2), inner);
                return;
            }
            case 'letrec':
            case 'letrec*': {
                const names = items[1]?.kind === 'list' ? items[1].items.flatMap((binding) => (binding.kind === 'list' ? formals(binding.items[0]) : [])) : [];
                const inner = extend(scope, names);
                inits(items[1], inner);
                body(items.slice(2), inner);
                return;
            }
            case 'let-values':
                body(items.slice(2), extend(scope, inits(items[1], scope)));
                return;
            case 'do': {
                // (do ((var init step) …) (test expr …) command …)
                const specs = items[1]?.kind === 'list' ? items[1].items : [];
                const names: string[] = [];
                for (const spec of specs) {
                    if (spec.kind !== 'list') continue;
                    names.push(...formals(spec.items[0]));
                    if (spec.items[1]) expression(spec.items[1], scope);
                }
                const inner = extend(scope, names);
                for (const spec of specs) if (spec.kind === 'list' && spec.items[2]) expression(spec.items[2], inner);
                if (items[2]?.kind === 'list') items[2].items.forEach((each) => expression(each, inner));
                items.slice(3).forEach((item) => expression(item, inner));
                return;
            }
            case 'cond':
                clauses(items.slice(1), scope, false);
                return;
            case 'case':
                if (items[1]) expression(items[1], scope);
                clauses(items.slice(2), scope, true);
                return;
            case 'guard': {
                // (guard (var clause …) body …)
                const spec = items[1];
                if (spec?.kind === 'list' && spec.items[0]?.kind === 'name') clauses(spec.items.slice(1), extend(scope, [spec.items[0].text]), false);
                body(items.slice(2), scope);
                return;
            }
        }
    };
    body(data, new Set());
    return { references, bound };
};

/** The names `text` defines at its top (shared code's `define`s), in order. */
export const schemeDefinitions = (text: string): string[] => [...new Set(defined(schemeData(schemeTokens(text)), new Set()))];
