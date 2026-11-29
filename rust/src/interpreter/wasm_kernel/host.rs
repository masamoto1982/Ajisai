//! Compiling and running a generated function on the host's WebAssembly
//! engine, the Core's memory given to it as its own.

use js_sys::{Function, Object, Reflect, Uint8Array, WebAssembly};
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use wasm_bindgen::{JsCast, JsValue};

use super::{Answer, COMPILE_AFTER};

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
    /// How many elements each chain's walks have had, by its integer
    /// module's bytes.
    static SEEN: RefCell<HashMap<Vec<u8>, u64>> = RefCell::new(HashMap::new());
    /// Each compiled module's `run`, by its bytes, or `None` where the host
    /// refused it, which is not asked again.
    static COMPILED: RefCell<HashMap<Vec<u8>, Option<Function>>> = RefCell::new(HashMap::new());
}

/// Whether the chain named by `key` has walked [`COMPILE_AFTER`] elements,
/// this walk of `n` counted.
pub(super) fn ready(key: &[u8], n: usize) -> bool {
    SEEN.with(|seen| {
        let mut seen = seen.borrow_mut();
        if !seen.contains_key(key) {
            seen.insert(key.to_vec(), 0);
        }
        let walked = seen.get_mut(key).expect("inserted above");
        if *walked < COMPILE_AFTER {
            *walked = walked.saturating_add(n as u64);
        }
        *walked >= COMPILE_AFTER
    })
}

/// The `run` of the module `bytes`, compiled the first time it is asked for.
fn compiled(bytes: &[u8]) -> Option<Function> {
    COMPILED.with(|compiled| {
        let mut compiled = compiled.borrow_mut();
        if let Some(run) = compiled.get(bytes) {
            return run.clone();
        }
        let run = instantiate(bytes);
        compiled.insert(bytes.to_vec(), run.clone());
        run
    })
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

pub(super) fn run(bytes: &[u8], column: &[i64], seed: i64, scan: bool) -> Option<Answer> {
    let run = compiled(bytes)?;
    let mut out: Vec<i64> = if scan {
        vec![0; column.len()]
    } else {
        Vec::new()
    };
    let address = |p: *const i64| u32::try_from(p as usize).ok().map(JsValue::from);
    let args = js_sys::Array::of4(
        &address(column.as_ptr())?,
        &u32::try_from(column.len()).ok()?.into(),
        &seed.into(),
        &address(out.as_mut_ptr())?,
    );
    let answer = run.apply(&JsValue::NULL, &args).ok()?;
    let answer = i64::try_from(answer).ok()?;
    // The function wrote `out` through its address; nothing Rust can see.
    std::hint::black_box(&mut out);
    RUNS_SO_FAR.fetch_add(1, Ordering::Relaxed);
    Some(if scan {
        Answer::Scanned(out)
    } else {
        Answer::Folded(answer)
    })
}
