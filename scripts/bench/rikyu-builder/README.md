# Rikyu Builder formulas, run as Rikyu Builder runs them

`rust/examples/rb_guest_bench.rs` runs a formula through `evaluate_formula`,
its text read afresh each time, as a State's Next value runs on each Clock
tick. From `rust/`:

```
cargo run --release --example rb_guest_bench -- \
  ../scripts/bench/rikyu-builder/life-first-64.ajisai \
  ../scripts/bench/rikyu-builder/life-next.ajisai cells 30 \
  ../scripts/bench/rikyu-builder/life-count.ajisai
```

prints the time a generation takes and, after 30 generations, the live
count. Trial 4's expected counts for 64 × 64: 1248 at generation 0, 1426 at
1, 1086 at 10, 107 at 500.
