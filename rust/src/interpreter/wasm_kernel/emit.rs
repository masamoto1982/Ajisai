//! The WebAssembly encoding of a chain: one module importing the Core's
//! memory as `core.mem` and exporting `run(ptr: i32, n: i32, seed: i64, out:
//! i32) -> i64`, which folds the `n` integers at `ptr` (little-endian `i64`s)
//! through the lowered map program and then the lowered fold program
//! (`lower`), from `seed`, and for a `SCAN` stores each accumulator at `out`.

use super::lower::{Arg, Line, Program, Step};

const I32: u8 = 0x7f;
const I64: u8 = 0x7e;

// The opcodes used, by their names in the WebAssembly specification.
const BLOCK: u8 = 0x02;
const LOOP: u8 = 0x03;
const VOID: u8 = 0x40;
const BR: u8 = 0x0c;
const BR_IF: u8 = 0x0d;
const END: u8 = 0x0b;
const SELECT: u8 = 0x1b;
const LOCAL_GET: u8 = 0x20;
const LOCAL_SET: u8 = 0x21;
const LOCAL_TEE: u8 = 0x22;
const GLOBAL_SET: u8 = 0x24;
const I64_LOAD: u8 = 0x29;
const I64_STORE: u8 = 0x37;
const I64_NE: u8 = 0x52;
const I32_AND: u8 = 0x71;
const I64_DIV_S: u8 = 0x7f;
const I64_REM_S: u8 = 0x81;
const I64_XOR: u8 = 0x85;
const I64_EXTEND_I32_U: u8 = 0xad;
const I32_CONST: u8 = 0x41;
const I64_CONST: u8 = 0x42;
const I32_GE_U: u8 = 0x4f;
const I64_LT_S: u8 = 0x53;
const I64_GT_S: u8 = 0x55;
const I32_ADD: u8 = 0x6a;
const I32_SHL: u8 = 0x74;
const I64_SHL: u8 = 0x86;
const I64_ADD: u8 = 0x7c;
const I64_SUB: u8 = 0x7d;
const I64_MUL: u8 = 0x7e;

fn uleb(out: &mut Vec<u8>, mut v: u64) {
    loop {
        let byte = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 {
            out.push(byte);
            return;
        }
        out.push(byte | 0x80);
    }
}

fn sleb(out: &mut Vec<u8>, mut v: i64) {
    loop {
        let byte = (v & 0x7f) as u8;
        v >>= 7;
        let done = (v == 0 && byte & 0x40 == 0) || (v == -1 && byte & 0x40 != 0);
        out.push(if done { byte } else { byte | 0x80 });
        if done {
            return;
        }
    }
}

fn section(out: &mut Vec<u8>, id: u8, body: &[u8]) {
    out.push(id);
    uleb(out, body.len() as u64);
    out.extend_from_slice(body);
}

fn name(out: &mut Vec<u8>, text: &str) {
    uleb(out, text.len() as u64);
    out.extend_from_slice(text.as_bytes());
}

// Parameters and locals, by index.
const PTR: u32 = 0;
const LEN: u32 = 1;
const SEED: u32 = 2;
const OUT: u32 = 3;
const INDEX: u32 = 4;
const ACC: u32 = 5;
const ELEMENT: u32 = 6;
const MAPPED: u32 = 7;
/// Scratch for `DIV FLOOR`: the quotient and the remainder.
const QUOTIENT: u32 = 8;
const REMAINDER: u32 = 9;
/// The first local holding an instruction's register.
const FIRST_REG: u32 = 10;

struct Body {
    code: Vec<u8>,
}

impl Body {
    fn local(&mut self, op: u8, index: u32) {
        self.code.push(op);
        uleb(&mut self.code, u64::from(index));
    }

    /// Push `arg`, a register given by `local_of` or a constant.
    fn arg(&mut self, arg: Arg, local_of: &dyn Fn(usize) -> u32) {
        match arg {
            Arg::Reg(r) => self.local(LOCAL_GET, local_of(r)),
            Arg::Const(c) => {
                self.code.push(I64_CONST);
                sleb(&mut self.code, c);
            }
        }
    }

