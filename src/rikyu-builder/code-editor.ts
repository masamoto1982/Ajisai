// The large code editor (src/rikyu-builder/SPECIFICATION.md), opened over
// the workspace for code of many lines: a shape's Next value, a language's
// shared code.

import { composing, el } from './dom';
import { offerSuggestions, type NameContext } from './suggestions';

/**
 * A large editor over the page for code of many lines: numbered lines,
 * the line an error names (`Line 3: …`) marked, Ctrl+Enter or Apply
 * putting it in and showing what is wrong now (`problem`), Close or
 * Escape closing it. Names are offered under the caret as in the formula
 * bar (`assist.names`), and given `assist.trial`, a formula typed under
 * the code is worked out with the code as written, before it is applied,
 * from the shapes' values (W-07).
 */
export function openCodeEditor(
    /** Where it lies (the workspace, whose keys are then its own) and where the keyboard goes back to when it closes. */
    at: { readonly host: HTMLElement; readonly back: HTMLElement; readonly afterApply: (repaint: () => void) => void },
    title: string,
    text: string,
    apply: (text: string) => string | null | void,
    problem: () => string | null,
    assist?: {
        readonly names: (context: NameContext) => readonly string[];
        readonly describe?: (name: string) => string | undefined;
        readonly trial?: (code: string, formula: string) => { readonly text: string; readonly error: boolean };
    }
): HTMLElement {
    const shade = el('div', 'code-editor-shade');
    const box = el('div', 'code-editor');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const heading = el('div', 'code-editor-title', title);
    const body = el('div', 'code-editor-body');
    const gutter = el('div', 'code-editor-gutter');
    gutter.setAttribute('aria-hidden', 'true');
    const field = el('textarea', 'code-editor-field');
    field.spellcheck = false;
    field.autocomplete = 'off';
    field.value = text;
    field.setAttribute('aria-label', title);
    const status = el('p', 'code-editor-status');
    /** Why the text last applied was refused, said until the next is applied; the text is kept to be put right. */
    let refused: string | null = null;
    let applied = text;
    const paint = (): void => {
        const lines = field.value.split('\n').length;
        const wrong = refused ?? problem();
        const at = wrong ? Number(/(?:^|: )Line ([0-9]+):/u.exec(wrong)?.[1] ?? 0) : 0;
        gutter.replaceChildren(...Array.from({ length: lines }, (_, index) => el('span', index + 1 === at ? 'is-error' : '', String(index + 1))));
        gutter.scrollTop = field.scrollTop;
        status.classList.toggle('is-error', wrong !== null);
        status.textContent = wrong ?? 'Ctrl+Enter applies; Escape or Close applies and closes';
    };
    const put = (): void => {
        refused = apply(field.value) ?? null;
        if (refused === null) applied = field.value;
        paint();
        at.afterApply(paint);
    };
    const offered = assist ? [offerSuggestions(field, assist.names, assist.describe)] : [];
    const close = (): void => {
        for (const each of offered) each.dispose();
        shade.remove();
        at.back.focus({ preventScroll: true });
    };
    // Escape and Close alike apply what was written, so a long Word is never lost; text refused stays open to be put right.
    const leave = (): void => {
        if (field.value !== applied) put();
        if (refused === null) close();
    };
    field.addEventListener('input', paint);
    field.addEventListener('scroll', () => { gutter.scrollTop = field.scrollTop; });
    field.addEventListener('keydown', (event) => {
        if (composing(event)) return;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            put();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            leave();
        } else if (event.key === 'Tab' && !event.shiftKey) {
            event.preventDefault();
            field.setRangeText('  ', field.selectionStart, field.selectionEnd, 'end');
            paint();
        }
        event.stopPropagation();
    });
    const applyButton = el('button', 'btn', 'Apply');
    applyButton.type = 'button';
    applyButton.addEventListener('click', put);
    const closeButton = el('button', 'btn', 'Close');
    closeButton.type = 'button';
    closeButton.addEventListener('click', leave);
    const actions = el('div', 'code-editor-actions');
    actions.append(status, applyButton, closeButton);
    body.append(gutter, field);
    box.append(heading, body);
    const trial = assist?.trial;
    if (trial) {
        // A formula tried with the code as written, not yet applied: Enter works it out from the shapes' values.
        const row = el('div', 'code-editor-trial');
        const label = el('label', 'code-editor-trial-label', 'Try');
        const tried = el('textarea', 'code-editor-trial-field');
        tried.rows = 1;
        tried.spellcheck = false;
        tried.autocomplete = 'off';
        tried.placeholder = 'A formula, such as price TWICE: Enter works it out with the code above';
        tried.setAttribute('aria-label', 'A formula to try with the code above');
        label.htmlFor = tried.id = `code-editor-trial-${Date.now()}`;
        const answer = el('output', 'code-editor-trial-answer');
        answer.setAttribute('aria-live', 'polite');
        tried.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (tried.value.trim() === '') return;
                const found = trial(field.value, tried.value);
                answer.textContent = found.text;
                answer.title = found.text;
                answer.classList.toggle('is-error', found.error);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                leave();
            }
            event.stopPropagation();
        });
        offered.push(offerSuggestions(tried, assist.names, assist.describe));
        row.append(label, tried, answer);
        box.append(row);
    }
    box.append(actions);
    shade.append(box);
    shade.addEventListener('pointerdown', (event) => {
        if (event.target === shade) closeButton.click();
    });
    // Inside the page, where its keys (Escape) are the Sheet's to take.
    at.host.append(shade);
    // Painted again when what `problem` reads is worked out.
    shade.addEventListener('repaint', paint);
    paint();
    field.focus();
    return shade;
}
