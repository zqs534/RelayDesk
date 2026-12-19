import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  existsSync,
  symlinkSync,
  mkdirSync,
  linkSync,
  renameSync,
} from "node:fs";
import { createApi } from "../server/api";
import { FileStore } from "../server/store";
import { seed } from "../server/seed";
import { MAX_MARKDOWN, MAX_REQUEST, MAX_BACKUP } from "../src/core/types";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, renameSync: vi.fn(fs.renameSync) };
});
let root: string,
  path: string,
  base: string,
  server: ReturnType<typeof createApi>;
const example = {
  projectId: "diskdesk",
  version: "1.0",
  role: "GPT",
  round: 1,
  title: "测试",
  type: "只读审查",
  markdown: "# 检查\n\n暂缓\n\nBUG-01 P1",
};
async function api(
  route: string,
  method = "GET",
  body?: unknown,
  status = method === "POST" ? 201 : 200,
) {
  const res = await fetch(base + route, {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const result = await res.json();
  expect(res.status, JSON.stringify(result).slice(0, 250)).toBe(status);
  return result;
}
const read = (name: string) => readFileSync(join(path, name), "utf8");
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "relaydesk-"));
  path = join(root, "data");
  server = createApi(path).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  base = "http://127.0.0.1:" + address.port + "/api/";
});
afterEach(async () => {
  vi.restoreAllMocks();
  try {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
it("seeds readable data, health and rule list", async () => {
  expect(await api("health")).toEqual({ ok: true, version: "0.1.0" });
  expect(await api("backup/export")).toEqual(seed());
  expect(await api("phrase-rules")).toHaveLength(4);
  expect(read("reports/index.json")).toBe("[]");
  expect(read("projects.json")).toContain("\n  {");
});
for (const name of ["projects", "templates"] as const) {
  it(name + " CRUD and validation", async () => {
    const [{ id, ...input }] = await api(name);
    const created = await api(name, "POST", input);
    expect(created.id).not.toBe(id);
    expect(await api(name + "/" + created.id)).toEqual(created);
    const key = name === "projects" ? "name" : "title";
    const updated = await api(name + "/" + created.id, "PUT", {
      ...input,
      [key]: "changed",
    });
    expect(updated[key]).toBe("changed");
    await api(name, "POST", { ...input, id }, 400);
    await api(name + "/" + created.id, "DELETE");
    await api(name + "/" + created.id, "GET", undefined, 404);
    expect(await api(name)).toHaveLength(seed()[name].length);
  });
}
it("serializes concurrent creates without lost updates", async () => {
  const { id, ...input } = seed().projects[0];
  await Promise.all(
    ["A", "B", "C"].map((name) => api("projects", "POST", { ...input, name })),
  );
  expect(await api("projects")).toHaveLength(4);
});
it("rules persist incl. empty list, do not reseed", async () => {
  await api("phrase-rules", "PUT", [{ bad: true }], 400);
  await api("phrase-rules", "PUT", []);
  await api("projects/diskdesk", "DELETE");
  expect(new FileStore(path).load()).toMatchObject({
    phraseRules: [],
    projects: [],
  });
});
it("report filter, body, summary, compare, project reference and removal", async () => {
  const a = await api("reports", "POST", {
    ...example,
    markdown: example.markdown + "\n" + "a".repeat(700) + "Unique",
  });
  const b = await api("reports", "POST", { ...example, round: 2 });
  expect(read(a.filePath)).toBe(a.markdown);
  expect(read("reports/index.json")).not.toContain('"markdown"');
  expect(await api("reports/" + a.id)).toEqual(a);
  expect(a.summary.severity.P1).toBe(1);
  expect(await api("reports?projectId=diskdesk&q=unique")).toHaveLength(1);
  expect(await api("reports?projectId=xyz")).toHaveLength(0);
  const compare = "reports/compare?left=" + a.id + "&right=";
  expect(await api(compare + b.id)).toContainEqual(
    expect.objectContaining({ type: "removed" }),
  );
  await api(compare + a.id, "GET", undefined, 400);
  await api("projects/diskdesk", "DELETE", undefined, 409);
  await api("reports/" + a.id, "DELETE");
  expect(existsSync(join(path, a.filePath))).toBe(false);
  await api("reports/" + a.id, "GET", undefined, 404);
});
it("complete replacement restores reports and cleans obsolete files", async () => {
  const first = await api("reports", "POST", example);
  const bundle = await api("backup/export");
  await api("reports/" + first.id, "DELETE");
  const other = await api("reports", "POST", example);
  await api("backup/import", "POST", bundle, 200);
  expect(await api("backup/export")).toEqual(bundle);
  expect(read(first.filePath)).toBe(first.markdown);
  expect(existsSync(join(path, other.filePath))).toBe(false);
});
it("rejects inconsistent imports before writes", async () => {
  await api("reports", "POST", example);
  const bundle = await api("backup/export");
  for (const patch of [
    { id: "../outside" },
    { filePath: "../outside.md" },
    { filePath: "D:\\x.md" },
    { projectId: "missing" },
    { markdown: "different" },
    { round: 0 },
    { unknown: true },
  ]) {
    await api(
      "backup/import",
      "POST",
      { ...bundle, reports: [{ ...bundle.reports[0], ...patch }] },
      400,
    );
  }
  expect(await api("backup/export")).toEqual(bundle);
});
it("rejects malformed input and unsupported routes", async () => {
  await api("backup/import", "POST", "{", 400);
  await api("reports", "POST", { ...example, projectId: "none" }, 404);
  await api("reports", "POST", { ...example, markdown: " " }, 400);
  await api("reports/a%2Fb", "DELETE", undefined, 400);
  await api("reports", "PUT", {}, 405);
  await api("unlisted", "GET", undefined, 404);
  expect(
    (await fetch(base + "projects", { method: "POST", body: "{}" })).status,
  ).toBe(415);
  expect(
    (
      await fetch(base + "projects", {
        headers: { Origin: "https://example.com" },
      })
    ).status,
  ).toBe(403);
});
it("enforces limits in bytes on reports, general requests and imports", async () => {
  await api(
    "reports",
    "POST",
    { ...example, markdown: "字".repeat(Math.ceil(MAX_MARKDOWN / 3)) },
    400,
  );
  await api("templates", "POST", "x".repeat(MAX_REQUEST + 1), 413);
  await api("backup/import", "POST", "x".repeat(MAX_BACKUP + 1), 413);
});
it("uses same-directory temp files and atomic rename for JSON and markdown", async () => {
  const spy = vi.mocked(renameSync).mockClear();
  const record = await api("reports", "POST", example);
  expect(spy.mock.calls.map((c) => c[1])).toEqual([
    join(path, ".pending.json"),
    join(path, record.filePath),
    join(path, "reports/index.json"),
  ]);
  for (const [temp, target] of spy.mock.calls) {
    expect(dirname(String(temp))).toBe(dirname(String(target)));
    expect(String(temp)).toMatch(/\.tmp$/);
  }
  expect(
    readdirSync(path, { recursive: true }).some(
      (f) => String(f).endsWith(".tmp") || f === ".pending.json",
    ),
  ).toBe(false);
});
it("preserves the old file and removes the temp on failed rename", async () => {
  const before = read("projects.json");
  const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(renameSync)
    .mockImplementationOnce(fs.renameSync)
    .mockImplementationOnce(() => {
      throw new Error("interrupted");
    });
  await api("projects/diskdesk", "DELETE", undefined, 500);
  expect(read("projects.json")).toBe(before);
  expect(readdirSync(path).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  expect(new FileStore(path).load().projects).toEqual([]);
});
it("replays interrupted snapshot on restart", () => {
  const next = { ...seed(), templates: [] };
  writeFileSync(join(path, ".pending.json"), JSON.stringify(next));
  expect(new FileStore(path).load()).toEqual(next);
  expect(existsSync(join(path, ".pending.json"))).toBe(false);
});
it("preserves corrupt disk data without reinitializing", async () => {
  writeFileSync(join(path, "projects.json"), "{");
  await api("projects", "POST", {}, 500);
  expect(() => new FileStore(path)).toThrow();
  expect(read("projects.json")).toBe("{");
});
it("refuses nonempty unknown directories", () => {
  const other = join(root, "other");
  mkdirSync(other);
  writeFileSync(join(other, "notes.txt"), "keep");
  expect(() => new FileStore(other)).toThrow();
  expect(readdirSync(other)).toEqual(["notes.txt"]);
});
it("refuses a linked reports directory before reading or writing", async () => {
  const outside = join(root, "outside");
  mkdirSync(outside);
  rmSync(join(path, "reports", "index.json"));
  rmSync(join(path, "reports"), { recursive: true });
  symlinkSync(outside, join(path, "reports"), "junction");
  await api("reports", "POST", example, 500);
  expect(readdirSync(outside)).toEqual([]);
});
it("refuses hardlinked files", async () => {
  linkSync(join(path, "projects.json"), join(root, "other.json"));
  await api("projects", "GET", undefined, 500);
});
it("rejects linked ancestors before creating a data directory", () => {
  const other = join(root, "elsewhere");
  mkdirSync(other);
  symlinkSync(other, join(root, "redirect"), "junction");
  expect(() => new FileStore(join(root, "redirect", "new"))).toThrow();
  expect(readdirSync(other)).toEqual([]);
});
it("rejects corrupt metadata on disk before reading the linked path", async () => {
  const report = await api("reports", "POST", example);
  writeFileSync(
    join(path, "reports", "index.json"),
    JSON.stringify([
      {
        ...JSON.parse(read("reports/index.json"))[0],
        filePath: "../outside.md",
      },
    ]),
  );
  await api("reports/" + report.id, "GET", undefined, 500);
  expect(read(report.filePath)).toBe(example.markdown);
});
it("refuses invalid UTF-16 without corrupting later reads", async () => {
  await api("reports", "POST", { ...example, markdown: "\ud800" }, 400);
  expect(await api("reports")).toEqual([]);
});
