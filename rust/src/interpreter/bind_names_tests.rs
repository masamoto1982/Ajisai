//! A `BIND`'s names are read and checked once per name operand
//! (`bind_names`); every call must still bind, and refuse, as the first did.

use crate::interpreter::Interpreter;

async fn answers(interp: &mut Interpreter, code: &str, times: usize) -> Vec<String> {
    let mut seen = Vec::new();
    for _ in 0..times {
        seen.push(match interp.execute(code).await {
            Ok(()) => format!("{:?}", interp.stack.pop()),
            Err(error) => error.to_string(),
        });
        interp.stack.clear();
    }
    seen
}

/// A Word's destructuring `BIND`, its name list the same literal on every
/// call, binds the same names each time.
#[tokio::test]
async fn a_words_names_bind_alike_on_every_call() {
    let mut interp = Interpreter::new();
    interp
        .execute("[ 2 COLLECT [ 'a' 'b' ] BIND A B SUB '_c' BIND _C _C MUL ] 'F' DEF")
        .await
        .unwrap();
    let seen = answers(&mut interp, "7 3 F", 4).await;
    assert!(seen.iter().all(|one| one == &seen[0]), "{seen:?}");
    assert!(seen[0].contains("16"), "{seen:?}");
}

/// A refused name is refused, and worded, alike every time.
#[tokio::test]
async fn a_refused_name_is_refused_alike_every_time() {
    let mut interp = Interpreter::new();
    interp.execute("[ 1 ] 'W' DEF").await.unwrap();
    for code in [
        "[ 1 2 ] [ 'p' 'W' ] BIND",
        "[ 1 2 ] [ 'p' 'ADD' ] BIND",
        "[ 1 2 3 ] [ 'p' 'q' ] BIND",
        "5 'W' BIND",
    ] {
        let seen = answers(&mut interp, code, 3).await;
        assert!(seen.iter().all(|one| one == &seen[0]), "{code}: {seen:?}");
        assert!(
            seen[0].contains("Cannot bind") || seen[0].contains("destructure"),
            "{code}: {seen:?}"
        );
    }
}

/// A name that became a User Word's after it was first bound is refused
/// from then on: the dictionary is asked on every call.
#[tokio::test]
async fn a_name_defined_since_is_refused() {
    let mut interp = Interpreter::new();
    interp
        .execute("[ [ 1 2 ] [ 'p' 'q' ] BIND P Q ADD ] 'G' DEF")
        .await
        .unwrap();
    // The same operand both times, as a Word's literal is.
    let name = crate::types::Value::from_string("v");
    let names = interp.checked_binding_names(&name).map(|names| names.len());
    assert_eq!(names.ok(), Some(1));
    interp.execute("[ 2 ] 'V' DEF").await.unwrap();
    let refused = interp
        .checked_binding_names(&name.clone())
        .err()
        .map(|error| error.to_string())
        .unwrap_or_default();
    assert!(refused.contains("User Word"), "{refused}");
}
