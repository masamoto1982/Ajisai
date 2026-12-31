#!/usr/bin/env bash
# Builds Rikyu Builder's Scheme guest: Chibi-Scheme compiled to WebAssembly
# with Emscripten, driven by src/guests/scheme/chibi/rikyu.c, written to
# src/guests/scheme/generated/ (chibi.mjs and chibi.wasm, committed, as the
# build needs Emscripten). Run again only when the pinned Chibi-Scheme
# commit, the driver, bignum.patch, or the libraries a formula imports change.
#
#   Needs: emcc on PATH (Emscripten 7.0.5 built the committed files;
#   https://emscripten.org/docs/getting_started/downloads.html), git, make, cc.
set -euo pipefail

CHIBI_REPO=https://github.com/ashinn/chibi-scheme.git
CHIBI_COMMIT=56295fae015e25f790f6a71b8ae64643ec663df0   # 0.12.0 and later, 2026-12-27

ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/src/guests/scheme/generated"
WORK=${CHIBI_WORK:-$(mktemp -d)}

command -v emcc >/dev/null || { echo "emcc not found: install and activate the Emscripten SDK first" >&2; exit 1; }

# The Scheme files the engine reads: the libraries the driver and the
# sandbox import (src/guests/scheme/driver.scm), with what they import in
# turn. (rikyu builder) itself is written into the engine's files when it
# starts, so it is not among them.
LIBS=(
  lib/init-7.scm lib/meta-7.scm
  lib/chibi/ast.scm lib/chibi/ast.sld lib/chibi/char-set/base.sld lib/chibi/char-set/full.scm
  lib/chibi/char-set/full.sld lib/chibi/equiv.scm lib/chibi/equiv.sld lib/chibi/io.sld lib/chibi/io/io.scm
  lib/chibi/iset/base.scm lib/chibi/iset/base.sld lib/chibi/string.scm lib/chibi/string.sld
  lib/scheme/base.sld lib/scheme/case-lambda.sld lib/scheme/char.sld lib/scheme/char/case-offsets.scm
  lib/scheme/char/full.scm lib/scheme/char/special-casing.scm lib/scheme/complex.sld lib/scheme/cxr.scm
  lib/scheme/cxr.sld lib/scheme/define-values.scm lib/scheme/digit-value.scm lib/scheme/eval.sld
  lib/scheme/extras.scm lib/scheme/inexact.scm lib/scheme/inexact.sld lib/scheme/lazy.sld
  lib/scheme/misc-macros.scm lib/scheme/read.sld lib/scheme/write.sld
  lib/srfi/1.sld lib/srfi/1/alists.scm lib/srfi/1/constructors.scm lib/srfi/1/deletion.scm lib/srfi/1/fold.scm
  lib/srfi/1/lset.scm lib/srfi/1/misc.scm lib/srfi/1/predicates.scm lib/srfi/1/search.scm lib/srfi/1/selectors.scm
  lib/srfi/11.sld lib/srfi/151.sld lib/srfi/151/bitwise.scm lib/srfi/16.sld lib/srfi/38.scm lib/srfi/38.sld
  lib/srfi/39.sld lib/srfi/39/syntax.scm lib/srfi/69.sld lib/srfi/69/interface.scm lib/srfi/69/type.scm
  lib/srfi/9.scm lib/srfi/9.sld lib/srfi/95.sld lib/srfi/95/sort.scm
)

if [ ! -d "$WORK/chibi-scheme/.git" ]; then
  git clone --quiet "$CHIBI_REPO" "$WORK/chibi-scheme"
fi
cd "$WORK/chibi-scheme"
git fetch --quiet origin "$CHIBI_COMMIT" || true
git checkout --quiet "$CHIBI_COMMIT"
# Rikyu Builder's change to Chibi's long numbers (bignum.patch): division by
# Knuth's Algorithm D, a greatest common divisor that allocates nothing per
# step, and a count of the work done on them, so a formula's limit holds.
git checkout --quiet -- bignum.c sexp.c include/chibi/bignum.h
git apply "$ROOT/src/guests/scheme/chibi/bignum.patch"

FEATURES="--features chibi,threads,emscripten,wasm32,little-endian"
FLAGS="-DSEXP_USE_FIXED_CHUNK_SIZE_HEAPS=1 -DSEXP_USE_STRICT_TOPLEVEL_BINDINGS=1 -DSEXP_USE_ALIGNED_BYTECODE=1 -DSEXP_USE_STATIC_LIBS=1 -DSEXP_USE_STATIC_LIBS_NO_INCLUDE=0"

# A native Chibi, only to write out the C of the libraries above (clibs.c).
make --quiet distclean >/dev/null 2>&1 || true
make --quiet chibi-scheme-emscripten
# Chibi's own rule writes the C of every library (from its .stub files) and a
# clibs.c linking them all; clibs.c is then written again for ours alone.
emmake make --quiet PLATFORM=emscripten CHIBI_DEPENDENCIES= CHIBI="CHIBI_IGNORE_SYSTEM_PATH=1 CHIBI_MODULE_PATH=lib ./chibi-scheme-emscripten" \
  FEATURES="--features chibi,threads,emscripten,wasm32,little-endian" PREFIX= SEXP_USE_DL=0 clibs.c
printf '%s\n' "${LIBS[@]}" | grep '\.sld$' \
  | CHIBI_IGNORE_SYSTEM_PATH=1 CHIBI_MODULE_PATH=lib ./chibi-scheme-emscripten -q tools/chibi-genstatic $FEATURES > clibs.c

# The library, compiled to WebAssembly with those libraries' C linked in.
emmake make --quiet PLATFORM=emscripten CHIBI_DEPENDENCIES= CHIBI="CHIBI_IGNORE_SYSTEM_PATH=1 CHIBI_MODULE_PATH=lib ./chibi-scheme-emscripten" \
  FEATURES="$FEATURES" PREFIX= CFLAGS=-O2 SEXP_USE_DL=0 CPPFLAGS="$FLAGS" libchibi-scheme.a

EMBED=()
for file in "${LIBS[@]}"; do EMBED+=(--embed-file "$file@/$file"); done

mkdir -p "$OUT"
emcc -O2 -Iinclude $FLAGS -DSEXP_USE_INTTYPES -DSEXP_USE_DL=0 -c "$ROOT/src/guests/scheme/chibi/rikyu.c" -o rikyu.o
emcc -O2 libchibi-scheme.a rikyu.o -o "$OUT/chibi.mjs" \
  -s MODULARIZE=1 -s EXPORT_ES6=1 -s ENVIRONMENT=web,node \
  -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=1gb \
  -s EXPORTED_FUNCTIONS=_rb_init,_rb_eval -s 'EXPORTED_RUNTIME_METHODS=["cwrap","FS"]' \
  "${EMBED[@]}"
echo "Wrote $OUT/chibi.mjs and $OUT/chibi.wasm"
