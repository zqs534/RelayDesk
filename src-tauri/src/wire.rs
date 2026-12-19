//! JS slice(0, n) can end on a lone high surrogate. Rust strings cannot.
//! Only in computed summary fields, keep that final unit as NUL + four
//! hex digits in memory (NUL is forbidden in Markdown), and use the exact
//! JSON escape on disk and across IPC. Never rewrite free-form report text.
use crate::validation::Result;
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

pub fn clipped(s: &str, limit: usize) -> String {
    let mut out = String::new();
    let mut left = limit;
    for ch in s.chars() {
        if left == 0 {
            break;
        }
        if ch.len_utf16() > left {
            let high = ch.encode_utf16(&mut [0; 2])[0];
            out.push_str(&format!("\0{high:04x}"));
            break;
        }
        out.push(ch);
        left -= ch.len_utf16();
    }
    out
}

fn translate(json: &str, to_disk: bool) -> Result<String> {
    static TOKEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""(?:[^"\\]|\\.)*""#).unwrap());
    let mut key_end = None;
    let mut out = String::with_capacity(json.len());
    let mut start = 0;
    for token in TOKEN.find_iter(json) {
        let summary = key_end.is_some_and(|end: usize| json[end..token.start()].trim() == ":");
        key_end =
            matches!(token.as_str(), r#""conclusion""# | r#""snippet""#).then_some(token.end());
        if !summary {
            continue;
        }
        let text = &token.as_str()[1..token.len() - 1];
        let prefix = if to_disk { r"\u0000" } else { r"\u" };
        let Some((head, suffix)) = text.rsplit_once(prefix) else {
            continue;
        };
        if head.bytes().rev().take_while(|&b| b == b'\\').count() % 2 != 0 {
            continue;
        }
        if !to_disk && suffix.starts_with("0000") {
            return Err("摘要不可含空字符".into());
        }
        if suffix.len() != 4 {
            continue;
        }
        let Ok(unit @ 0xd800..=0xdbff) = u16::from_str_radix(suffix, 16) else {
            continue;
        };
        out.push_str(&json[start..token.start() + 1 + head.len()]);
        out.push_str(if to_disk { r"\u" } else { r"\u0000" });
        out.push_str(&format!("{unit:04x}"));
        start = token.end() - 1;
    }
    out.push_str(&json[start..]);
    Ok(out)
}

pub fn decode(raw: &str) -> Result<Value> {
    let parse = |s: &str| serde_json::from_str::<Value>(s).map_err(|e| e.to_string());
    if raw.contains(r"\ud") || raw.contains(r"\uD") || raw.contains(r"\u0000") {
        parse(&translate(raw, false)?)
    } else {
        parse(raw)
    }
}
pub fn encode(value: &Value, pretty: bool) -> Result<String> {
    let json = if pretty {
        serde_json::to_string_pretty(value)
    } else {
        serde_json::to_string(value)
    }
    .map_err(|e| e.to_string())?;
    if json.contains(r"\u0000") {
        translate(&json, true)
    } else {
        Ok(json)
    }
}
