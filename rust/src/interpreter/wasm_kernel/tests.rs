//! The generated functions run on a small evaluator of the instructions the
//! emitter writes, and are held to the interpreter's own answer.

use super::{kernel_for, reduced, scale, scan_bounds, Chain};
use crate::interpreter::fused_block::Ty;
use crate::interpreter::higher_order::extract_executable_code;
use crate::interpreter::Interpreter;
use crate::types::small_rational::Pair;
use crate::types::Value;

fn uleb(code: &[u8], at: &mut usize) -> u64 {
    let (mut v, mut shift) = (0u64, 0);
    loop {
        let b = code[*at];
        *at += 1;
        v |= u64::from(b & 0x7f) << shift;
        shift += 7;
        if b & 0x80 == 0 {
            return v;
        }
    }
}

fn sleb(code: &[u8], at: &mut usize) -> i64 {
    let (mut v, mut shift) = (0i64, 0);
    loop {
        let b = code[*at];
        *at += 1;
        v |= i64::from(b & 0x7f) << shift;
        shift += 7;
        if b & 0x80 == 0 {
            if shift < 64 && b & 0x40 != 0 {
                v |= -1 << shift;
            }
            return v;
        }
    }
}

/// The body of the module's one function, after its locals.
fn function_body(module: &[u8]) -> (&[u8], usize) {
    assert_eq!(&module[..8], b"\0asm\x01\0\0\0");
    let mut at = 8;
    while at < module.len() {
        let id = module[at];
        at += 1;
        let size = uleb(module, &mut at) as usize;
        if id == 10 {
            let mut p = at;
            assert_eq!(uleb(module, &mut p), 1);
            let len = uleb(module, &mut p) as usize;
            let end = p + len;
            let mut locals = 0;
            for _ in 0..uleb(module, &mut p) {
                locals += uleb(module, &mut p) as usize;
                p += 1;
            }
            return (&module[p..end], locals);
        }
        at += size;
    }
    panic!("no code section");
}

/// Run `run(ptr, n, seed, out)` over `column`: the answer and what it
/// stored past the column.
fn evaluate(module: &[u8], column: &[i64], seed: i64) -> (i64, Vec<i64>) {
    let n = column.len();
    let mut memory = column.to_vec();
    memory.resize(2 * n, 0);
    let answer = evaluate_in(module, &mut memory, &[0, n as i64, seed, 8 * n as i64]).0;
    (answer, memory.split_off(n))
}

fn evaluate_with(module: &[u8], column: &[i64], params: &[i64]) -> (i64, i64) {
    evaluate_in(module, &mut column.to_vec(), params)
}