    fn line(&mut self, line: &Line, local_of: &dyn Fn(usize) -> u32) {
        let (a, b) = (line.a, line.b);
        match line.step {
            Step::Add | Step::Sub | Step::Mul => {
                self.arg(a, local_of);
                self.arg(b, local_of);
                self.code.push(match line.step {
                    Step::Add => I64_ADD,
                    Step::Sub => I64_SUB,
                    _ => I64_MUL,
                });
            }
            // floor(a / b) = q - 1 where the remainder is not zero and has
            // the other sign from b; the analysis has kept b off zero and
            // the quotient within 64 bits.
            Step::FloorDiv => {
                self.arg(a, local_of);
                self.arg(b, local_of);
                self.code.push(I64_DIV_S);
                self.local(LOCAL_SET, QUOTIENT);
                self.arg(a, local_of);
                self.arg(b, local_of);
                self.code.push(I64_REM_S);
                self.local(LOCAL_SET, REMAINDER);
                self.local(LOCAL_GET, QUOTIENT);
                self.local(LOCAL_GET, REMAINDER);
                self.code.extend_from_slice(&[I64_CONST, 0, I64_NE]);
                self.local(LOCAL_GET, REMAINDER);
                self.arg(b, local_of);
                self.code
                    .extend_from_slice(&[I64_XOR, I64_CONST, 0, I64_LT_S, I32_AND]);
                self.code.extend_from_slice(&[I64_EXTEND_I32_U, I64_SUB]);
            }
            // m = (2|a| + s) / 2s, then a's sign; the analysis has kept
            // 2|a| + s within 64 bits.
            Step::Round(s) => {
                self.arg(a, local_of);
                self.local(LOCAL_SET, REMAINDER);
                self.negated_where_negative(REMAINDER);
                self.code.extend_from_slice(&[I64_CONST, 1, I64_SHL]);
                self.code.push(I64_CONST);
                sleb(&mut self.code, s);
                self.code.push(I64_ADD);
                self.code.push(I64_CONST);
                sleb(&mut self.code, 2 * s);
                self.code.push(I64_DIV_S);
                self.local(LOCAL_SET, QUOTIENT);
                self.negated_where_negative(QUOTIENT);
            }
            // `b` where it is strictly before (`MIN`) or after (`MAX`) `a`,
            // else `a`: the left operand on a tie, as the Words answer.
            Step::Min | Step::Max => {
                self.arg(b, local_of);
                self.arg(a, local_of);
                self.arg(b, local_of);
                self.arg(a, local_of);
                self.code.push(if line.step == Step::Max {
                    I64_GT_S
                } else {
                    I64_LT_S
                });
                self.code.push(SELECT);
            }
        }
    }

    /// Push the local `value`, negated where `REMAINDER` (the operand of a
    /// `Round`) is negative.
    fn negated_where_negative(&mut self, value: u32) {
        self.code.extend_from_slice(&[I64_CONST, 0]);
        self.local(LOCAL_GET, value);
        self.code.push(I64_SUB);
        self.local(LOCAL_GET, value);
        self.local(LOCAL_GET, REMAINDER);
        self.code
            .extend_from_slice(&[I64_CONST, 0, I64_LT_S, SELECT]);
    }
}

