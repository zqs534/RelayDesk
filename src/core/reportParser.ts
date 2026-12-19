import type { ReportSummary } from "./types";

const defect =
  /(?<![a-z0-9])(?:BUG|NEW|ISSUE|FIX|REG)(?:-[A-Z][A-Z0-9]{0,15}){0,3}-\d{1,12}(?:[.-]\d{1,6})*[a-z]?(?![a-z0-9])/gi;
const plain = (s: string) =>
  s
    .replace(/^[ \t]*(?:#{1,6}|>|[-+*])[ \t]+/gm, "")
    .replace(/[*_\x60]/g, "")
    .replace(/\s+/g, " ")
    .trim();
export function parseReport(markdown: string): ReportSummary {
  let fence = "";
  const content = markdown
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => {
      const marker = line.match(/^[ \t]*(\x60{3}|~{3})/)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker === fence) fence = "";
        return false;
      }
      return !fence;
    });
  const body = content.join("\n");
  const ids = new Set<string>();
  const levels = new Map<string, "P0" | "P1" | "P2">();
  const severity = { P0: 0, P1: 0, P2: 0 };
  for (const line of content) {
    if (!line.trim()) continue;
    const keys = Array.from(line.matchAll(defect), (m) =>
      m[0].toUpperCase(),
    ).filter((s) => s.length <= 100);
    keys.forEach((key) => ids.add(key));
    const ranks = Array.from(
      line.matchAll(/(?<![a-z0-9])P[012](?![a-z0-9])/gi),
      (m) => m[0].toUpperCase() as keyof typeof severity,
    );
    if (!keys.length) ranks.forEach((rank) => severity[rank]++);
    else if (ranks.length)
      keys.forEach((key, i) => {
        const rank = ranks[i] ?? ranks[0];
        if (!levels.has(key) || rank < levels.get(key)!) levels.set(key, rank);
      });
  }
  levels.forEach((rank) => severity[rank]++);
  const paragraphs = body
    .replace(/^[ \t]*#{1,6}[ \t]+[^\n]*/gm, "\n\n")
    .trim()
    .split(/\n\s*\n/)
    .map(plain)
    .filter(Boolean);
  return {
    bugIds: [...ids],
    severity,
    conclusion: (paragraphs[0] ?? "").slice(0, 300),
    snippet: plain(body).slice(0, 600),
  };
}
