// Where Rikyu Builder keeps its workbook between visits (spec/gui-semantics.md,
// Sheet): a store of its own, apart from any language's session, so the
// workbook is saved alone and Rikyu Builder can stand apart from Ajisai.
//
// On the web it is the IndexedDB database `RikyuBuilderDB`, named apart from
// every other app's: an app served from another path of the same site shares
// the site's databases, and two apps writing one record would write over
// each other. In the desktop app it is one JSON file in the app's data
// folder. Either holds one workbook, `current`, so far.

/** What Rikyu Builder asks of the place its workbook is kept. */
export interface BookStore {
    /** The workbook kept, as saved (read back as untrusted), or null when none is. */
    readonly load: () => Promise<unknown>;
    readonly save: (book: unknown) => Promise<void>;
}

export const BOOK_DATABASE = 'RikyuBuilderDB';
const BOOK_DATABASE_VERSION = 1;
const BOOKS = 'books';
/** The key of the one workbook kept so far. */
const CURRENT = 'current';

interface StoredBook {
    readonly key: string;
    readonly book: unknown;
    readonly updatedAt: string;
}

const settle = <T>(request: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

/** The workbook kept in the browser's IndexedDB, under `RikyuBuilderDB`. */
export const createIndexedDbBookStore = (factory: () => IDBFactory = () => indexedDB): BookStore => {
    let opening: Promise<IDBDatabase> | null = null;
    const open = (): Promise<IDBDatabase> => {
        opening ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = factory().open(BOOK_DATABASE, BOOK_DATABASE_VERSION);
            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains(BOOKS)) {
                    request.result.createObjectStore(BOOKS, { keyPath: 'key' });
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => {
                opening = null;
                reject(request.error);
            };
        });
        return opening;
    };
    const books = async (mode: IDBTransactionMode): Promise<IDBObjectStore> =>
        (await open()).transaction([BOOKS], mode).objectStore(BOOKS);
    return {
        load: async () => {
            const stored = (await settle((await books('readonly')).get(CURRENT))) as StoredBook | undefined;
            return stored?.book ?? null;
        },
        save: async (book) => {
            const stored: StoredBook = { key: CURRENT, book, updatedAt: new Date().toISOString() };
            await settle((await books('readwrite')).put(stored));
        }
    };
};

/** The few calls of the desktop app's file system the store makes (`@tauri-apps/plugin-fs`). */
export interface AppDataFiles {
    readonly exists: (name: string) => Promise<boolean>;
    readonly read: (name: string) => Promise<string>;
    readonly write: (name: string, text: string) => Promise<void>;
}

export const BOOK_FILE = 'rikyu-builder-workbook.json';

/** The workbook kept in one JSON file in the desktop app's data folder. */
export const createFileBookStore = (files: AppDataFiles): BookStore => ({
    load: async () => {
        if (!(await files.exists(BOOK_FILE))) return null;
        try {
            const parsed: unknown = JSON.parse(await files.read(BOOK_FILE));
            if (parsed === null || typeof parsed !== 'object') return null;
            return (parsed as Partial<StoredBook>).book ?? null;
        } catch (error) {
            // A file cut short is no workbook, as an unreadable record is on the web.
            console.warn(`${BOOK_FILE} is not JSON; starting without a saved workbook:`, error);
            return null;
        }
    },
    save: async (book) => {
        const stored: StoredBook = { key: CURRENT, book, updatedAt: new Date().toISOString() };
        await files.write(BOOK_FILE, JSON.stringify(stored, null, 2));
    }
});

/**
 * The workbook to open: the one the store keeps, or, when it keeps none, the
 * one saved before Rikyu Builder had a store of its own (`earlier`, handed
 * over by the app it was saved with), which is then kept in the store. A
 * workbook already in the store is never written over by an earlier one.
 * `carried` says whether the earlier one was kept now.
 */
export const openBook = async (store: BookStore, earlier: unknown): Promise<{ book: unknown; carried: boolean }> => {
    const kept = await store.load();
    if (kept !== null && kept !== undefined) return { book: kept, carried: false };
    if (earlier === null || earlier === undefined) return { book: null, carried: false };
    await store.save(earlier);
    return { book: earlier, carried: true };
};

/** How long after a change the workbook is saved, so a drag is saved once, not at every square. */
const SAVE_DELAY_MS = 400;

/**
 * Saves the workbook `read` gives a little after each change asked for, and
 * at once when the page is hidden or left, so no change made in the delay is
 * lost. A failing save is told once (`failed`), not at every change after it.
 */
export const createBookSaver = (
    store: BookStore,
    read: () => unknown,
    failed: (error: unknown) => void
): { readonly request: () => void; readonly flush: () => Promise<void> } => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let told = false;
    const flush = async (): Promise<void> => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        try {
            await store.save(read());
        } catch (error) {
            console.error('Failed to save the workbook:', error);
            if (!told) failed(error);
            told = true;
        }
    };
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') void flush();
        });
        window.addEventListener('pagehide', () => void flush());
    }
    return {
        request: () => {
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
        },
        flush
    };
};

/** What a workbook file says it is, so a file of anything else is refused. */
export const WORKBOOK_FILE_FORMAT = 'rikyu-builder-workbook';
const WORKBOOK_FILE_VERSION = 1;

export interface WorkbookFile {
    readonly format: typeof WORKBOOK_FILE_FORMAT;
    readonly version: number;
    readonly book: unknown;
}

/** The workbook as a file holds it. */
export const toWorkbookFile = (book: unknown): WorkbookFile => ({
    format: WORKBOOK_FILE_FORMAT,
    version: WORKBOOK_FILE_VERSION,
    book
});

/** A workbook file's text read back: its workbook, or why it is not one. */
export const readWorkbookFile = (text: string): { book: unknown } | { error: string } => {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return { error: 'The file is not JSON.' };
    }
    if (parsed === null || typeof parsed !== 'object') return { error: 'The file holds no workbook.' };
    const file = parsed as Partial<WorkbookFile>;
    if (file.format !== WORKBOOK_FILE_FORMAT) return { error: 'The file is not a Rikyu Builder workbook.' };
    if (typeof file.version !== 'number' || file.version > WORKBOOK_FILE_VERSION) {
        return { error: 'The workbook was saved by a newer Rikyu Builder.' };
    }
    const book = file.book as { sheets?: unknown } | null | undefined;
    if (book === null || typeof book !== 'object' || !Array.isArray(book.sheets)) return { error: 'The file holds no workbook.' };
    return { book };
};
