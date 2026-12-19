import { z } from "zod";
import {
  roles,
  reportTypes,
  MAX_BACKUP,
  MAX_MARKDOWN,
  type BackupBundle,
} from "./types";
import { parseReport } from "./reportParser";

export const bytes = (s: string) => new TextEncoder().encode(s).byteLength;
const required = (max = 200) =>
  z
    .string()
    .max(max)
    .refine((s) => !!s.trim() && !s.includes("\0"), "不能为空或含有空字符");
const text = z.string().max(16000);
export const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)
  .refine((s) => !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s), "无效 ID");
const list = z.array(required(1024)).max(100);
export const projectInput = z
  .object({
    name: required(),
    repoPath: required(2048),
    version: required(100),
    techStack: text,
    invariants: text,
    verifyCmds: list,
    excludedPaths: list,
    notes: text,
  })
  .strict();
export const templateInput = z
  .object({
    title: required(),
    role: z.enum(roles),
    body: required(64000),
    description: text,
  })
  .strict();
export const project = projectInput.extend({ id });
export const template = templateInput.extend({ id });
export const rule = z
  .object({
    id,
    from: required(120),
    to: z.string().max(300),
    enabled: z.boolean(),
  })
  .strict();
function collection<T extends { id: string }>(schema: z.ZodType<T>) {
  return z
    .array(schema)
    .max(5000)
    .refine(
      (rows) => new Set(rows.map((r) => r.id)).size === rows.length,
      "ID 重复",
    );
}
export const rules = collection(rule).refine(
  (rows) =>
    rows.length <= 200 && new Set(rows.map((r) => r.from)).size === rows.length,
  "规则超出 200 条或原词重复",
);
const meta = z
  .object({
    projectId: id,
    version: required(100),
    round: z.number().int().min(1).max(9999),
    role: z.enum(roles),
    type: z.enum(reportTypes),
    title: required(),
  })
  .strict();
const markdown = required(MAX_MARKDOWN)
  .refine((s) => !/[\uD800-\uDFFF]/u.test(s), "Markdown 含无效 Unicode 字符")
  .refine((s) => bytes(s) <= MAX_MARKDOWN, "Markdown 超出 512 KiB");
export const reportInput = meta.extend({ markdown });
const count = z.number().int().nonnegative();
const summary = z
  .object({
    bugIds: z.array(z.string().max(100)),
    severity: z.object({ P0: count, P1: count, P2: count }).strict(),
    conclusion: z.string().max(500),
    snippet: z.string().max(1000),
  })
  .strict();
const record = meta.extend({
  id,
  summary,
  createdAt: z.string().datetime(),
  filePath: z.string(),
});
const pathMatches = (r: { filePath: string; id: string }) =>
  r.id !== "compare" && r.filePath === "reports/" + r.id + ".md";
export const reportIndex = collection(
  record.refine(pathMatches, "非法报告路径"),
);
export const backup = z
  .object({
    schemaVersion: z.literal(1),
    projects: collection(project),
    templates: collection(template),
    phraseRules: rules,
    reports: collection(
      record.extend({ markdown }).refine(pathMatches, "非法报告路径"),
    ),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    const projects = new Set(bundle.projects.map((p) => p.id));
    for (const report of bundle.reports) {
      if (!projects.has(report.projectId))
        ctx.addIssue({ code: "custom", message: "报告引用了不存在的项目" });
      if (
        JSON.stringify(parseReport(report.markdown)) !==
        JSON.stringify(report.summary)
      )
        ctx.addIssue({ code: "custom", message: "报告摘要与正文不一致" });
    }
    if (bytes(JSON.stringify(bundle, null, 2)) > MAX_BACKUP)
      ctx.addIssue({
        code: "custom",
        message: "完整数据超过 16 MiB，请先精简数据",
      });
  });
export function parseJson(input: string): unknown {
  try {
    return JSON.parse(input);
  } catch {
    throw new SyntaxError("JSON 格式损坏");
  }
}
export function parseBackup(input: string): BackupBundle {
  if (bytes(input) > MAX_BACKUP) throw new RangeError("备份超出 16 MiB");
  return backup.parse(parseJson(input));
}