/// Run the module's function from these parameters over `memory`: its answer
/// and its global.
fn evaluate_in(module: &[u8], column: &mut [i64], params: &[i64]) -> (i64, i64) {
    let (code, locals) = function_body(module);
    let mut local = params.to_vec();
    local.resize(params.len() + locals, 0);
    let mut global = 0i64;
    let mut stack: Vec<i64> = Vec::new();
    // (is a loop, where it starts, where its end is)
    let mut frames: Vec<(bool, usize, usize)> = Vec::new();
    let end_of = |start: usize| -> usize {
        let (mut at, mut depth) = (start, 1);
        while depth > 0 {
            let op = code[at];
            at += 1;
            match op {
                0x02 | 0x03 => {
                    at += 1;
                    depth += 1
                }
                0x0b => depth -= 1,
                0x0c | 0x0d | 0x20 | 0x21 | 0x22 | 0x24 => {
                    uleb(code, &mut at);
                }
                0x41 | 0x42 => {
                    sleb(code, &mut at);
                }
                0x29 | 0x37 => {
                    uleb(code, &mut at);
                    uleb(code, &mut at);
                }
                _ => {}
            }
        }
        at
    };
    let mut at = 0;
    loop {
        let op = code[at];
        at += 1;
        let branch = |label: u64, frames: &mut Vec<(bool, usize, usize)>| -> usize {
            let keep = frames.len() - 1 - label as usize;
            let (is_loop, start, end) = frames[keep];
            if is_loop {
                frames.truncate(keep + 1);
                start
            } else {
                frames.truncate(keep);
                end
            }
        };
        match op {
            0x02 | 0x03 => {
                at += 1;
                frames.push((op == 0x03, at, end_of(at)));
            }
            0x0b => {
                if frames.pop().is_none() {
                    return (stack.pop().unwrap(), global);
                }
            }
            0x0c => {
                let label = uleb(code, &mut at);
                at = branch(label, &mut frames);
            }
            0x0d => {
                let label = uleb(code, &mut at);
                if stack.pop().unwrap() != 0 {
                    at = branch(label, &mut frames);
                }
            }
            0x1b => {
                let c = stack.pop().unwrap();
                let b = stack.pop().unwrap();
                let a = stack.pop().unwrap();
                stack.push(if c != 0 { a } else { b });
            }
            0x20 => stack.push(local[uleb(code, &mut at) as usize]),
            0x21 => local[uleb(code, &mut at) as usize] = stack.pop().unwrap(),
            0x22 => local[uleb(code, &mut at) as usize] = *stack.last().unwrap(),
            0x24 => {
                uleb(code, &mut at);
                global = stack.pop().unwrap();
            }
            0x29 => {
                uleb(code, &mut at);
                uleb(code, &mut at);
                let address = stack.pop().unwrap() as usize;
                stack.push(column[address / 8]);
            }
            0x37 => {
                uleb(code, &mut at);
                uleb(code, &mut at);
                let value = stack.pop().unwrap();
                let address = stack.pop().unwrap() as usize;
                column[address / 8] = value;
            }
            0x41 | 0x42 => stack.push(sleb(code, &mut at)),
            0xad => {
                let v = stack.pop().unwrap();
                stack.push(i64::from(v as u32));
            }
            _ => {
                let b = stack.pop().unwrap();
                let a = stack.pop().unwrap();
                stack.push(match op {
                    0x4f => i64::from((a as u32) >= (b as u32)),
                    0x52 => i64::from(a != b),
                    0x71 => i64::from((a as i32) & (b as i32)),
                    0x7f => a / b,
                    0x81 => a % b,
                    0x85 => a ^ b,
                    0x53 => i64::from(a < b),
                    0x55 => i64::from(a > b),
                    0x6a => i64::from((a as i32).wrapping_add(b as i32)),
                    0x74 => i64::from((a as i32) << (b as i32)),
                    0x7c => a.wrapping_add(b),
                    0x7d => a.wrapping_sub(b),
                    0x7e => a.wrapping_mul(b),
                    0x86 => a.wrapping_shl(b as u32),
                    other => panic!("opcode {other:#x} is not one the emitter writes"),
                });
            }
        }
    }
}

fn block(interp: &mut Interpreter, source: &str) -> Value {
    crate::agent::block_on(interp.execute(source)).unwrap();
    interp.stack.pop().unwrap()
}

/// The generated function for `[ map ] MAP seed [ fold ] FOLD` over `column`,
/// if the analysis allows one.
fn kernel(map: &str, fold: &str, column: &[i64], seed: i64) -> Option<Vec<u8>> {
    kernel_of(map, fold, column, seed, false)
}

fn kernel_of(map: &str, fold: &str, column: &[i64], seed: i64, scan: bool) -> Option<Vec<u8>> {
    let ones = vec![1; column.len()];
    let generated = generated(map, fold, column, &ones, (seed, 1), scan)?;
    assert_eq!((generated.seed, generated.den), (seed, 1));
    Some(generated.bytes)
}

/// A function generated over a column of fractions.
struct Generated {
    bytes: Vec<u8>,
    lanes: Vec<i64>,
    seed: i64,
    den: i64,
}

