import type { PhraseRule } from "./types";

// At a shared start offset the longest literal wins. Never scan replacement text again.
export function normalizePhrases(text: string, rules: PhraseRule[]) {
  const active = rules
    .filter((r) => r.enabled && r.from)
    .sort((a, b) => b.from.length - a.from.length);
  const matches = active.map((rule) => ({
    rule,
    positions: [] as number[],
    count: 0,
  }));
  if (!active.length) return { text, hits: [], count: 0 };
  const index = new Map(matches.map((hit) => [hit.rule.from, hit]));
  const pattern = new RegExp(
    active.map((r) => r.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "g",
  );
  let count = 0,
    length = text.length;
  const output = text.replace(pattern, (word: string, offset: number) => {
    const hit = index.get(word)!;
    hit.positions.push(offset);
    hit.count++;
    count++;
    length += hit.rule.to.length - word.length;
    if (length > 2000000) throw new RangeError("替换结果过长，请调整规则");
    return hit.rule.to;
  });
  return { text: output, hits: matches.filter((m) => m.count), count };
}
