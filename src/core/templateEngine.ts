import type { ProjectContext } from "./types";
const slot = /\{\{\s*([A-Za-z_]\w*)\s*\}\}/g;
export function variables(body: string) {
  return [...new Set(Array.from(body.matchAll(slot), (m) => m[1]))];
}
export function context(project?: ProjectContext) {
  return {
    repo_path: project?.repoPath ?? "",
    version: project?.version ?? "",
    invariants: [project?.techStack, project?.invariants]
      .filter(Boolean)
      .join(" · "),
    verify_cmds: project?.verifyCmds.join("\n") ?? "",
    excluded_paths: project?.excludedPaths.join("、") ?? "",
    project_name: project?.name ?? "",
  };
}
export function statistics(text: string) {
  return {
    chars: Array.from(text).length,
    lines: text ? text.split(/\r\n?|\n/).length : 0,
  };
}
export function renderTemplate(
  body: string,
  project?: ProjectContext,
  values: Record<string, string> = {},
) {
  const builtins = context(project);
  const custom = variables(body).filter(
    (name) => !Object.hasOwn(builtins, name),
  );
  const data = { ...values, ...builtins } as Record<string, string>;
  const filled: Record<string, string> = Object.create(null);
  const missing = new Set<string>();
  const parts: { text: string; kind: "text" | "missing" | "filled" }[] = [];
  let offset = 0,
    size = 0;
  for (const m of body.matchAll(slot)) {
    const name = m[1];
    const value = Object.hasOwn(data, name) ? data[name] : "";
    const found = !!value.trim();
    if (found) filled[name] = value;
    else missing.add(name);
    size += m.index - offset + (found ? value.length : m[0].length);
    if (size > 1000000)
      throw new RangeError("预览超过 100 万字符，请缩短变量内容");
    parts.push(
      { text: body.slice(offset, m.index), kind: "text" },
      { text: found ? value : m[0], kind: found ? "filled" : "missing" },
    );
    offset = m.index + m[0].length;
  }
  parts.push({ text: body.slice(offset), kind: "text" });
  if (size + body.length - offset > 1000000)
    throw new RangeError("预览超过 100 万字符，请缩短变量内容");
  const text = parts.map((p) => p.text).join("");
  return {
    text,
    parts,
    custom,
    filled,
    missing: [...missing],
    ...statistics(text),
  };
}