fn generated(
    map: &str,
    fold: &str,
    nums: &[i64],
    dens: &[i64],
    seed: Pair,
    scan: bool,
) -> Option<Generated> {
    let mut interp = Interpreter::new();
    let map_value = block(&mut interp, map);
    let fold_value = block(&mut interp, fold);
    let map_code = extract_executable_code(&mut interp, &map_value).unwrap();
    let fold_code = extract_executable_code(&mut interp, &fold_value).unwrap();
    let map = map_code.fused(&interp, 1)?;
    let fold = fold_code.fused(&interp, 2)?;
    let mapped = map.preparations.get(&map, &[Ty::Num])?;
    let folded = fold.preparations.get(&fold, &[Ty::Num, Ty::Num])?;
    let chain = Chain {
        map: &map,
        mapped: &mapped,
        fold: &fold,
        folded: &folded,
        scan,
    };
    let integer = dens.iter().all(|&d| d == 1);
    let scaled = scale(nums, dens, integer)?;
    let lanes = scaled.lanes.as_deref().unwrap_or(nums).to_vec();
    let (bytes, seed, den) = kernel_for(&chain, scaled.bounds, nums.len(), scaled.den, seed)?;
    Some(Generated {
        bytes,
        lanes,
        seed,
        den,
    })
}

fn interpreted(map: &str, fold: &str, column: &[i64], seed: i64) -> String {
    interpreted_by(map, fold, column, seed, "FOLD")
}

fn interpreted_by(map: &str, fold: &str, column: &[i64], seed: i64, walk: &str) -> String {
    let items: Vec<String> = column.iter().map(ToString::to_string).collect();
    let source = format!("[ {} ] {map} MAP {seed} {fold} {walk}", items.join(" "));
    let mut interp = Interpreter::new();
    crate::agent::block_on(interp.execute(&source)).unwrap();
    interp.stack.last().unwrap().to_string()
}

#[test]
fn a_generated_chain_answers_as_the_words_do() {
    let column: Vec<i64> = (-500..1500).map(|i| i * 37 % 1013).collect();
    for (map, fold, seed) in [
        ("[ 'X' BIND X X MUL ]", "[ ADD ]", 0),
        ("[ 'X' BIND X 3 MUL 7 ADD X MUL ]", "[ ADD ]", 5),
        ("[ 2 SUB ]", "[ SUB ]", 100),
        (
            "[ 'X' BIND X X MUL 5 SUB 2 MUL X ADD 11 SUB ]",
            "[ ADD ]",
            -3,
        ),
        ("[ 10 MIN ]", "[ MAX ]", -1000),
        ("[ 10 MAX -4 MUL ]", "[ MIN ]", 0),
        ("[ 1 ADD ]", "[ 3 MUL ADD ]", 0),
        ("[ 'X' BIND 0 X SUB ]", "[ ADD ]", 0),
        ("[ 7 DIV FLOOR ]", "[ ADD ]", 0),
        ("[ -3 DIV FLOOR 2 MUL ]", "[ MIN ]", 0),
        ("[ 'X' BIND 1000 X 2000 ADD DIV FLOOR ]", "[ ADD ]", 1),
        ("[ FLOOR 3 ADD ROUND ]", "[ MAX ]", 0),
    ] {
        let bytes = kernel(map, fold, &column, seed).unwrap_or_else(|| panic!("{map} {fold}"));
        let (generated, _) = evaluate(&bytes, &column, seed);
        assert_eq!(
            format!("{generated}/1"),
            interpreted(map, fold, &column, seed),
            "{map} MAP {seed} {fold} FOLD"
        );
    }
}

#[test]
fn a_chain_that_could_overflow_gets_no_function() {
    let big = [3_037_000_500i64, 1];
    assert!(kernel("[ 'X' BIND X X MUL ]", "[ ADD ]", &big, 0).is_none());
    let many = vec![i64::MAX / 4; 8];
    assert!(kernel("[ 1 ADD ]", "[ ADD ]", &many, 0).is_none());
    assert!(
        kernel("[ 1 ADD ]", "[ MUL ]", &[1, 2, 3], 1).is_none(),
        "a product is not bounded"
    );
    assert!(kernel("[ 1 ADD ]", "[ 'A' 'X' BIND BIND X A SUB ]", &[1, 2], 0).is_none());
    assert!(
        kernel("[ 2 DIV ]", "[ ADD ]", &[1, 2], 0).is_none(),
        "DIV leaves the integers"
    );
    let edge = [3_037_000_499i64, -3_037_000_499];
    assert!(kernel("[ 'X' BIND X X MUL ]", "[ MAX ]", &edge, 0).is_some());
}

