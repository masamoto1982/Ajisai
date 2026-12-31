// How the Rikyu Builder Reference (public/docs/rikyu-builder/) hands a sample
// over: its 「Rikyu Builderで開く」 links carry the sample as a workbook file,
// which the app opens as a project of its own (src/rikyu-builder/SPECIFICATION.md,
// The app: the Reference button).

import { readWorkbookFile } from './book-store';

/**
 * How the Rikyu Builder Reference's 「Rikyu Builderで開く」 links hand a sample
 * over: `<app-url>#book=<encoded workbook file>&name=<encoded project name>`,
 * the workbook file as Save workbook… writes one. It opens as a project of
 * its own beside the others, so trying a sample never touches a workbook.
 */
export const RIKYU_SAMPLE_HASH_MARKER = '#book=';

/** A sample's workbook and project name read from `hash`, or null when it holds none. */
export const readSampleHash = (hash: string): { book: unknown; name: string } | null => {
    if (!hash.startsWith(RIKYU_SAMPLE_HASH_MARKER)) return null;
    const [encodedBook, encodedName = ''] = hash.slice(RIKYU_SAMPLE_HASH_MARKER.length).split('&name=');
    try {
        const read = readWorkbookFile(decodeURIComponent(encodedBook ?? ''));
        if ('error' in read) return null;
        return { book: read.book, name: decodeURIComponent(encodedName) };
    } catch {
        return null;
    }
};
