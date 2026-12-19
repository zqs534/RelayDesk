import type {
  ProjectContext,
  PromptTemplate,
  PhraseRule,
  ReportInput,
  ReportRecord,
  ReportDetail,
  BackupBundle,
} from "./core/types";
import type { DiffLine } from "./core/diff";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { diffLines } from "./core/diff";

export const desktop = isTauri();
export const dataDirectory = () => invoke<string>("data_directory");
export const openDataDirectory = () => invoke<void>("open_data_directory");

async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  if (desktop) {
    try {
      // Keep JSON escapes intact, including a UTF-16 unit cut by summary.slice().
      const json = await invoke<string>("request", {
        path,
        method,
        body: JSON.stringify(body ?? null),
      });
      return JSON.parse(json) as T;
    } catch (error) {
      throw new Error(String(error));
    }
  }
  const response = await fetch("/api/" + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "请求失败");
  return result;
}
function resource<T extends { id: string }>(path: string) {
  return {
    list: () => request<T[]>(path),
    save: ({ id, ...input }: T) =>
      request<T>(id ? path + "/" + id : path, id ? "PUT" : "POST", input),
    remove: (id: string) => request(path + "/" + id, "DELETE"),
  };
}
export const api = {
  health: () => request<{ ok: boolean; version: string }>("health"),
  projects: resource<ProjectContext>("projects"),
  templates: resource<PromptTemplate>("templates"),
  rules: () => request<PhraseRule[]>("phrase-rules"),
  saveRules: (rules: PhraseRule[]) =>
    request<PhraseRule[]>("phrase-rules", "PUT", rules),
  reports: (projectId: string, q: string) =>
    request<ReportRecord[]>("reports?" + new URLSearchParams({ projectId, q })),
  detail: (id: string) => request<ReportDetail>("reports/" + id),
  create: (input: ReportInput) =>
    request<ReportDetail>("reports", "POST", input),
  removeReport: (id: string) => request("reports/" + id, "DELETE"),
  compare: (left: string, right: string) =>
    desktop
      ? request<[string, string]>(
          "reports/compare?" + new URLSearchParams({ left, right }),
        ).then(([a, b]) => diffLines(a, b))
      : request<DiffLine[]>(
          "reports/compare?" + new URLSearchParams({ left, right }),
        ),
  export: () => request<BackupBundle>("backup/export"),
  restore: (bundle: BackupBundle) => request("backup/import", "POST", bundle),
};
export async function readLocal(file: File, ext: string, limit: number) {
  if (!file.name.toLowerCase().endsWith(ext))
    throw new Error("请选择 " + ext + " 文件");
  if (file.size > limit)
    throw new Error("文件过大，上限为 " + limit / 1024 + " KiB");
  return new TextDecoder("utf-8", { fatal: true }).decode(
    await file.arrayBuffer(),
  );
}
