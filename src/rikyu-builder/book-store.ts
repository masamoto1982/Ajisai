// Where Rikyu Builder keeps its projects between visits (src/rikyu-builder/SPECIFICATION.md):
// a store of its own, apart from any language's session, so the
// workbooks are saved alone and Rikyu Builder can stand apart from Ajisai.
//
// A project is one workbook with a name. The store keeps every project and
// which of them was shown last, so the app opens on it again.
//
// On the web it is the IndexedDB database `RikyuBuilderDB`, named apart from
// every other app's: an app served from another path of the same site shares
// the site's databases, and two apps writing one record would write over
// each other. In the desktop app it is one JSON file in the app's data
// folder. A store kept before projects held one workbook under the key
// `current`; it is read as a project of that key with no name yet.

import { savedSheetCount } from './card-model';

/** A project as the project list shows it, without its workbook. */
export interface ProjectSummary {
    readonly key: string;
    /** Its name, or '' for the workbook kept before projects had names. */
    readonly name: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

/** What Rikyu Builder asks of the place its projects are kept. */
export interface BookStore {
    /** Every project kept, in the order they were made. */
    readonly list: () => Promise<ProjectSummary[]>;
    /** A project's workbook, as saved (read back as untrusted), or null when none is kept under `key`. */
    readonly load: (key: string) => Promise<unknown>;
    /** Saves a project's workbook, making the project, named `name`, when none is kept under `key`. */
    readonly save: (key: string, book: unknown, name?: string) => Promise<void>;
    readonly rename: (key: string, name: string) => Promise<void>;
    readonly remove: (key: string) => Promise<void>;
    /** The project shown last, or null when none was. */
    readonly shown: () => Promise<string | null>;
    readonly setShown: (key: string) => Promise<void>;
}

export const BOOK_DATABASE = 'RikyuBuilderDB';
const BOOK_DATABASE_VERSION = 2;
const BOOKS = 'books';
/** Which project was shown last, kept apart from the workbooks. */
const META = 'meta';
const SHOWN = 'shown';
/** The key of the one workbook kept before projects. */
export const LEGACY_KEY = 'current';

interface StoredBook {
    readonly key: string;
    readonly name?: string;
    readonly book: unknown;
    readonly createdAt?: string;
    readonly updatedAt: string;
}

const summaryOf = (stored: StoredBook): ProjectSummary => ({
    key: stored.key,
    name: typeof stored.name === 'string' ? stored.name : '',
    createdAt: stored.createdAt ?? stored.updatedAt,
    updatedAt: stored.updatedAt
});

const inOrderMade = (summaries: ProjectSummary[]): ProjectSummary[] =>
    summaries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));

/** The record a save writes: the project's name and when it was made kept from `before`, if it was kept. */
const nextRecord = (before: StoredBook | undefined, key: string, book: unknown, name: string | undefined): StoredBook => {
    const now = new Date().toISOString();
    return {
        key,
        name: before?.name ?? name ?? '',
        book,
        createdAt: before?.createdAt ?? before?.updatedAt ?? now,
        updatedAt: now
    };
};

