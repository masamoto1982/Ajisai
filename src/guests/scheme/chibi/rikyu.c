/* Rikyu Builder's Scheme guest: Chibi-Scheme, driven from JavaScript. */
#include <string.h>
#include <stdlib.h>
#include <emscripten.h>
#include <chibi/eval.h>

/* The most work on long numbers one formula may do, in bigit steps
   (bignum.patch counts them): with 32-bit bigits, about a second of
   multiplying, dividing and reducing fractions of thousands of digits.
   Chibi's VM steps count none of it, a long operation being one step. */
#define RB_WORK_LIMIT 60000000UL

static sexp ctx, env;
static long slices, max_slices;
static char *out = NULL;

/* Called each time a formula has used its quantum of VM steps; past its share, interrupts it. */
static sexp rb_scheduler(sexp ctx0, sexp self, sexp_sint_t n, sexp root) {
  if (max_slices > 0 && ++slices > max_slices) {
    sexp_context_interruptp(root) = 1;
  }
  return root;
}

EM_JS(double, rb_js_random, (), { return Module.rikyuRandom ? Module.rikyuRandom() : -1; });
static sexp rb_random(sexp ctx0, sexp self, sexp_sint_t n) {
  return sexp_make_flonum(ctx0, rb_js_random());
}

static const char *keep(sexp s) {
  free(out);
  out = strdup(sexp_stringp(s) ? sexp_string_data(s) : "!not a string");
  return out;
}

static sexp text_of_exception(sexp c, sexp e) {
  sexp_gc_var2(msg, port);
  sexp_gc_preserve2(c, msg, port);
  port = sexp_open_output_string(c);
  sexp_write_string(c, "!", port);
  msg = sexp_exception_message(e);
  if (sexp_stringp(msg)) sexp_write_string(c, sexp_string_data(msg), port);
  else sexp_write(c, msg, port);
  if (sexp_pairp(sexp_exception_irritants(e))) {
    sexp_write_string(c, ": ", port);
    sexp_write(c, sexp_exception_irritants(e), port);
  }
  msg = sexp_get_output_string(c, port);
  sexp_gc_release2(c);
  return msg;
}

EMSCRIPTEN_KEEPALIVE const char *rb_init(const char *spec) {
  setenv("CHIBI_MODULE_PATH", "lib", 1);
  setenv("CHIBI_IGNORE_SYSTEM_PATH", "1", 1);
  sexp_scheme_init();
  ctx = sexp_make_eval_context(NULL, NULL, NULL, 32*1024*1024, 256*1024*1024);
  env = sexp_load_standard_env(ctx, NULL, SEXP_SEVEN);
  if (sexp_exceptionp(env)) return keep(text_of_exception(ctx, env));
  sexp_load_standard_ports(ctx, env, stdin, stdout, stderr, 0);
  env = sexp_eval_string(ctx, spec, -1, sexp_global(ctx, SEXP_G_META_ENV));
  if (sexp_exceptionp(env)) { sexp_print_exception(ctx, env, sexp_current_error_port(ctx)); return keep(text_of_exception(ctx, env)); }
  sexp_load_standard_ports(ctx, env, stdin, stdout, stderr, 0);
  sexp_preserve_object(ctx, env);
  sexp_define_foreign(ctx, env, "%rikyu-random", 0, rb_random);
  sexp_gc_var1(sched);
  sexp_gc_preserve1(ctx, sched);
  sched = sexp_make_foreign(ctx, "%rikyu-scheduler", 1, 0, "rb_scheduler", (sexp_proc1)rb_scheduler, SEXP_VOID);
  sexp_global(ctx, SEXP_G_THREADS_SCHEDULER) = sched;
  sexp_preserve_object(ctx, sched);
  sexp_gc_release1(ctx);
  return "";
}

/* Evaluates every form of `code` in the driver's environment, `steps` VM steps at most (0: no limit), giving the last value's text. */
EMSCRIPTEN_KEEPALIVE const char *rb_eval(const char *code, double steps) {
  slices = 0;
  max_slices = steps > 0 ? (long)(steps / SEXP_DEFAULT_QUANTUM) + 1 : 0;
  sexp_context_refuel(ctx) = SEXP_DEFAULT_QUANTUM;
  sexp_context_interruptp(ctx) = 0;
  sexp_bignum_work = 0;
  sexp_bignum_work_limit = steps > 0 ? RB_WORK_LIMIT : 0;
  sexp_gc_var1(res);
  sexp_gc_preserve1(ctx, res);
  res = sexp_eval_string(ctx, code, -1, env);
  if (sexp_exceptionp(res)) {
    res = text_of_exception(ctx, res);
  }
  /* Past its share a formula is stopped, whatever it caught on the way. */
  if (max_slices > 0 && slices > max_slices) res = sexp_c_string(ctx, "!\x01too-long", -1);
  else if (sexp_bignum_work_limit > 0 && sexp_bignum_work > sexp_bignum_work_limit) res = sexp_c_string(ctx, "!\x01too-much-arithmetic", -1);
  max_slices = 0;
  sexp_bignum_work_limit = 0;
  sexp_context_refuel(ctx) = SEXP_DEFAULT_QUANTUM;
  sexp_context_interruptp(ctx) = 0;
  const char *text = keep(res);
  sexp_gc_release1(ctx);
  return text;
}
