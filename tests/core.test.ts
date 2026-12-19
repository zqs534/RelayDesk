import { describe, it, expect } from "vitest";
import { seed } from "../server/seed";
import {
  parseBackup,
  project,
  reportInput,
  template,
  rules,
} from "../src/core/validation";
import { variables, renderTemplate } from "../src/core/templateEngine";
import { normalizePhrases } from "../src/core/phraseNormalizer";
import { parseReport } from "../src/core/reportParser";
import { renderMarkdown, escapeHtml } from "../src/core/markdown";
import { diffLines } from "../src/core/diff";
const sample = seed(),
  p = sample.projects[0];
describe("schema", () => {
  it("round trips seed", () =>
    expect(parseBackup(JSON.stringify(sample))).toEqual(sample));
  it.each(["{", "[]", "null", '{"schemaVersion":2}'])(
    "invalid backup %s",
    (s) => expect(() => parseBackup(s)).toThrow(),
  );
  it("rejects blank, extra and invalid role", () => {
    expect(project.safeParse({ ...p, name: "  " }).success).toBe(false);
    expect(project.safeParse({ ...p, extra: 1 }).success).toBe(false);
    expect(
      template.safeParse({ ...sample.templates[0], role: "other" }).success,
    ).toBe(false);
    expect(reportInput.safeParse({}).success).toBe(false);
  });
  it("rejects duplicate keys and rules", () => {
    expect(() =>
      parseBackup(JSON.stringify({ ...sample, projects: [p, p] })),
    ).toThrow();
    expect(() =>
      rules.parse([sample.phraseRules[0], sample.phraseRules[0]]),
    ).toThrow();
  });
});
describe("templates", () => {
  it("empty", () =>
    expect(renderTemplate("")).toMatchObject({
      text: "",
      missing: [],
      chars: 0,
      lines: 0,
    }));
  it("unique valid slots", () =>
    expect(variables("{{ a }}{{a}}{{bad-name}}{{_b2}}")).toEqual(["a", "_b2"]));
  it("fills all builtins and protects them", () => {
    const out = renderTemplate(
      "{{project_name}} {{repo_path}} {{version}} {{invariants}} {{verify_cmds}} {{excluded_paths}}",
      p,
      { version: "v0" },
    );
    expect(Object.keys(out.filled)).toHaveLength(6);
    expect(out.text).toContain(p.version);
    expect(out.text).toContain(p.techStack);
    expect(out.custom).toEqual([]);
  });
  it("preserves whitespace-only missing and repeated keys", () => {
    expect(
      renderTemplate("{{a}} {{a}} {{b}}", p, { a: " ", b: "$&{{a}}" }),
    ).toMatchObject({ missing: ["a"], text: "{{a}} {{a}} $&{{a}}" });
  });
  it("prototype names are not resolved by inheritance", () =>
    expect(renderTemplate("{{constructor}}{{__proto__}}").missing).toHaveLength(
      2,
    ));
  it("counts code points and line breaks", () =>
    expect(renderTemplate("😀\r\n一\n")).toMatchObject({ chars: 5, lines: 3 }));
});
describe("phrase rules", () => {
  const rule = { from: "ab", to: "a", enabled: true, id: "x" };
  it("handles empty input and inactive rules", () => {
    expect(normalizePhrases("", [rule]).hits).toEqual([]);
    expect(normalizePhrases("ab", [{ ...rule, enabled: false }]).text).toBe(
      "ab",
    );
  });
  it("chooses longest, no cascading, positions", () => {
    const out = normalizePhrases("ab ab a", [
      { ...rule, from: "a", to: "z" },
      rule,
    ]);
    expect(out.text).toBe("a a z");
    expect(out.hits[0]).toMatchObject({ positions: [0, 3], count: 2 });
  });
  it("uses literal metacharacters and replacement", () =>
    expect(
      normalizePhrases(".*$[x]!", [{ ...rule, from: ".*$[x]", to: "$&" }]).text,
    ).toBe("$&!"));
});
describe("report parser", () => {
  it("empty", () =>
    expect(parseReport("")).toEqual({
      bugIds: [],
      severity: { P0: 0, P1: 0, P2: 0 },
      conclusion: "",
      snippet: "",
    }));
  it("groups complex IDs and repeated rows with highest priority", () => {
    const r = parseReport(
      "# 终检\r\n\r\n**暂缓**\n需要核实。\n\n- [P1] bug-ui-02.1\nBUG-UI-02.1 P0\n|NEW-02|p2|\nBUG-01 P1 NEW-03 P2",
    );
    expect(r.bugIds).toEqual(["BUG-UI-02.1", "NEW-02", "BUG-01", "NEW-03"]);
    expect(r.severity).toEqual({ P0: 1, P1: 1, P2: 2 });
    expect(r.conclusion).toBe("暂缓 需要核实。");
    expect(r.snippet).toContain("终检");
  });
  it("skips code fences, counts unnumbered severities", () => {
    expect(parseReport("```\nBUG-12 P0\n```\nP1 P2 P20")).toMatchObject({
      bugIds: [],
      severity: { P0: 0, P1: 1, P2: 1 },
    });
  });
});
describe("line diff", () => {
  it.each([
    ["", ""],
    ["a", ""],
    ["", "b"],
    ["a\na", "a"],
    ["a\nb\nc", "a\nx\nc"],
    ["a\r\n", "a\n"],
    ["a", "a\n"],
    ["甲\n乙", "乙\n甲"],
  ])("reconstruct %s → %s", (a, b) => {
    const d = diffLines(a, b);
    for (const [side, value] of [
      ["left", a],
      ["right", b],
    ] as const) {
      const rows = d.filter((row) => row[side] !== null);
      expect(rows.map((r) => r.text).join("\n")).toBe(
        value.replaceAll("\r", ""),
      );
      rows.forEach((row, i) => expect(row[side]).toBe(i + 1));
    }
  });
  it("aligns simple replacement", () =>
    expect(diffLines("x\ny", "x\nz").map((d) => d.type)).toEqual([
      "equal",
      "removed",
      "added",
    ]));
  it("bounds large changes", () =>
    expect(diffLines("a\n".repeat(3000), "b\n".repeat(3000))).toHaveLength(
      6001,
    ));
});
describe("markdown", () => {
  it("escapes all special characters", () =>
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;"));
  it("never emits raw tags or link attributes", () => {
    const html = renderMarkdown(
      "# <script>\n- **<img>**\n[x](javascript:alert())\n```\n</code><svg>\n",
    );
    expect(html).not.toMatch(/<(script|img|svg)|href=/);
    expect(html).toContain("<strong>&lt;img&gt;</strong>");
    expect(html.endsWith("</code></pre>")).toBe(true);
  });
  it("handles empty and list transitions", () => {
    expect(renderMarkdown("")).toBe("");
    expect(renderMarkdown("1. a\n> b")).toBe(
      "<ol><li>a</li></ol><blockquote>b</blockquote>",
    );
  });
});