const settle = <T>(request: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

/**
 * The projects kept in the browser's IndexedDB, under `RikyuBuilderDB`.
 * `blocked` is told when another tab of the app, still on an older version,
 * holds the database open so it cannot be brought up to this one: nothing is
 * read or saved until that tab is closed or reloaded.
 */
export const BOOK_STORE_BLOCKED = 'rikyu-builder-store-blocked';
export const createIndexedDbBookStore = (
    factory: () => IDBFactory = () => indexedDB,
    blocked: () => void = () => { window.dispatchEvent(new Event(BOOK_STORE_BLOCKED)); }
): BookStore => {
    let opening: Promise<IDBDatabase> | null = null;
    const open = (): Promise<IDBDatabase> => {
        opening ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = factory().open(BOOK_DATABASE, BOOK_DATABASE_VERSION);
            request.onblocked = () => blocked();
            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains(BOOKS)) {
                    request.result.createObjectStore(BOOKS, { keyPath: 'key' });
                }
                if (!request.result.objectStoreNames.contains(META)) {
                    request.result.createObjectStore(META, { keyPath: 'key' });
                }
            };
            request.onsuccess = () => {
                // A newer version of the app opened in another tab is let in:
                // this tab lets go, and opens the database again when next it reads or saves.
                request.result.onversionchange = () => {
                    request.result.close();
                    opening = null;
                };
                resolve(request.result);
            };
            request.onerror = () => {
                opening = null;
                reject(request.error);
            };
        });
        return opening;
    };
    const store = async (name: string, mode: IDBTransactionMode): Promise<IDBObjectStore> =>
        (await open()).transaction([name], mode).objectStore(name);
    const get = async (key: string): Promise<StoredBook | undefined> =>
        (await settle((await store(BOOKS, 'readonly')).get(key))) as StoredBook | undefined;
    return {
        list: async () => {
            // Each workbook is read whole with its name; a person keeps few enough projects for that.
            const all = (await settle((await store(BOOKS, 'readonly')).getAll())) as StoredBook[];
            return inOrderMade(all.map(summaryOf));
        },
        load: async (key) => (await get(key))?.book ?? null,
        save: async (key, book, name) => {
            const before = await get(key);
            await settle((await store(BOOKS, 'readwrite')).put(nextRecord(before, key, book, name)));
        },
        rename: async (key, name) => {
            const before = await get(key);
            if (before) await settle((await store(BOOKS, 'readwrite')).put({ ...before, name }));
        },
        remove: async (key) => {
            await settle((await store(BOOKS, 'readwrite')).delete(key));
        },
        shown: async () => {
            const record = (await settle((await store(META, 'readonly')).get(SHOWN))) as { value?: unknown } | undefined;
            return typeof record?.value === 'string' ? record.value : null;
        },
        setShown: async (key) => {
            await settle((await store(META, 'readwrite')).put({ key: SHOWN, value: key }));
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

/** What the desktop app's file holds: every project, and which was shown last. */
interface StoredProjects {
    readonly version: 2;
    readonly shown: string | null;
    readonly books: readonly StoredBook[];
}

/** The projects kept in one JSON file in the desktop app's data folder. */
export const createFileBookStore = (files: AppDataFiles): BookStore => {
    const read = async (): Promise<StoredProjects> => {
        const none: StoredProjects = { version: 2, shown: null, books: [] };
        if (!(await files.exists(BOOK_FILE))) return none;
        try {
            const parsed: unknown = JSON.parse(await files.read(BOOK_FILE));
            if (parsed === null || typeof parsed !== 'object') return none;
            const kept = parsed as Partial<StoredProjects> & Partial<StoredBook>;
            if (Array.isArray(kept.books)) return { version: 2, shown: typeof kept.shown === 'string' ? kept.shown : null, books: kept.books };
            // The file kept before projects: one workbook, `current`.
            if (kept.book === undefined || kept.book === null) return none;
            return { version: 2, shown: null, books: [{ key: LEGACY_KEY, book: kept.book, updatedAt: kept.updatedAt ?? new Date().toISOString() }] };
        } catch (error) {
            // A file cut short is no workbook, as an unreadable record is on the web.
            console.warn(`${BOOK_FILE} is not JSON; starting without a saved workbook:`, error);
            return none;
        }
    };
    // Every change reads the file and writes it whole, one after another, so two saves never write over each other.
    let queue: Promise<unknown> = Promise.resolve();
    const change = (edit: (kept: StoredProjects) => StoredProjects): Promise<void> => {
        const next = queue.then(async () => {
            await files.write(BOOK_FILE, JSON.stringify(edit(await read()), null, 2));
        });
        queue = next.catch(() => undefined);
        return next;
    };
    return {
        list: async () => inOrderMade((await read()).books.map(summaryOf)),
        load: async (key) => (await read()).books.find((each) => each.key === key)?.book ?? null,
        save: (key, book, name) => change((kept) => {
            const before = kept.books.find((each) => each.key === key);
            const record = nextRecord(before, key, book, name);
            return { ...kept, books: before ? kept.books.map((each) => (each === before ? record : each)) : [...kept.books, record] };
        }),
        rename: (key, name) => change((kept) => ({ ...kept, books: kept.books.map((each) => (each.key === key ? { ...each, name } : each)) })),
        remove: (key) => change((kept) => ({ ...kept, books: kept.books.filter((each) => each.key !== key) })),
        shown: async () => (await read()).shown,
        setShown: (key) => change((kept) => ({ ...kept, shown: key }))
    };
};

/** How long after a change the workbook is saved, so a drag is saved once, not at every square. */
const SAVE_DELAY_MS = 400;

/**
 * Saves the project's workbook `read` gives a little after each change asked for, and
 * at once when the page is hidden or left, so no change made in the delay is
 * lost. A failing save is told once (`failed`), not at every change after it.
 */
export const createBookSaver = (
    store: BookStore,
    read: () => { readonly key: string; readonly book: unknown } | null,
    failed: (error: unknown) => void
): { readonly request: () => void; readonly flush: () => Promise<void> } => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let told = false;
    const flush = async (): Promise<void> => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        try {
            const project = read();
            if (project) await store.save(project.key, project.book);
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
const WORKBOOK_FILE_VERSION = 2;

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
    // A workbook is one tree of shapes, its sheets the outermost shape's children; one saved before that holds `sheets`.
    const book = file.book as { sheets?: unknown; book?: { children?: unknown } } | null | undefined;
    if (book === null || typeof book !== 'object' || !(Array.isArray(book.sheets) || Array.isArray(book.book?.children))) return { error: 'The file holds no workbook.' };
    // A workbook of which no sheet can be read (today's form without its `format`, say) is refused, not opened blank (R-7).
    if (savedSheetCount(book) === 0) return { error: 'The file holds no workbook.' };
    return { book };
};
