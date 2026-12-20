//! The User dictionary as source text, and back (spec/gui-semantics.md,
//! Guest language).
//!
//! A host that keeps the Words a session defines somewhere of its own, as
//! Rikyu Builder keeps them in a workbook's shared code, reads them out as
//! the program that defines them and puts them back from such a program.
//! The text is the one an author would write: each Word's `#:contract`
//! line, when it has one, above `[ body ] 'NAME' DEF`, every Word after the
//! Words it calls.

use std::collections::{BTreeMap, HashSet};

use super::Interpreter;

/// One User Word as source: `(name, body, contract detail)`.
type WordSource = (String, String, Option<String>);

impl Interpreter {
    /// Every User Word, each after the User Words its body calls, otherwise
    /// in the order they were first defined.
    fn user_words_in_order(&self) -> Vec<WordSource> {
        let mut pending: BTreeMap<(u64, String), HashSet<String>> = self
            .user_words
            .iter()
            .map(|(name, def)| {
                let calls = def
                    .dependencies
                    .iter()
                    .filter(|called| *called != name && self.user_words.contains_key(*called))
                    .cloned()
                    .collect();
                ((def.registration_order, name.clone()), calls)
            })
            .collect();
        let mut written: HashSet<String> = HashSet::new();
        let mut order = Vec::with_capacity(pending.len());
        while !pending.is_empty() {
            // The first Word whose callees are all written; a cycle the
            // dictionary refuses anyway is broken at its first Word.
            let next = pending
                .iter()
                .find(|(_, calls)| calls.iter().all(|called| written.contains(called)))
                .or_else(|| pending.iter().next())
                .map(|(key, _)| key.clone())
                .expect("pending is not empty");
            pending.remove(&next);
            let name = next.1;
            let body = self
                .lookup_word_definition_tokens(&name)
                .unwrap_or_default();
            let detail = self.lookup_word_description(&name);
            written.insert(name.clone());
            order.push((name, body, detail));
        }
        order
    }

    /// The User dictionary as the program that defines it.
    pub fn user_words_source(&self) -> String {
        let mut text = String::new();
        for (name, body, detail) in self.user_words_in_order() {
            if let Some(detail) = detail {
                text.push_str(&format!("#:contract {name} {detail}\n"));
            }
            text.push_str(&format!("[ {body} ] '{name}' DEF\n"));
        }
        text
    }

    /// Replace the User dictionary with the Words `code` defines, leaving
    /// the stack as it is; or say why `code` cannot be used, its line named
    /// (`Line 3: …`), and leave the dictionary as it was. `code` defines
    /// Words and leaves nothing.
    pub fn replace_user_words_from_source(&mut self, code: &str) -> Result<(), String> {
        let mut fresh = Interpreter::new();
        fresh.set_runtime_limits(*self.runtime_limits());
        fresh.set_max_execution_steps(self.max_execution_steps());
        if let Err(error) = fresh.execute_rewritten(code, |_| Ok(())) {
            return Err(match fresh.current_source_position() {
                Some(span) => format!("Line {}: {error}", span.line),
                None => error.to_string(),
            });
        }
        let left = fresh.get_stack().len();
        if left > 0 {
            return Err(format!(
                "The Words' code defines Words and leaves nothing; it leaves {left} value{}",
                if left == 1 { "" } else { "s" }
            ));
        }
        let words = fresh.user_words_in_order();
        let stack = std::mem::take(&mut self.stack);
        let limits = *self.runtime_limits();
        let steps = self.max_execution_steps();
        self.execute_reset().map_err(|error| error.to_string())?;
        self.set_runtime_limits(limits);
        self.set_max_execution_steps(steps);
        self.stack = stack;
        let skipped = self
            .restore_user_word_definitions(words)
            .map_err(|error| error.to_string())?;
        match skipped.first() {
            None => Ok(()),
            Some(entry) => Err(format!("{}: {}", entry.name, entry.reason)),
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::interpreter::Interpreter;

    async fn session(source: &str) -> Interpreter {
        let mut interp = Interpreter::new();
        interp.execute(source).await.expect("the program runs");
        interp
    }

    #[tokio::test]
    async fn the_dictionary_reads_out_with_callees_first_and_contracts_above() {
        let interp = session(
            "[ 1 ] 'ONE' DEF [ ONE TWO ADD ] 'THREE' DEF [ 2 ] 'TWO' DEF\n\
             #:contract HALF int -> rat\n[ 2 DIV ] 'HALF' DEF",
        )
        .await;
        assert_eq!(
            interp.user_words_source(),
            "[ 1 ] 'ONE' DEF\n[ 2 ] 'TWO' DEF\n[ ONE TWO ADD ] 'THREE' DEF\n\
             #:contract HALF int -> rat\n[ 2 DIV ] 'HALF' DEF\n"
        );
    }

    #[tokio::test]
    async fn the_source_puts_the_same_words_back_and_keeps_the_stack() {
        let from =
            session("[ 1 ] 'ONE' DEF [ ONE 1 ADD ] 'TWO' DEF\n#:contract N -> int\n[ 3 ] 'N' DEF")
                .await;
        let mut to = session("[ 9 ] 'OLD' DEF 7").await;
        to.replace_user_words_from_source(&from.user_words_source())
            .unwrap();
        assert_eq!(to.user_words_source(), from.user_words_source());
        assert!(to.lookup_word_definition_tokens("OLD").is_none());
        assert_eq!(to.get_stack().len(), 1);
        to.execute("TWO N").await.unwrap();
        assert_eq!(to.get_stack().len(), 3);
    }

    #[tokio::test]
    async fn source_that_cannot_be_used_changes_nothing() {
        let mut interp = session("[ 9 ] 'OLD' DEF").await;
        let error = interp
            .replace_user_words_from_source("[ 1 ] 'A' DEF\n\n1 NOSUCH")
            .unwrap_err();
        assert!(error.starts_with("Line 3:"), "{error}");
        let error = interp.replace_user_words_from_source("1 2").unwrap_err();
        assert!(error.ends_with("it leaves 2 values"), "{error}");
        assert!(interp.lookup_word_definition_tokens("OLD").is_some());
    }

    #[tokio::test]
    async fn empty_source_empties_the_dictionary() {
        let mut interp = session("[ 9 ] 'OLD' DEF").await;
        interp.replace_user_words_from_source("").unwrap();
        assert_eq!(interp.user_words_source(), "");
    }
}
