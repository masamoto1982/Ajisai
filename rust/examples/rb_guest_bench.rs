//! Run a formula the way Rikyu Builder runs a shape's formula: through
//! `evaluate_formula` in a scratch interpreter, its text read afresh on
//! every run, the value of one reference handed in each time.
//!
//! `cargo run --release --example rb_guest_bench -- <first> <next> <name> <runs> [<last>]`
//!
//! - `<first>`: a file whose formula makes the reference's first value;
//! - `<next>`: a file whose formula is run `<runs>` times, reading the
//!   reference `<name>`; each answer is the next run's value (a State's Next
//!   value on a Clock), or with `CONST=1` in the environment the first value
//!   is handed in every time (a formula re-run on the same input);
//! - `<last>`: a file whose formula, given the final value, is printed
//!   (a population count, say, to check the answers).
//!
//! `LIB=<file>` loads that file as the host's Words first, as Rikyu Builder
//! loads its common functions (`src/guests/ajisai/*.ajisai`).
use ajisai_core::interpreter::guest::Library;
use ajisai_core::interpreter::Interpreter;
use std::collections::HashMap;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let read = |path: &str| std::fs::read_to_string(path).expect("a readable file");
    let first = read(&args[0]);
    let next = read(&args[1]);
    let name = args[2].to_uppercase();
    let runs: usize = args[3].parse().expect("a number of runs");
    let fixed = std::env::var("CONST").is_ok();
    let base = Interpreter::new();
    let library = std::env::var("LIB")
        .ok()
        .map(|path| Library::load(&read(&path), "", &base).expect("host Words that load"));
    let mut scratch = match &library {
        Some(library) => library.words().scratch(),
        None => base.scratch(),
    };
    scratch.set_max_execution_steps(usize::MAX / 4);
    let started = std::time::Instant::now();
    let mut value = Interpreter::evaluate_formula(&mut scratch, &first, &HashMap::new())
        .expect("a first value");
    eprintln!("first {:.2} ms", started.elapsed().as_secs_f64() * 1e3);
    let started = std::time::Instant::now();
    for _ in 0..runs {
        let mut references = HashMap::new();
        references.insert(name.clone(), value);
        let answer = Interpreter::evaluate_formula(&mut scratch, &next, &references)
            .expect("a formula that runs");
        value = if fixed {
            references.remove(&name).expect("the reference")
        } else {
            answer
        };
    }
    let per_run = started.elapsed().as_secs_f64() * 1e3 / runs as f64;
    eprintln!("{per_run:.3} ms a run");
    if let Some(last) = args.get(4) {
        let mut references = HashMap::new();
        references.insert(name.clone(), value);
        let answer = Interpreter::evaluate_formula(&mut scratch, &read(last), &references)
            .expect("a last formula that runs");
        eprintln!("last {answer}");
    }
}
