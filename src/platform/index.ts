// The platform seam: what the GUI asks of the host it runs in, and which of
// the two hosts (web page, Tauri WebView) is answering.
//
// The interfaces below are the contract; `web.ts` and `tauri.ts` are the two
// implementations of the parts that differ (file I/O and where Rikyu
// Builder keeps its workbook), and
// `getPlatform` assembles the adapter for the host `detectRuntimeKind`
// classifies. Everything the two hosts share — the runtime seam, the empty
// execution config — is built once here rather than copied per host.

import { createIndexedDbBookStore, type BookStore } from '../rikyu-builder/book-store';
import { TauriFileIO, createTauriBookStore } from './tauri';
import { WebFileIO } from './web';

export interface OpenResult {
    readonly filename: string;
    readonly text: string;
}

export interface SaveResult {
    readonly filename: string;
}

export interface FileIO {
    saveJson(defaultName: string, data: unknown): Promise<SaveResult>;
    openJsonFile(): Promise<OpenResult | null>;
}

export type RuntimeKind = 'web' | 'tauri';

export interface Runtime {
    onReady(callback: () => void): void;
}

/**
 * Host-configurable execution water levels (LANG.MACHINE.LIMITS).
 * These are runtime safety controls, not language semantics: a host may
 * raise or lower them without changing what any program means, and
 * conformance never depends on a particular value.
 */
export interface ExecutionConfig {
    /**
     * Execution step budget for one run. Positive integer; `undefined`
     * keeps the interpreter's own default (`DEFAULT_MAX_EXECUTION_STEPS`,
     * derived from the host time budget — see that constant's doc comment
     * for the derivation; the value is not restated on this side).
     */
    readonly stepLimit?: number;
}

export interface PlatformAdapter {
    readonly fileIO: FileIO;
    /** Where Rikyu Builder keeps its workbook, apart from the Ajisai session. */
    readonly bookStore: BookStore;
    readonly runtime: Runtime;
    /**
     * Where a platform surfaces host execution settings (LANG.MACHINE.LIMITS water levels).
     * Both current adapters return the empty config (all defaults); a Tauri
     * settings store or a web host embedding the playground fills this in.
     */
    readonly executionConfig: ExecutionConfig;
}

declare const __AJISAI_TARGET__: RuntimeKind;

export function detectRuntimeKind(): RuntimeKind {
    if (typeof __AJISAI_TARGET__ !== 'undefined' && __AJISAI_TARGET__ === 'tauri') {
        return 'tauri';
    }

    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
        return 'tauri';
    }

    return 'web';
}

const createPlatformAdapter = (
    fileIO: FileIO,
    bookStore: BookStore
): PlatformAdapter => ({
    fileIO,
    bookStore,
    // Host execution settings seam (LANG.MACHINE.LIMITS water levels). Empty = all
    // interpreter defaults; an embedding host (or a future Tauri settings
    // store) fills in e.g. stepLimit here.
    executionConfig: {},
    runtime: {
        onReady(callback: () => void): void {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', callback, { once: true });
                return;
            }
            callback();
        }
    }
});

let cachedPlatform: PlatformAdapter | null = null;

export function getPlatform(): PlatformAdapter {
    if (cachedPlatform) {
        return cachedPlatform;
    }

    cachedPlatform = detectRuntimeKind() === 'tauri'
        ? createPlatformAdapter(new TauriFileIO(), createTauriBookStore())
        : createPlatformAdapter(new WebFileIO(), createIndexedDbBookStore());

    return cachedPlatform;
}
