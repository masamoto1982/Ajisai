// Emscripten's module for Chibi-Scheme (scripts/build-scheme-wasm.sh): a factory for the engine.
declare const Chibi: (options?: object) => Promise<unknown>;
export default Chibi;
