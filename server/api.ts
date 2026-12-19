import { createServer, type IncomingMessage } from "node:http";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import {
  MAX_REQUEST,
  MAX_BACKUP,
  type ReportDetail,
  type BackupBundle,
} from "../src/core/types";
import * as validate from "../src/core/validation";
import { diffLines } from "../src/core/diff";
import { parseReport } from "../src/core/reportParser";
import { FileStore, metadata } from "./store";

class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function requireItem<T extends { id: string }>(rows: T[], key: string) {
  validate.id.parse(key);
  const item = rows.find((row) => row.id === key);
  if (!item) throw new Problem(404, "记录不存在");
  return item;
}
async function readJson(req: IncomingMessage, limit: number) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? ""))
    throw new Problem(415, "请使用 application/json");
  const large = new Problem(413, "请求体过大");
  if (Number(req.headers["content-length"]) > limit) throw large;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw large;
    chunks.push(chunk);
  }
  try {
    return validate.parseJson(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    throw new Problem(400, "JSON 格式损坏");
  }
}
function route(store: FileStore, method: string, url: URL, body: unknown) {
  const match =
    /^\/api\/(projects|templates|phrase-rules|reports|backup)(?:\/([a-z0-9_-]+))?$/.exec(
      url.pathname,
    );
  if (!match) throw new Problem(404, "接口不存在");
  const [, resource, key] = match;
  const get = method === "GET",
    post = method === "POST",
    put = method === "PUT",
    del = method === "DELETE";
  const q = url.searchParams;
  let data: BackupBundle;
  try {
    data = store.load();
  } catch {
    throw new Problem(
      500,
      "本地数据损坏或路径异常，已停止读写，请检查数据目录",
    );
  }
  function commit(
    patch: Partial<BackupBundle>,
    result: unknown = { ok: true },
  ) {
    store.save({ ...data, ...patch }, data);
    return result;
  }
  if (resource === "backup") {
    if (get && key === "export") return data;
    if (post && key === "import") return commit(validate.backup.parse(body));
  }
  if (resource === "projects" || resource === "templates") {
    const rows: { id: string }[] = data[resource];
    if (get) return key ? requireItem(rows, key) : rows;
    if (key) requireItem(rows, key);
    if (key && del) {
      if (
        resource === "projects" &&
        data.reports.some((r) => r.projectId === key)
      )
        throw new Problem(409, "该项目仍有关联报告，请先备份并删除报告");
      return commit({ [resource]: rows.filter((r) => r.id !== key) });
    }
    if ((post && !key) || (put && key)) {
      const input =
        resource === "projects"
          ? validate.projectInput.parse(body)
          : validate.templateInput.parse(body);
      const item = { ...input, id: key || randomUUID() };
      return commit(
        {
          [resource]: key
            ? rows.map((r) => (r.id === key ? item : r))
            : [...rows, item],
        },
        item,
      );
    }
  }
  if (resource === "phrase-rules" && !key) {
    if (get) return data.phraseRules;
    if (put) {
      const phraseRules = validate.rules.parse(body);
      return commit({ phraseRules }, phraseRules);
    }
  }
  if (resource === "reports") {
    if (get && key === "compare") {
      const left = requireItem(data.reports, q.get("left") ?? "");
      const right = requireItem(data.reports, q.get("right") ?? "");
      if (left === right) throw new Problem(400, "请选择两份不同的报告");
      return diffLines(left.markdown, right.markdown);
    }
    if (get && key) return requireItem(data.reports, key);
    if (get) {
      const projectId = q.get("projectId"),
        term = q.get("q")?.trim().toLowerCase() ?? "";
      if (projectId !== null) validate.id.parse(projectId);
      return data.reports
        .filter(
          (r) =>
            (!projectId || r.projectId === projectId) &&
            (!term ||
              [r.title, r.markdown, r.role, r.version, r.type].some((field) =>
                field.toLowerCase().includes(term),
              )),
        )
        .map(metadata)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    if (post && !key) {
      const input = validate.reportInput.parse(body);
      requireItem(data.projects, input.projectId);
      const id = randomUUID();
      const report: ReportDetail = {
        ...input,
        id,
        summary: parseReport(input.markdown),
        createdAt: new Date().toISOString(),
        filePath: "reports/" + id + ".md",
      };
      return commit({ reports: [report, ...data.reports] }, report);
    }
    if (del && key) {
      requireItem(data.reports, key);
      return commit({ reports: data.reports.filter((r) => r.id !== key) });
    }
  }
  throw new Problem(405, "该接口不支持此操作");
}

export function createApi(path: string) {
  const store = new FileStore(path);
  return createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
      if (
        !local.test(req.headers.host ?? "") ||
        (req.headers.origin &&
          !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(
            req.headers.origin,
          )) ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        throw new Problem(403, "仅允许本机请求");
      const raw = req.url ?? "";
      if (!raw.startsWith("/api/") || raw.split("?")[0].match(/%|\\|\.\./))
        throw new Problem(400, "非法接口路径");
      const url = new URL(raw, "http://127.0.0.1");
      const method = req.method ?? "";
      const restore = url.pathname === "/api/backup/import";
      const body = ["POST", "PUT"].includes(method)
        ? await readJson(req, restore ? MAX_BACKUP : MAX_REQUEST)
        : undefined;
      const result =
        method === "GET" && url.pathname === "/api/health"
          ? { ok: true, version: "0.1.0" }
          : route(store, method, url, body);
      res.statusCode = method === "POST" && !restore ? 201 : 200;
      res.end(
        JSON.stringify(
          result,
          null,
          restore || url.pathname === "/api/backup/export" ? 2 : 0,
        ),
      );
    } catch (error) {
      const issue = error instanceof ZodError ? error.issues[0] : null;
      const problem =
        error instanceof Problem
          ? error
          : issue
            ? new Problem(400, issue.path.join(".") + " " + issue.message)
            : new Problem(500, "本地文件读写失败，请检查目录及权限");
      res.statusCode = problem.status;
      res.end(JSON.stringify({ error: problem.message }));
    }
  });
}
