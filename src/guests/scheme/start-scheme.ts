// Starts Scheme in the browser: Chibi-Scheme's WebAssembly is served as one
// of the app's own files, and the notices its makers are owed (Chibi-Scheme,
// BSD-style; Emscripten's runtime and musl, MIT) beside it.

/*! Rikyu Builder's Scheme guest runs Chibi-Scheme (c) 2009-2021 Alex Shinn, under a BSD-style license, compiled with Emscripten (its runtime and musl under the MIT License): see vendor/chibi-scheme/LICENSE.txt */

import wasmUrl from './generated/chibi.wasm?url';
import type { GuestLanguage } from '../../rikyu-builder/guest-language';
import { loadSchemeGuest } from './scheme-guest';

export const SCHEME_CREDIT = {
    text: 'Chibi-Scheme © 2009–2021 Alex Shinn',
    href: 'vendor/chibi-scheme/LICENSE.txt'
} as const;

export const startScheme = (): Promise<GuestLanguage> => loadSchemeGuest(wasmUrl, SCHEME_CREDIT);