#[test]
fn the_bounds_module_finds_the_least_and_greatest_element() {
    let module = super::emit::bounds_module();
    for column in [
        vec![5],
        vec![3, -7, 12, 0, 12, -7],
        (0..1000).map(|i| (i * 7919) % 1009 - 500).collect(),
        vec![i64::MIN, i64::MAX, 0],
    ] {
        let (lo, hi) = evaluate_with(&module, &column, &[0, column.len() as i64]);
        assert_eq!(Some((lo, hi)), scan_bounds(&column), "{column:?}");
    }
}

#[test]
fn a_generated_scan_keeps_every_accumulator() {
    let column: Vec<i64> = (-50..150).map(|i| i * 37 % 101).collect();
    for (map, fold, seed) in [
        ("[ 'X' BIND X X MUL ]", "[ ADD ]", 0),
        ("[ 5 DIV FLOOR ]", "[ MAX ]", -9),
        ("[ 2 SUB ]", "[ SUB ]", 100),
    ] {
        let bytes = kernel_of(map, fold, &column, seed, true).expect(map);
        let (last, every) = evaluate(&bytes, &column, seed);
        assert_eq!(Some(&last), every.last());
        let shown: Vec<String> = every.iter().map(|v| format!("{v}/1")).collect();
        assert_eq!(
            format!("[ {} ]", shown.join(" ")),
            interpreted_by(map, fold, &column, seed, "SCAN"),
            "{map} MAP {seed} {fold} SCAN"
        );
    }
}

#[test]
fn a_division_that_could_reach_zero_gets_no_function() {
    let column = [-3i64, 4, 9];
    assert!(kernel("[ 'X' BIND 10 X DIV FLOOR ]", "[ ADD ]", &column, 0).is_none());
    assert!(
        kernel("[ 2 DIV ]", "[ ADD ]", &column, 0).is_none(),
        "a fraction"
    );
    let edge = [i64::MIN, 0];
    assert!(
        kernel("[ -1 DIV FLOOR ]", "[ MAX ]", &edge, 0).is_none(),
        "MIN / -1 overflows"
    );
}

/// `k / 100` for each `k`, in lowest terms.
fn hundredths(ks: &[i64]) -> (Vec<i64>, Vec<i64>) {
    ks.iter().map(|&k| reduced(k, 100)).unzip()
}

fn shown((n, d): Pair) -> String {
    format!("{n}/{d}")
}

/// What the Words answer for `[ ks ] 100 DIV [ map ] MAP seed [ fold ] walk`.
fn interpreted_over(
    ks: &[i64],
    over: i64,
    map: &str,
    fold: &str,
    seed: &str,
    walk: &str,
) -> String {
    let items: Vec<String> = ks.iter().map(ToString::to_string).collect();
    let source = format!(
        "[ {} ] {over} DIV {map} MAP {seed} {fold} {walk}",
        items.join(" ")
    );
    let mut interp = Interpreter::new();
    crate::agent::block_on(interp.execute(&source)).unwrap();
    interp.stack.last().unwrap().to_string()
}

