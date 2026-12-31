//! What a lexeme is under the canonical lexer (`tokenizer`): the tests for
//! one Number, Symbol or String token, the structural check of tokenized
//! code, and a builder's quoted keys (`{ 'a b': 1 }`).

use crate::tokenizer::{is_string_close_delimiter, parse_number_from_string, tokenize};
use crate::tokenizer_scan::LexemeMemo;
use crate::types::Token;

/// Validate the structural grammar of an already-tokenized code value: every
/// `]` closes an open `[`, and every `[` is closed.
pub(crate) fn validate_code_tokens(tokens: &[Token]) -> Result<(), String> {
    let mut depth: usize = 0;
    for token in tokens {
        match token {
            Token::VectorStart => depth += 1,
            Token::VectorEnd => {
                depth = depth
                    .checked_sub(1)
                    .ok_or_else(|| "Unexpected ']' without matching '['".to_string())?;
            }
            _ => {}
        }
    }
    if depth != 0 {
        return Err("Unclosed '[': expected ']'".into());
    }
    Ok(())
}

/// Whether `lexeme` is exactly one Number token under the canonical lexer.
/// Shared by source tokenization and the public code-data decoder so the two
/// entry paths cannot drift into different numeric languages.
pub(crate) fn is_number_token_lexeme(lexeme: &str) -> bool {
    matches!(parse_number_from_string(lexeme), Some(Token::Number(literal)) if literal.lexeme() == lexeme)
}

/// Whether `lexeme` is exactly one Symbol token under the canonical lexer.
/// A delimiter spelling, a number, a comment start and an unclosed quote all
/// fail this test: none of them can be written as one name at a word
/// position, so none of them can name a Word or a binding.
pub(crate) fn is_symbol_token_lexeme(lexeme: &str) -> bool {
    // The common case decided without tokenizing: printable ASCII with no
    // whitespace, quote, bracket or `#` is one lexeme that opens no string,
    // comment or delimiter, and it is a name unless it is a number. Anything
    // else is tokenized, which is the definition.
    let plain = !lexeme.is_empty()
        && lexeme
            .bytes()
            .all(|b| b.is_ascii_graphic() && !matches!(b, b'\'' | b'[' | b']' | b'#'));
    if plain {
        return parse_number_from_string(lexeme).is_none();
    }
    matches!(tokenize(lexeme).ok().as_deref(), Some([Token::Symbol(value)]) if value.as_ref() == lexeme)
}

/// Whether `content`, written between quotes as `'content'`, is exactly one
/// String token holding it under the canonical lexer. A quote closes the
/// string only when whitespace or the end of input follows it
/// (`is_string_close_delimiter`), so the one text with no spelling is one
/// holding a quote right before whitespace: `'a' b'` reads as the String `a`
/// and the name `b'`. The bridge that writes a value back as source
/// (`interpreter::value_as_code`) asks this before writing a String literal,
/// so what it writes is what this lexer reads back.
pub(crate) fn is_string_token_content(content: &str) -> bool {
    matches!(
        tokenize(&format!("'{content}'")).ok().as_deref(),
        Some([Token::String(value)]) if value.as_ref() == content
    )
}

/// The keys (`LexemeMemo::key`) of a builder's `{` and `}`.
const BRACE_OPEN: u64 = LexemeMemo::key(b"{");
const BRACE_CLOSE: u64 = LexemeMemo::key(b"}");

/// The key a quoted builder key opening `text` names (`'a b':` → `a b`):
/// some when a quote followed by `:` and then whitespace or the end of the
/// input comes before the quote that would close a String there.
fn builder_key_content(text: &str) -> Option<&str> {
    let body = text.strip_prefix('\'')?;
    let mut chars = body.char_indices().peekable();
    while let Some((at, c)) = chars.next() {
        if c != '\'' {
            continue;
        }
        match chars.peek() {
            None => return None,
            Some(&(_, next)) if is_string_close_delimiter(next) => return None,
            Some(&(_, ':')) => {
                let after = body[at + 2..].chars().next();
                if after.is_none_or(is_string_close_delimiter) {
                    return Some(&body[..at]);
                }
            }
            _ => {}
        }
    }
    None
}

/// The end of a quoted builder key starting at `pos` and its token (a
/// Symbol ending in `:`), when `braces` builders are open.
pub(crate) fn quoted_key(input: &str, pos: usize, braces: usize) -> Option<(usize, Token)> {
    if braces == 0 {
        return None;
    }
    let key = builder_key_content(&input[pos..])?;
    // The opening quote, the key, the closing quote and the colon.
    Some((pos + key.len() + 3, Token::Symbol(format!("{key}:").into())))
}

/// How many builders are open after the lexeme whose key is `key`.
pub(crate) fn brace_depth(braces: usize, key: u64) -> usize {
    match key {
        BRACE_OPEN => braces + 1,
        BRACE_CLOSE => braces.saturating_sub(1),
        _ => braces,
    }
}