/// The module for a lowered chain.
pub(super) fn chain(program: &Program) -> Option<Vec<u8>> {
    let map_regs = u32::try_from(program.map.len()).ok()?;
    let fold_first = FIRST_REG + map_regs;
    let map_local = move |r: usize| match r {
        0 => ELEMENT,
        r => FIRST_REG + r as u32 - 1,
    };
    let fold_local = move |r: usize| match r {
        0 => ACC,
        1 => MAPPED,
        r => fold_first + r as u32 - 2,
    };

    let mut body = Body { code: Vec::new() };
    body.local(LOCAL_GET, SEED);
    body.local(LOCAL_SET, ACC);
    body.code.extend_from_slice(&[BLOCK, VOID, LOOP, VOID]);
    body.local(LOCAL_GET, INDEX);
    body.local(LOCAL_GET, LEN);
    body.code.extend_from_slice(&[I32_GE_U, BR_IF, 1]);
    // element = load(ptr + index * 8)
    body.local(LOCAL_GET, PTR);
    body.local(LOCAL_GET, INDEX);
    body.code
        .extend_from_slice(&[I32_CONST, 3, I32_SHL, I32_ADD, I64_LOAD, 3, 0]);
    body.local(LOCAL_SET, ELEMENT);
    for (k, line) in program.map.iter().enumerate() {
        body.line(line, &map_local);
        body.local(LOCAL_SET, FIRST_REG + k as u32);
    }
    body.arg(program.map_out, &map_local);
    body.local(LOCAL_SET, MAPPED);
    for (k, line) in program.fold.iter().enumerate() {
        body.line(line, &fold_local);
        body.local(LOCAL_SET, fold_first + k as u32);
    }
    body.arg(program.fold_out, &fold_local);
    body.local(LOCAL_SET, ACC);
    if program.scan {
        // store(out + index * 8, acc)
        body.local(LOCAL_GET, OUT);
        body.local(LOCAL_GET, INDEX);
        body.code
            .extend_from_slice(&[I32_CONST, 3, I32_SHL, I32_ADD]);
        body.local(LOCAL_GET, ACC);
        body.code.extend_from_slice(&[I64_STORE, 3, 0]);
    }
    body.local(LOCAL_GET, INDEX);
    body.code.extend_from_slice(&[I32_CONST, 1, I32_ADD]);
    body.local(LOCAL_SET, INDEX);
    body.code.extend_from_slice(&[BR, 0, END, END]);
    body.local(LOCAL_GET, ACC);
    body.code.push(END);

    // One i32 local (the index), then the i64 locals.
    let i64_locals = 5 + map_regs + u32::try_from(program.fold.len()).ok()?;
    let mut function = Vec::new();
    uleb(&mut function, 2);
    function.extend_from_slice(&[1, I32]);
    uleb(&mut function, u64::from(i64_locals));
    function.push(I64);
    function.extend_from_slice(&body.code);

    let mut module = vec![0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
    // type 0: (i32, i32, i64, i32) -> i64
    section(&mut module, 1, &[1, 0x60, 4, I32, I32, I64, I32, 1, I64]);
    // import core.mem: a memory of at least one page
    let mut import = vec![1];
    name(&mut import, "core");
    name(&mut import, "mem");
    import.extend_from_slice(&[0x02, 0x00, 0x01]);
    section(&mut module, 2, &import);
    section(&mut module, 3, &[1, 0]);
    let mut export = vec![1];
    name(&mut export, "run");
    export.extend_from_slice(&[0x00, 0x00]);
    section(&mut module, 7, &export);
    let mut code = vec![1];
    uleb(&mut code, function.len() as u64);
    code.extend_from_slice(&function);
    section(&mut module, 10, &code);
    Some(module)
}

/// The module that finds a column's least and greatest element in one pass:
/// `bounds(ptr: i32, n: i32) -> i64` answers the least, `n` at least one,
/// and leaves the greatest in its exported global `hi`.
pub(super) fn bounds_module() -> Vec<u8> {
    const LO: u32 = 3;
    const HI: u32 = 4;
    const X: u32 = 5;
    let mut b = Body { code: Vec::new() };
    b.local(LOCAL_GET, PTR);
    b.code.extend_from_slice(&[I64_LOAD, 3, 0]);
    b.local(LOCAL_TEE, LO);
    b.local(LOCAL_SET, HI);
    b.code.extend_from_slice(&[BLOCK, VOID, LOOP, VOID]);
    b.local(LOCAL_GET, INDEX_OF_BOUNDS);
    b.local(LOCAL_GET, LEN);
    b.code.extend_from_slice(&[I32_GE_U, BR_IF, 1]);
    b.local(LOCAL_GET, PTR);
    b.local(LOCAL_GET, INDEX_OF_BOUNDS);
    b.code
        .extend_from_slice(&[I32_CONST, 3, I32_SHL, I32_ADD, I64_LOAD, 3, 0]);
    b.local(LOCAL_SET, X);
    for (keep, cmp) in [(LO, I64_LT_S), (HI, I64_GT_S)] {
        b.local(LOCAL_GET, X);
        b.local(LOCAL_GET, keep);
        b.local(LOCAL_GET, X);
        b.local(LOCAL_GET, keep);
        b.code.extend_from_slice(&[cmp, SELECT]);
        b.local(LOCAL_SET, keep);
    }
    b.local(LOCAL_GET, INDEX_OF_BOUNDS);
    b.code.extend_from_slice(&[I32_CONST, 1, I32_ADD]);
    b.local(LOCAL_SET, INDEX_OF_BOUNDS);
    b.code.extend_from_slice(&[BR, 0, END, END]);
    b.local(LOCAL_GET, HI);
    b.code.extend_from_slice(&[GLOBAL_SET, 0]);
    b.local(LOCAL_GET, LO);
    b.code.push(END);

    let mut function = vec![2, 1, I32, 3, I64];
    function.extend_from_slice(&b.code);
    let mut module = vec![0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
    // type 0: (i32, i32) -> i64
    section(&mut module, 1, &[1, 0x60, 2, I32, I32, 1, I64]);
    let mut import = vec![1];
    name(&mut import, "core");
    name(&mut import, "mem");
    import.extend_from_slice(&[0x02, 0x00, 0x01]);
    section(&mut module, 2, &import);
    section(&mut module, 3, &[1, 0]);
    // global 0: a mutable i64, 0 to begin with
    section(&mut module, 6, &[1, I64, 1, I64_CONST, 0, END]);
    let mut export = vec![2];
    name(&mut export, "bounds");
    export.extend_from_slice(&[0x00, 0x00]);
    name(&mut export, "hi");
    export.extend_from_slice(&[0x03, 0x00]);
    section(&mut module, 7, &export);
    let mut code = vec![1];
    uleb(&mut code, function.len() as u64);
    code.extend_from_slice(&function);
    section(&mut module, 10, &code);
    module
}

/// The bounds module's index local: its parameters are `ptr` and `n` only.
const INDEX_OF_BOUNDS: u32 = 2;
