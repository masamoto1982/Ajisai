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

/// A chain's module: how many elements its walks have had, and once that
/// passes [`COMPILE_AFTER`], its compiled `run` (or `None` if the host
/// refused it, which is not asked again).
#[derive(Default)]
struct Kept {
    seen: u64,
    run: Option<Option<Function>>,
}

thread_local! {
    /// Each module, by its bytes.
    static KEPT: RefCell<HashMap<Vec<u8>, Kept>> = RefCell::new(HashMap::new());
}

/// Whether the module `bytes` is compiled, or now compiled because its walks
/// have passed [`COMPILE_AFTER`] elements with this one of `n`.
pub(super) fn ready(bytes: &[u8], n: usize) -> bool {
    KEPT.with(|kept| {
        let mut kept = kept.borrow_mut();
        if !kept.contains_key(bytes) {
            kept.insert(bytes.to_vec(), Kept::default());
        }
        let entry = kept.get_mut(bytes).expect("inserted above");
        if entry.run.is_none() {
            entry.seen = entry.seen.saturating_add(n as u64);
            if entry.seen < COMPILE_AFTER {
                return false;
            }
            entry.run = Some(instantiate(bytes));
        }
        matches!(entry.run, Some(Some(_)))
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
    let run = KEPT.with(|kept| kept.borrow().get(bytes)?.run.clone().flatten())?;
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
