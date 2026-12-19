import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve, dirname } from "node:path";
import type { BackupBundle, ReportDetail } from "../src/core/types";
import { MAX_BACKUP, MAX_MARKDOWN } from "../src/core/types";
import {
  backup,
  id,
  parseBackup,
  parseJson,
  reportIndex,
} from "../src/core/validation";
import { seed } from "./seed";

const json = (data: unknown) => JSON.stringify(data, null, 2);
const pending = ".pending.json";
const indexFile = "reports/index.json";
const files = [
  "projects.json",
  "templates.json",
  "phrase-rules.json",
  indexFile,
  pending,
];
export function metadata({ markdown, ...record }: ReportDetail) {
  return record;
}
function stat(file: string) {
  return lstatSync(file, { throwIfNoEntry: false });
}
function directory(path: string) {
  const info = stat(path);
  if (
    !info?.isDirectory() ||
    info.isSymbolicLink() ||
    realpathSync.native(path).toLowerCase() !== path.toLowerCase()
  )
    throw new Error("数据目录路径无效或含链接");
}
export class FileStore {
  readonly root: string;
  constructor(path: string) {
    this.root = resolve(path);
    let parent = this.root;
    while (!stat(parent)) {
      if (dirname(parent) === parent) throw new Error("数据目录不可用");
      parent = dirname(parent);
    }
    directory(parent);
    mkdirSync(this.root, { recursive: true });
    directory(this.root);
    const fresh = readdirSync(this.root).length === 0;
    const reports = join(this.root, "reports");
    if (fresh) mkdirSync(reports);
    directory(reports);
    if (fresh) this.save(seed());
    else this.load();
  }
  private file(name: string) {
    directory(this.root);
    if (!files.includes(name)) {
      const match = /^reports\/([a-z0-9_-]+)\.md$/.exec(name);
      if (!match || !id.safeParse(match[1]).success)
        throw new Error("非法文件路径");
    }
    if (name.includes("/")) directory(join(this.root, "reports"));
    const file = join(this.root, name);
    const info = stat(file);
    if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink > 1))
      throw new Error("拒绝链接或非常规文件");
    return file;
  }
  private read(name: string, limit = MAX_BACKUP) {
    const file = this.file(name);
    if ((stat(file)?.size ?? Infinity) > limit)
      throw new Error("文件缺失或过大");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      readFileSync(file),
    );
  }
  private atomic(name: string, value: string) {
    const file = this.file(name);
    const tmp = join(dirname(file), "." + randomUUID() + ".tmp");
    try {
      writeFileSync(tmp, value, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      renameSync(tmp, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" && stat(tmp))
        unlinkSync(tmp);
      throw error;
    }
  }
  load(): BackupBundle {
    if (stat(this.file(pending))) this.apply(parseBackup(this.read(pending)));
    const records = reportIndex.parse(parseJson(this.read(indexFile)));
    let budget = MAX_BACKUP;
    const reports = records.map((record) => {
      const markdown = this.read(
        record.filePath,
        Math.min(MAX_MARKDOWN, budget),
      );
      budget -= Buffer.byteLength(markdown);
      return { ...record, markdown };
    });
    return backup.parse({
      schemaVersion: 1,
      projects: parseJson(this.read("projects.json")),
      templates: parseJson(this.read("templates.json")),
      phraseRules: parseJson(this.read("phrase-rules.json")),
      reports,
    });
  }
  // A validated snapshot is a redo journal. Complete any interrupted commit on next load.
  save(input: BackupBundle, previous?: BackupBundle) {
    const next = backup.parse(input);
    for (const file of [...files, ...next.reports.map((r) => r.filePath)])
      this.file(file);
    this.atomic(pending, json(next));
    this.apply(next, previous);
  }
  private apply(next: BackupBundle, previous?: BackupBundle) {
    const before =
      previous?.reports ??
      (stat(this.file(indexFile))
        ? reportIndex.parse(parseJson(this.read(indexFile)))
        : []);
    const old = new Map(previous?.reports.map((r) => [r.id, r.markdown]));
    for (const r of next.reports)
      if (old.get(r.id) !== r.markdown) this.atomic(r.filePath, r.markdown);
    const keep = new Set(next.reports.map((r) => r.id));
    for (const r of before) {
      if (!keep.has(r.id)) {
        const path = this.file(r.filePath);
        if (stat(path)) unlinkSync(path);
      }
    }
    for (const [name, key] of [
      ["projects.json", "projects"],
      ["templates.json", "templates"],
      ["phrase-rules.json", "phraseRules"],
    ] as const) {
      if (!previous || json(previous[key]) !== json(next[key]))
        this.atomic(name, json(next[key]));
    }
    this.atomic(indexFile, json(next.reports.map(metadata)));
    unlinkSync(this.file(pending));
  }
}