#[test]
fn a_generated_chain_over_fractions_answers_as_the_words_do() {
    let ks: Vec<i64> = (-500..1500).map(|i| i * 37 % 1013).collect();
    let (nums, dens) = hundredths(&ks);
    for (map, fold, seed, seed_text) in [
        ("[ 3 MUL 7 ADD ]", "[ ADD ]", (0, 1), "0"),
        ("[ 'X' BIND X X MUL ]", "[ ADD ]", (0, 1), "0"),
        ("[ 108 MUL 100 DIV FLOOR ]", "[ ADD ]", (0, 1), "0"),
        ("[ FLOOR ]", "[ ADD ]", (5, 1), "5"),
        ("[ ROUND ]", "[ MAX ]", (-9, 1), "-9"),
        ("[ 1.08 MUL ROUND ]", "[ ADD ]", (0, 1), "0"),
        ("[ 10 MIN ]", "[ MAX ]", (-1000, 1), "-1000"),
        ("[ 0.5 ADD ]", "[ SUB ]", (100, 1), "100"),
        ("[ 2 MUL ]", "[ ADD ]", (1, 4), "0.25"),
        ("[ 0.125 SUB 3 MUL ]", "[ ADD ]", (0, 1), "0"),
        (
            "[ 'X' BIND X 3 MUL X 20.5 ADD DIV FLOOR ]",
            "[ MIN ]",
            (0, 1),
            "0",
        ),
    ] {
        let g = generated(map, fold, &nums, &dens, seed, false)
            .unwrap_or_else(|| panic!("{map} {fold}"));
        let (answer, _) = evaluate(&g.bytes, &g.lanes, g.seed);
        assert_eq!(
            shown(reduced(answer, g.den)),
            interpreted_over(&ks, 100, map, fold, seed_text, "FOLD"),
            "{map} MAP {seed_text} {fold} FOLD"
        );
    }
}

#[test]
fn a_generated_scan_over_fractions_keeps_every_accumulator() {
    let ks: Vec<i64> = (-50..150).map(|i| i * 37 % 101).collect();
    let (nums, dens) = hundredths(&ks);
    for (map, fold) in [("[ 3 MUL ]", "[ ADD ]"), ("[ ROUND 0.5 SUB ]", "[ MAX ]")] {
        let g = generated(map, fold, &nums, &dens, (0, 1), true).expect(map);
        let (_, every) = evaluate(&g.bytes, &g.lanes, g.seed);
        let every: Vec<String> = every.iter().map(|&v| shown(reduced(v, g.den))).collect();
        assert_eq!(
            format!("[ {} ]", every.join(" ")),
            interpreted_over(&ks, 100, map, fold, "0", "SCAN"),
            "{map} MAP 0 {fold} SCAN"
        );
    }
}

#[test]
fn an_integer_column_takes_fractional_constants() {
    let column: Vec<i64> = (0..300).map(|i| i * 7 % 211).collect();
    let ones = vec![1; column.len()];
    for (map, fold) in [
        ("[ 1.08 MUL FLOOR ]", "[ ADD ]"),
        ("[ 0.125 MUL ]", "[ MAX ]"),
    ] {
        let g = generated(map, fold, &column, &ones, (0, 1), false).expect(map);
        let (answer, _) = evaluate(&g.bytes, &g.lanes, g.seed);
        assert_eq!(
            shown(reduced(answer, g.den)),
            interpreted_over(&column, 1, map, fold, "0", "FOLD"),
            "{map}"
        );
    }
}

#[test]
fn a_column_that_cannot_share_a_denominator_gets_no_function() {
    // Denominators whose least common multiple leaves 64 bits.
    let primes = [1_000_003i64, 1_000_033, 1_000_037, 1_000_039];
    let nums = vec![1; primes.len()];
    assert!(generated("[ 1 ADD ]", "[ ADD ]", &nums, &primes, (0, 1), false).is_none());
    // A product whose power of the denominator leaves 64 bits.
    let (nums, dens) = (vec![1, 1], vec![1_000_000_007, 3]);
    let square = "[ 'X' BIND X X MUL X MUL ]";
    assert!(generated(square, "[ ADD ]", &nums, &dens, (0, 1), false).is_none());
    // A plain DIV has no fixed denominator.
    let (nums, dens) = hundredths(&[1, 2, 3]);
    assert!(generated(
        "[ 'X' BIND 1 X DIV ]",
        "[ ADD ]",
        &nums,
        &dens,
        (0, 1),
        false
    )
    .is_none());
}
