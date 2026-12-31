# Third-Party Licenses

Ajisai itself is licensed under the MIT License (see [`LICENSE`](LICENSE)).

This document lists the third-party software that Ajisai **redistributes** —
i.e. components that ship inside a built artifact (the web bundle, the
self-hosted `public/vendor/` assets, the WebAssembly module, or the Tauri
desktop binary). Build-time-only tools that are **not** redistributed are
listed separately at the end.

Almost all redistributed dependencies are under permissive licenses (MIT,
Apache-2.0, BSD, ISC, Zlib, Unicode) and impose no source-disclosure
obligation on Ajisai. There are no strong-copyleft (GPL/LGPL) dependencies.

---

## Web / front-end (shipped in the web bundle and `public/vendor/`)

### KaTeX 0.17.0 — MIT License

Self-hosted at [`public/vendor/katex/`](public/vendor/katex/) and also bundled
into the web build via `import katex from 'katex'`
(`src/gui/output-display-renderer.ts`). This includes `katex.min.js`,
`katex.min.css`, `contrib/auto-render.min.js`, and the `KaTeX_*.woff2` webfonts.

> The MIT License (MIT)
>
> Copyright (c) 2013-2020 Khan Academy and other contributors
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

Canonical text: <https://github.com/KaTeX/KaTeX/blob/main/LICENSE>.
A copy also ships next to the assets at
[`public/vendor/katex/LICENSE`](public/vendor/katex/LICENSE).

### coi-serviceworker technique — MIT License

