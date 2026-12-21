// Rikyu Builder, the app (src/rikyu-builder/SPECIFICATION.md): its page, its
// title, the workbook it keeps in a store of its own and the canvas that
// shows it. It is handed the languages its formulas may be written in and
// the editor of each, if it has one, and knows none of them: Ajisai is one
// guest, put together with it in `src/gui/gui-application.ts`.

import { createBookSaver, type BookStore } from './book-store';
import { createCardCanvas, type CardCanvas, type WorkbookFiles } from './card-canvas';
import type { GuestCatalog, GuestLanguage } from './guest-language';

export const APP_NAME = 'Rikyu Builder';

export interface RikyuBuilderOptions {
    /** The page the Sheet is: shown over everything else while it is open. */
    readonly page: HTMLElement;
    /** Where the canvas is drawn, inside the page. */
    readonly canvasRoot: HTMLElement;
    /** The title bar's name, which reads Rikyu Builder while the Sheet shows and the editor's name otherwise. */
    readonly title: HTMLElement;
    /** The language a new workbook's formulas are written in. */
    readonly guest: GuestLanguage;
    readonly languages: GuestCatalog;
    /** Where Rikyu Builder keeps its workbook between visits. */
    readonly bookStore: BookStore;
    readonly files: WorkbookFiles;
    readonly runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
    readonly showError: (error: Error) => void;
    /** The shown sheet's language changed: the header's editor button follows it. */
    readonly onLanguageShown?: (language: string) => void;
}

export interface RikyuBuilder {
    readonly canvas: CardCanvas;
    /**
     * Shows the Sheet, or (`editorName`) hides it for the editor of that
     * name, a language's own, which covers the same page.
     */
    readonly show: (editorName?: string) => void;
    /** Opens the workbook kept, or a first visit's blank one, and shows the Sheet. */
    readonly open: () => Promise<void>;
}

export const createRikyuBuilder = (options: RikyuBuilderOptions): RikyuBuilder => {
    const { page, title, bookStore, showError } = options;
    let canvas: CardCanvas | null = null;
    const bookSaver = createBookSaver(bookStore, () => canvas?.save() ?? null, () => {
        showError(new Error('Failed to save the workbook; changes since the last save will not survive a reload.'));
    });
    // Nothing is saved until the kept workbook has been read: a blank
    // workbook shown because the store could not be read must not be saved
    // over the one it keeps.
    let bookOpened = false;
    canvas = createCardCanvas(options.guest, options.canvasRoot, {
        languages: options.languages,
        onChanged: () => { if (bookOpened) bookSaver.request(); },
        files: options.files,
        runExclusive: options.runExclusive,
        onLanguageShown: (language) => options.onLanguageShown?.(language)
    });
    const shown = canvas;

    const show = (editorName?: string): void => {
        const open = editorName === undefined;
        page.hidden = !open;
        if (open) document.body.dataset.page = 'sheet';
        else delete document.body.dataset.page;
        const name = editorName ?? APP_NAME;
        title.textContent = name;
        document.title = name;
    };

    const open = async (): Promise<void> => {
        let saved: unknown = null;
        try {
            saved = await bookStore.load();
            bookOpened = true;
        } catch (error) {
            console.error('[Rikyu Builder] Failed to open the saved workbook:', error);
            showError(new Error('The saved workbook could not be read from its store, so changes to the Sheet are not saved until the page is loaded again.'));
        }
        shown.restore(saved);
        show();
    };

    return { canvas: shown, show, open };
};
