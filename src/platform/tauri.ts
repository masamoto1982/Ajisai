// The Tauri host: the native dialogs and filesystem for file I/O.

import type { FileIO, OpenResult, SaveResult } from './index';
import { formatJsonDocument } from './web';
import { createFileBookStore, type BookStore } from '../rikyu-builder/book-store';

// Resolved only at runtime inside the Tauri WebView; `@vite-ignore` keeps the
// web build from trying to bundle the Tauri SDK.
const dynamicImport = (specifier: string): Promise<any> =>
    import(/* @vite-ignore */ specifier);

export class TauriFileIO implements FileIO {
    async saveJson(defaultName: string, data: unknown): Promise<SaveResult> {
        const [{ save }, { writeTextFile }] = await Promise.all([
            dynamicImport('@tauri-apps/plugin-dialog'),
            dynamicImport('@tauri-apps/plugin-fs')
        ]);

        const path = await save({
            defaultPath: defaultName,
            filters: [{ name: 'JSON', extensions: ['json'] }]
        });

        if (!path) {
            throw new Error('Save cancelled');
        }

        await writeTextFile(path, formatJsonDocument(data));
        // The name the user chose in the dialog, not the one it was offered.
        return { filename: path.split(/[\\/]/).pop() ?? defaultName };
    }

    async openJsonFile(): Promise<OpenResult | null> {
        const [{ open }, { readTextFile }] = await Promise.all([
            dynamicImport('@tauri-apps/plugin-dialog'),
            dynamicImport('@tauri-apps/plugin-fs')
        ]);

        const selected = await open({
            multiple: false,
            filters: [{ name: 'JSON', extensions: ['json'] }]
        });

        if (!selected || Array.isArray(selected)) {
            return null;
        }

        const text = await readTextFile(selected);
        const filename = selected.split(/[\\/]/).pop() ?? 'import.json';
        return { filename, text };
    }
}

/** Rikyu Builder's workbook, in its own file in the app's data folder. */
export const createTauriBookStore = (): BookStore => createFileBookStore({
    exists: async (name) => {
        const { exists, BaseDirectory } = await dynamicImport('@tauri-apps/plugin-fs');
        return exists(name, { baseDir: BaseDirectory.AppData });
    },
    read: async (name) => {
        const { readTextFile, BaseDirectory } = await dynamicImport('@tauri-apps/plugin-fs');
        return readTextFile(name, { baseDir: BaseDirectory.AppData });
    },
    write: async (name, text) => {
        const { writeTextFile, BaseDirectory } = await dynamicImport('@tauri-apps/plugin-fs');
        await writeTextFile(name, text, { baseDir: BaseDirectory.AppData });
    }
});
