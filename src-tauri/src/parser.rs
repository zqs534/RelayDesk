//! Keep the Markdown summary contract in sync with src/core/reportParser.ts.
use regex::Regex;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};

static ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i-u)\b(?:BUG|NEW|ISSUE|FIX|REG)(?:-[A-Z][A-Z0-9]{0,15}){0,3}-[0-9]{1,12}(?:[.-][0-9]{1,6})*[a-z]?\b"
    ).unwrap()
});
static LEVEL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i-u)\bP[012]\b").unwrap());
static HEADING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^[ \t]*#{1,6}[ \t]+[^\n]*").unwrap());
static PREFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^[ \t]*(?:#{1,6}|>|[-+*])[ \t]+").unwrap());
static BREAK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\n[\s\x{feff}--\x{85}]*\n").unwrap());
static SPACE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\s\x{feff}--\x{85}]+").unwrap());

// ECMAScript trim includes BOM and excludes NEXT LINE, unlike Rust's str::trim.
pub fn trim_js(s: &str) -> &str {
    s.trim_matches(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
}

fn plain(input: &str, limit: usize) -> String {
    let stripped = PREFIX
        .replace_all(input, "")
        .replace(['*', '_', '\x60'], "");
    let normalized = SPACE.replace_all(&stripped, " ");
    crate::wire::clipped(trim_js(&normalized), limit)
}
pub fn summary(md: &str) -> Value {
    let normalized = md.replace("\r\n", "\n").replace('\r', "\n");
    let mut fence = None;
    let mut ids = Vec::new();
    let mut seen = HashSet::new();
    let mut levels: HashMap<String, usize> = HashMap::new();
    let mut counts = [0usize; 3];
    let mut content = Vec::new();
    for line in normalized.split('\n') {
        let start = line.trim_start_matches([' ', '\t']);
        if let Some(marker) = ["\x60\x60\x60", "~~~"]
            .into_iter()
            .find(|s| start.starts_with(s))
        {
            if fence.is_none() {
                fence = Some(marker)
            } else if fence == Some(marker) {
                fence = None
            }
            continue;
        }
        if fence.is_some() {
            continue;
        }
        content.push(line);
        // The JS expressions only treat ASCII letters and digits as word characters.
        let searchable = line.replace('_', " ");
        let ranks: Vec<_> = LEVEL
            .find_iter(&searchable)
            .map(|m| (m.as_str().as_bytes()[1] - b'0') as usize)
            .collect();
        let mut found = false;
        for (i, m) in ID
            .find_iter(&searchable)
            .filter(|m| m.len() <= 100)
            .enumerate()
        {
            found = true;
            let id = m.as_str().to_ascii_uppercase();
            if seen.insert(id.clone()) {
                ids.push(id.clone());
            }
            if !ranks.is_empty() {
                let rank = ranks.get(i).copied().unwrap_or(ranks[0]);
                let value = levels.entry(id).or_insert(rank);
                *value = (*value).min(rank)
            }
        }
        if !found {
            for rank in ranks {
                counts[rank] += 1;
            }
        }
    }
    for rank in levels.values() {
        counts[*rank] += 1
    }
    let body = content.join("\n");
    let text = HEADING.replace_all(&body, "\n\n");
    let conclusion = BREAK
        .split(trim_js(&text))
        .map(|p| plain(p, 300))
        .find(|p| !p.is_empty())
        .unwrap_or_default();
    json!({"bugIds":ids,"severity":{"P0":counts[0],"P1":counts[1],"P2":counts[2]},"conclusion":conclusion,"snippet":plain(&body,600)})
}
