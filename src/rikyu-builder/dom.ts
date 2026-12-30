// Small DOM helpers Rikyu Builder's views share.

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** An element of `tag`, with `className` and `text` where given. */
export const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string
): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
};

/**
 * Whether a key belongs to text being composed by an input method (a
 * Japanese conversion): Enter there confirms the conversion and Escape
 * cancels it, so a field's own keys must leave it alone. The field keeps
 * it, as it does any key it takes, so no shortcut of the canvas sees it.
 */
export const composing = (event: KeyboardEvent): boolean => {
    if (!event.isComposing && event.keyCode !== 229) return false;
    event.stopPropagation();
    return true;
};

/**
 * A setting kept in this browser between visits (never in the workbook):
 * what was kept under `key`, or null where nothing is or the browser keeps
 * nothing.
 */
export const readDeviceSetting = (key: string): string | null => {
    try {
        return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
        return null;
    }
};

/** Keeps `value` under `key` in this browser; where it keeps nothing, it lasts this visit only. */
export const writeDeviceSetting = (key: string, value: string): void => {
    try {
        globalThis.localStorage?.setItem(key, value);
    } catch {
        // Kept for this visit only.
    }
};

/** Moves a dialog placed by its top back up, the next frame, where it has grown past the window's foot. */
export const keepInWindow = (element: HTMLElement): void => {
    requestAnimationFrame(() => {
        const box = element.getBoundingClientRect();
        if (box.bottom > window.innerHeight - 4) element.style.top = `${Math.max(4, window.innerHeight - box.height - 4)}px`;
    });
};