[`public/coi-serviceworker.js`](public/coi-serviceworker.js) is an original,
header-only reimplementation of the cross-origin-isolation service-worker
technique popularised by Guido Zuidhof's
[`coi-serviceworker`](https://github.com/gzuidhof/coi-serviceworker) (MIT).
It is not a copy of the upstream source; the attribution is retained in the
file's header comment.

### Lua guest: wasmoon 1.16.0, Lua 5.4, Emscripten runtime, musl — MIT License

Rikyu Builder runs formulas written in Lua with [wasmoon](https://github.com/ceifa/wasmoon)
(`src/guests/lua/`), fetched only when a workbook's formulas are written in
Lua: its JavaScript is bundled into a chunk of the web build and its
`glue.wasm` is emitted beside it. `glue.wasm` is the official Lua
interpreter compiled by Emscripten, so it also carries Emscripten's runtime
and the musl C library Emscripten ships. Each is under the MIT License, whose
text is the same as KaTeX's above but for the copyright line:

| Component | Copyright |
| --- | --- |
| wasmoon | Copyright (c) 2023 Gabriel Francisco |
| Lua 5.4 | Copyright (C) 1994-2026 Lua.org, PUC-Rio. |
| Emscripten runtime (MIT, also offered under University of Illinois/NCSA) | Copyright (c) 2010-2014 Emscripten authors, see AUTHORS file. |
| musl libc | Copyright (C) 2005-2020 Rich Felker, et al. |

The four notices in full ship with the app at
[`public/vendor/wasmoon/LICENSE.txt`](public/vendor/wasmoon/LICENSE.txt), and
the back of every sheet names Lua and wasmoon with a link to that file while
a workbook's formulas are written in Lua. Lua.org asks for exactly this: its
copyright notice somewhere in the product or its documentation
(<https://www.lua.org/license.html>).

### Scheme guest: Chibi-Scheme 0.12.0 — BSD-style license; Emscripten runtime, musl — MIT License

Rikyu Builder runs formulas written in Scheme with [Chibi-Scheme](https://github.com/ashinn/chibi-scheme)
(`src/guests/scheme/`), fetched only when a sheet's formulas are written in
Scheme. `scripts/build-scheme-wasm.sh` compiles Chibi-Scheme at a pinned
commit, changed by `src/guests/scheme/chibi/bignum.patch` (faster
long-number division, multiplication and fractions, and a count of their
work), with Emscripten into `chibi.mjs` (bundled into a chunk of the web
build) and `chibi.wasm` (emitted beside it, holding the Scheme libraries
the build lists), so they also carry Emscripten's runtime and the musl C
library Emscripten ships.

| Component | License | Copyright |
| --- | --- | --- |
| Chibi-Scheme | BSD-style (3-clause) | Copyright (c) 2009-2021 Alex Shinn |
| Chibi-Scheme `gc_heap.c` | same as Chibi-Scheme | Copyright (c) 2016 Chris Walsh |
| Emscripten runtime (MIT, also offered under University of Illinois/NCSA) | MIT | Copyright (c) 2010-2014 Emscripten authors, see AUTHORS file. |
| musl libc | MIT | Copyright (C) 2005-2020 Rich Felker, et al. |

The notices in full ship with the app at
[`public/vendor/chibi-scheme/LICENSE.txt`](public/vendor/chibi-scheme/LICENSE.txt), and
the back of every sheet written in Scheme names Chibi-Scheme with a link to
that file, as the BSD license asks of binary redistributions.

### Joining shapes: polygon-clipping 0.15.7 and splaytree 3.2.4 — MIT License; robust-predicates 3.0.3 — Unlicense

Rikyu Builder joins shapes laid over one another (union, overlap, cut,
leave out the overlaps) with [polygon-clipping](https://github.com/mfogel/polygon-clipping)
(`src/rikyu-builder/drawing.ts`), bundled into the web build with the two
libraries it uses: [splaytree](https://github.com/w8r/splay-tree) (MIT) and
[robust-predicates](https://github.com/mourner/robust-predicates)
(Unlicense, public domain; a port of Jonathan Shewchuk's public-domain
predicates). The MIT License's text is the same as KaTeX's above but for the
copyright lines:

| Component | Copyright |
| --- | --- |
| polygon-clipping | Copyright (c) 2018 Mike Fogel; portions from martinez, Copyright (c) 2016 Alexander Milevski |
| splaytree | Copyright (c) Alexander Milevski |
| robust-predicates | Released into the public domain (Unlicense) by Vladimir Agafonkin |

The three notices in full ship with the app at
[`public/vendor/polygon-clipping/LICENSE.txt`](public/vendor/polygon-clipping/LICENSE.txt).
splaytree's package states the MIT License and its author but carries no
license file of its own, so its notice there is the MIT License's text with
that author's name.

---

## Desktop application (shipped in the Tauri binary)

The desktop build links the following crates. Each is dual-licensed
**MIT OR Apache-2.0** unless noted; the canonical license texts are those
published with each crate on <https://crates.io> / its source repository.

| Component | License (SPDX) |
| --- | --- |
| `tauri`, `tauri-build` | MIT OR Apache-2.0 |
| `tauri-plugin-fs` | MIT OR Apache-2.0 |
| `tauri-plugin-dialog` | MIT OR Apache-2.0 |
| `tauri-plugin-store` | MIT OR Apache-2.0 |
| `@tauri-apps/api`, `@tauri-apps/plugin-*` (JS) | MIT OR Apache-2.0 |



---

## Core interpreter (shipped in the WebAssembly module and the desktop binary)

Rust crates linked into `ajisai-core` (`rust/Cargo.toml`):

| Crate | License (SPDX) |
| --- | --- |
| `serde`, `serde_json` | MIT OR Apache-2.0 |
| `num-bigint`, `num-traits`, `num-integer` | MIT OR Apache-2.0 |
| `lazy_static` | MIT OR Apache-2.0 |
| `smallvec` | MIT OR Apache-2.0 |
| `wasm-bindgen`, `wasm-bindgen-futures`, `js-sys`, `web-sys` | MIT OR Apache-2.0 |
| `serde-wasm-bindgen` | MIT OR Apache-2.0 |
| `console_error_panic_hook` | MIT OR Apache-2.0 |
| `getrandom` | MIT OR Apache-2.0 |
| `mimalloc`, `libmimalloc-sys` (and the bundled mimalloc C library, © Microsoft) — native builds only, not the WebAssembly module | MIT |

The full text of the two licenses referenced above is available at:

- MIT: <https://opensource.org/license/mit>
- Apache-2.0: <https://www.apache.org/licenses/LICENSE-2.0>

To regenerate an authoritative, transitive attribution list for the Rust
side, run [`cargo-about`](https://github.com/EmbarkStudios/cargo-about) or
`cargo-bundle-licenses` against `rust/Cargo.lock` and `src-tauri/Cargo.lock`.

---

## Build-time only (NOT redistributed)

These are `devDependencies` / build tooling. Their own code is not included in
any shipped artifact, so they impose no attribution obligation on Ajisai's
distributed output. Listed here for completeness only.

| Tool | License |
| --- | --- |
| Vite | MIT |
| Vitest | MIT |
| TypeScript | Apache-2.0 |
| ESLint, `@typescript-eslint/*` | MIT |
| `ts-prune` | MIT |
| `@tauri-apps/cli` | MIT OR Apache-2.0 |
| `@types/node` | MIT |
