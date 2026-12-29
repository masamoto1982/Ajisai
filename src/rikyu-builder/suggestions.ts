/**
 * Completions while a formula is typed, in a shape or in the formula bar,
 * as the Ajisai editor offers them: from the second character of a name,
 * up to ten names that start with what is typed (letter case aside), the
 * arrow keys moving among them, Tab or a click taking one, Enter and
 * Escape closing the list. The names are the shapes a formula may read and
 * the words of its language; which names, the caller says.
 */

const MOST = 10;
const FEWEST_TYPED = 2;

/** A character that ends a name in every language here: a space, a bracket, a quote, a comma. */
const APART = /[\s()[\]{}'"`,;]/u;
/** A character a name is made of, in every language here; any other (`-`, `.`, `*`) may join names or stand between them. */
const NAME_PART = /[\p{L}\p{N}_]/u;

export interface Completion {
    /** Where the typed part being completed starts; it ends at the caret. */
    readonly start: number;
    readonly items: readonly string[];
}

/**
 * What to offer at `at` of `text` from `names`: for the longest stretch
 * before the caret that starts a name (after a space or bracket, or after a
 * character that is not part of a name, so `qty*pri` offers `price` and
 * `unit-pr` offers `unit-price`), the names that start with it, letter case
 * aside, in the order given, but not one it already spells out. Null when
 * nothing is offered.
 */
export const completionAt = (text: string, at: number, names: readonly string[]): Completion | null => {
    let from = at;
    while (from > 0 && !APART.test(text[from - 1]!)) from -= 1;
    for (let start = from; start <= at - FEWEST_TYPED; start += 1) {
        if (start > from && NAME_PART.test(text[start - 1]!)) continue;
        if (!NAME_PART.test(text[start]!)) continue;
        const typed = text.slice(start, at);
        const prefix = typed.toLowerCase();
        const items = names.filter((name) => name !== typed && name.toLowerCase().startsWith(prefix)).slice(0, MOST);
        if (items.length > 0) return { start, items };
    }
    return null;
};

const MIRRORED = [
    'borderBottomWidth', 'borderLeftWidth', 'borderRightWidth', 'borderTopWidth', 'boxSizing',
    'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'letterSpacing', 'lineHeight',
    'paddingBottom', 'paddingLeft', 'paddingRight', 'paddingTop', 'tabSize', 'textAlign', 'wordSpacing'
] as const;

/** Where on the screen the caret of `field` stands: its left and the foot of its line. */
const caretPoint = (field: HTMLTextAreaElement): { left: number; bottom: number } => {
    const style = getComputedStyle(field);
    const mirror = document.createElement('div');
    for (const property of MIRRORED) mirror.style[property] = style[property];
    mirror.style.position = 'fixed';
    mirror.style.visibility = 'hidden';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = 'break-word';
    mirror.style.width = `${field.clientWidth}px`;
    mirror.style.left = '0';
    mirror.style.top = '0';
    mirror.textContent = field.value.slice(0, field.selectionStart);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.append(marker);
    document.body.append(mirror);
    const box = field.getBoundingClientRect();
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 || 20;
    const point = {
        left: box.left + field.clientLeft + marker.offsetLeft - field.scrollLeft,
        bottom: box.top + field.clientTop + marker.offsetTop - field.scrollTop + line
    };
    mirror.remove();
    return point;
};

export interface Suggestions {
    /** Lets go of the field: the list closes and its listeners go. */
    readonly dispose: () => void;
}

/**
 * Offers completions in `field` from `names()`, asked afresh each time
 * the field is typed in. Its keys are taken before the field's own, and
 * only while the list shows: Tab takes the chosen name, the arrow keys move
 * the choice, Escape closes the list (leaving the field as it is), and
 * Enter closes it and then does what it always does.
 */
/** Where the name being typed at `at` stands: inside quotes (`items 'co`), and the text before it. */
export interface NameContext {
    readonly quoted: boolean;
    readonly before: string;
}

/** The context of the name being typed at `at` of `text`. */
export const nameContext = (text: string, at: number): NameContext => {
    let from = at;
    while (from > 0 && !APART.test(text[from - 1]!)) from -= 1;
    const quoted = from > 0 && /['"]/u.test(text[from - 1]!);
    return { quoted, before: text.slice(0, quoted ? from - 1 : from) };
};

export const offerSuggestions = (
    field: HTMLTextAreaElement,
    names: (context: NameContext) => readonly string[],
    describe?: (name: string) => string | undefined
): Suggestions => {
    const panel = document.createElement('div');
    panel.className = 'editor-suggestions canvas-suggestions';
    panel.setAttribute('role', 'listbox');
    panel.hidden = true;
    document.body.append(panel);
    let shown: Completion | null = null;
    let chosen = 0;

    const hide = (): void => {
        shown = null;
        chosen = 0;
        panel.hidden = true;
    };
    const take = (name: string): void => {
        if (!shown) return;
        field.setRangeText(name, shown.start, field.selectionStart, 'end');
        hide();
        field.dispatchEvent(new Event('input'));
        hide();
        field.focus({ preventScroll: true });
    };
    const paint = (): void => {
        if (!shown) {
            hide();
            return;
        }
        panel.replaceChildren(...shown.items.map((name, index) => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'editor-suggestion-item';
            item.setAttribute('role', 'option');
            item.classList.toggle('is-selected', index === chosen);
            item.setAttribute('aria-selected', String(index === chosen));
            item.textContent = name;
            // What the shared code says of a word (its comment, or what it is given), so its order is seen (W-06).
            const note = describe?.(name);
            if (note) {
                const detail = document.createElement('span');
                detail.className = 'editor-suggestion-detail';
                detail.textContent = note;
                item.append(detail);
                item.title = `${name}: ${note}`;
            }
            // Taken without taking the focus from the field (or the keyboard from a phone).
            item.addEventListener('pointerdown', (event) => event.preventDefault());
            item.addEventListener('click', () => take(name));
            return item;
        }));
        const point = caretPoint(field);
        panel.hidden = false;
        panel.style.left = `${Math.max(4, Math.min(point.left, window.innerWidth - panel.offsetWidth - 4))}px`;
        // Under the caret's line, or over it where the screen ends first.
        const below = point.bottom + 2;
        const lineTop = point.bottom - (parseFloat(getComputedStyle(field).lineHeight) || 20);
        panel.style.top = below + panel.offsetHeight > window.innerHeight - 4 ? `${Math.max(4, lineTop - panel.offsetHeight - 2)}px` : `${below}px`;
        panel.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
    };
    const refresh = (): void => {
        shown = field.selectionStart === field.selectionEnd
            ? completionAt(field.value, field.selectionStart, names(nameContext(field.value, field.selectionStart))) : null;
        chosen = 0;
        paint();
    };

    const onKey = (event: KeyboardEvent): void => {
        if (!shown || event.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const step = event.key === 'ArrowDown' ? 1 : -1;
            chosen = (chosen + step + shown.items.length) % shown.items.length;
            paint();
        } else if (event.key === 'Tab' && !event.shiftKey) {
            take(shown.items[chosen]!);
        } else if (event.key === 'Escape') {
            hide();
        } else {
            if (event.key === 'Enter') hide();
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    const onBlur = (): void => hide();
    field.addEventListener('keydown', onKey, { capture: true });
    field.addEventListener('input', refresh);
    field.addEventListener('blur', onBlur);
    return {
        dispose: () => {
            field.removeEventListener('keydown', onKey, { capture: true });
            field.removeEventListener('input', refresh);
            field.removeEventListener('blur', onBlur);
            panel.remove();
        }
    };
};
