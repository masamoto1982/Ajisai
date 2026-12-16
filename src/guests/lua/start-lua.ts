// Starts Lua in the browser: wasmoon's WebAssembly is served as one of the
// app's own files, and the notices its makers are owed (wasmoon, Lua,
// Emscripten's runtime and musl, all MIT) beside it.

/*! Rikyu Builder's Lua guest bundles wasmoon (c) 2023 Gabriel Francisco and runs Lua (c) 1994-2026 Lua.org, PUC-Rio, with the Emscripten runtime and musl, all under the MIT License: see vendor/wasmoon/LICENSE.txt */

import wasmUrl from 'wasmoon/dist/glue.wasm?url';
import type { GuestLanguage } from '../../rikyu-builder/guest-language';
import { loadLuaGuest } from './lua-guest';

export const LUA_CREDIT = {
    text: 'Lua 5.4 © 1994–2026 Lua.org, PUC-Rio · wasmoon © 2023 Gabriel Francisco',
    href: 'vendor/wasmoon/LICENSE.txt'
} as const;

export const startLua = (): Promise<GuestLanguage> => loadLuaGuest(wasmUrl, LUA_CREDIT);
