//! Compiling and running a generated function on the host's WebAssembly
//! engine, the Core's memory given to it as its own.

use js_sys::{Function, Object, Reflect, Uint8Array, WebAssembly};
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use wasm_bindgen::{JsCast, JsValue};

static ENABLED: AtomicBool = AtomicBool::new(true);
static RUNS_SO_FAR: AtomicU32 = AtomicU32::new(0);

pub(super) fn runs() -> u32 {
    RUNS_SO_FAR.load(Ordering::Relaxed)
}

pub(super) fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

pub(super) fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::Relaxed);
}

thread_local! {
    /// Each module compiled once, by its bytes.
    static RUNS: RefCell<HashMap<Vec<u8>, Function>> = RefCell::new(HashMap::new());
}

/// The exports of `bytes` instantiated on the Core's memory.
fn exports_of(bytes: &[u8]) -> Option<Object> {
    let module = WebAssembly::Module::new(&Uint8Array::from(bytes).into()).ok()?;
    let core = Object::new();
    Reflect::set(&core, &"mem".into(), &wasm_bindgen::memory()).ok()?;
    let imports = Object::new();
    Reflect::set(&imports, &"core".into(), &core).ok()?;
    let instance = WebAssembly::Instance::new(&module, &imports).ok()?;
    Some(instance.exports())
}

fn instantiate(bytes: &[u8]) -> Option<Function> {
    let exports = exports_of(bytes)?;
    Reflect::get(&exports, &"run".into()).ok()?.dyn_into().ok()
}

thread_local! {
    /// The bounds module's `bounds` and its global `hi`, once compiled.
    static BOUNDS: Option<(Function, WebAssembly::Global)> = {
        let exports = exports_of(&super::emit::bounds_module());
        exports.and_then(|exports| {
            let bounds = Reflect::get(&exports, &"bounds".into()).ok()?.dyn_into().ok()?;
            let hi = Reflect::get(&exports, &"hi".into()).ok()?.dyn_into().ok()?;
            Some((bounds, hi))
        })
    };
}

/// The least and greatest element of a non-empty column, found by the bounds
/// module.
pub(super) fn bounds(column: &[i64]) -> Option<(i64, i64)> {
    let ptr = u32::try_from(column.as_ptr() as usize).ok()?;
    let len = u32::try_from(column.len()).ok()?;
    BOUNDS.with(|found| {
        let (bounds, hi) = found.as_ref()?;
        let lo = bounds
            .call2(&JsValue::NULL, &ptr.into(), &len.into())
            .ok()?;
        Some((i64::try_from(lo).ok()?, i64::try_from(hi.value()).ok()?))
    })
}

pub(super) fn run(bytes: &[u8], column: &[i64], seed: i64) -> Option<i64> {
    let run = RUNS.with(|runs| {
        if let Some(run) = runs.borrow().get(bytes) {
            return Some(run.clone());
        }
        let run = instantiate(bytes)?;
        runs.borrow_mut().insert(bytes.to_vec(), run.clone());
        Some(run)
    })?;
    let ptr = u32::try_from(column.as_ptr() as usize).ok()?;
    let len = u32::try_from(column.len()).ok()?;
    let answer = run
        .call3(&JsValue::NULL, &ptr.into(), &len.into(), &seed.into())
        .ok()?;
    let answer = i64::try_from(answer).ok()?;
    RUNS_SO_FAR.fetch_add(1, Ordering::Relaxed);
    Some(answer)
}
