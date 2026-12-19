import { useEffect, useRef, useState } from "react";
import {
  Plus,
  Trash2,
  Download,
  Upload,
  Save,
  ArrowRight,
  AlertTriangle,
  Archive,
  Folder,
  FileJson2,
  ShieldAlert,
} from "lucide-react";
import {
  api,
  readLocal,
  desktop,
  dataDirectory,
  openDataDirectory,
} from "../api";
import {
  Heading,
  ScopeBadge,
  Modal,
  ConfirmModal,
  Empty,
  useDesk,
  message,
} from "../ui";
import {
  MAX_BACKUP,
  type BackupBundle,
  type ProjectContext,
} from "../core/types";
import { parseBackup } from "../core/validation";

const blank: ProjectContext = {
  id: "",
  name: "",
  version: "",
  techStack: "",
  repoPath: "",
  notes: "",
  invariants: "",
  verifyCmds: [],
  excludedPaths: [],
};

const lines = (value: string) =>
  value
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

export function Projects() {
  const { project, run, reload, notify, navigate, busy } = useDesk();
  const [creating, create] = useState(false);
  const [checkingDelete, setCheckingDelete] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [blockedCount, setBlockedCount] = useState<number | null>(null);

  const current = creating || !project ? blank : project;

  const handleDeleteClick = async () => {
    if (!current.id) return;
    setCheckingDelete(true);
    try {
      const linked = await api.reports(current.id, "");
      if (linked.length > 0) {
        setBlockedCount(linked.length);
      } else {
        setConfirmDelete(true);
      }
    } catch (e) {
      notify(message(e), "error");
    } finally {
      setCheckingDelete(false);
    }
  };

  const executeDelete = async () => {
    setConfirmDelete(false);
    run(async () => {
      try {
        await api.projects.remove(current.id);
        await reload("");
        notify(`已删除项目「${current.name}」`, "info");
      } catch (e) {
        const msg = message(e);
        if (msg.includes("关联报告")) {
          const linked = await api.reports(current.id, "").catch(() => []);
          setBlockedCount(linked.length || 1);
          return;
        }
        throw e;
      }
    });
  };

  return (
    <>
      <Heading
        title="项目约束"
        badge={
          <ScopeBadge
            tone="project"
            label={
              creating
                ? "新建项目档案"
                : current.name
                  ? `当前项目 · ${current.name}`
                  : "项目档案"
            }
          />
        }
        description="维护当前项目的版本、路径、验证命令与核心约束，Prompt 工坊会自动读取并填充。"
      >
        {project && !creating && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => create(true)}
          >
            <Plus />
            新建项目
          </button>
        )}
      </Heading>

      <form
        key={current.id || "new"}
        className="settings-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const values = Object.fromEntries(
            new FormData(e.currentTarget),
          ) as Record<Exclude<keyof ProjectContext, "id">, string>;
          run(async () => {
            const saved = await api.projects.save({
              ...values,
              id: current.id,
              verifyCmds: lines(values.verifyCmds),
              excludedPaths: lines(values.excludedPaths),
            });
            await reload(saved.id);
            create(false);
            notify(
              current.id
                ? `项目「${saved.name}」约束已保存`
                : `已创建项目「${saved.name}」`,
              "success",
            );
          });
        }}
      >
        {/* Basic Info Card */}
        <section className="panel overflow-hidden">
          <div className="panel-bar">
            <h2>
              <Folder />
              {current.id ? "基础档案" : "新建项目档案"}
            </h2>
            <span className="pill pill-project">项目作用域</span>
          </div>
          <div className="settings-card-body">
            <div className="form-grid">
              <label className="field">
                <span className="field-label">项目名称 *</span>
                <input
                  name="name"
                  required
                  placeholder="例如：DiskDesk"
                  defaultValue={current.name}
                />
              </label>
              <label className="field">
                <span className="field-label">当前版本 *</span>
                <input
                  name="version"
                  required
                  className="font-mono"
                  placeholder="例如：v1.3.7"
                  defaultValue={current.version}
                />
              </label>
              <label className="field span-2">
                <span className="field-label">仓库路径 *</span>
                <input
                  name="repoPath"
                  required
                  className="font-mono"
                  placeholder="例如：D:\\workspace\\my-project"
                  defaultValue={current.repoPath}
                />
              </label>
              <label className="field span-2">
                <span className="field-label">技术栈</span>
                <input
                  name="techStack"
                  placeholder="例如：React 18 / TypeScript / Tailwind CSS"
                  defaultValue={current.techStack}
                />
              </label>
            </div>
          </div>
        </section>

        {/* Constraints & Verification Card */}
        <section className="panel overflow-hidden">
          <div className="panel-bar">
            <h2>约束与验证</h2>
            <span className="muted text-[12px]">自动映射至 Prompt 变量</span>
          </div>
          <div className="settings-card-body">
            <div className="form-grid">
              <label className="field span-2">
                <span className="field-label">
                  <span>项目约束（invariants）</span>
                  <span className="muted font-normal">
                    会自动与技术栈合并填入 {"{{invariants}}"}
                  </span>
                </span>
                <textarea
                  rows={3}
                  name="invariants"
                  placeholder="列出禁止破坏的契约、安全红线或运行时依赖限制…"
                  defaultValue={current.invariants}
                />
              </label>
              <label className="field">
                <span className="field-label">验证命令（每行一条）</span>
                <textarea
                  rows={4}
                  name="verifyCmds"
                  className="font-mono text-[12.5px]"
                  placeholder={"npm test\nnpm run build"}
                  defaultValue={current.verifyCmds.join("\n")}
                />
              </label>
              <label className="field">
                <span className="field-label">排除路径（每行一项）</span>
                <textarea
                  rows={4}
                  name="excludedPaths"
                  className="font-mono text-[12.5px]"
                  placeholder={".git/\nnode_modules/\ndist/"}
                  defaultValue={current.excludedPaths.join("\n")}
                />
              </label>
              <label className="field span-2">
                <span className="field-label">备注</span>
                <textarea
                  rows={2}
                  name="notes"
                  placeholder="仅作档案备忘，不注入模板变量"
                  defaultValue={current.notes}
                />
              </label>
            </div>

            <hr className="my-1" />

            <div className="actions">
              {current.id && (
                <button
                  className="btn-danger-outline mr-auto"
                  type="button"
                  disabled={busy || checkingDelete}
                  onClick={handleDeleteClick}
                >
                  <Trash2 />
                  {checkingDelete ? "检查关联报告…" : "删除项目"}
                </button>
              )}
              {creating && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => create(false)}
                >
                  取消
                </button>
              )}
              <button type="submit" disabled={busy} className="btn-primary">
                <Save />
                保存项目
              </button>
            </div>
          </div>
        </section>
      </form>

      {blockedCount !== null && (
        <Modal
          title="无法直接删除该项目"
          close={() => setBlockedCount(null)}
          size="sm"
        >
          <div className="space-y-4">
            <div className="callout callout-warning">
              <ShieldAlert className="shrink-0 mt-0.5" />
              <div>
                项目「<strong>{current.name}</strong>」目前仍关联了{" "}
                <strong>{blockedCount}</strong> 份归档报告。为防止误删历史审查记录，请先导出备份，或在「报告归档」中清理相关报告后再删除项目。
              </div>
            </div>
            <div className="actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setBlockedCount(null);
                  navigate("backup");
                }}
              >
                <Download />
                前往备份
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setBlockedCount(null);
                  navigate("reports");
                }}
              >
                <Archive />
                前往报告归档（{blockedCount}）
              </button>
            </div>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <ConfirmModal
          title="确认删除项目"
          tone="danger"
          confirmLabel="确认删除"
          cancelLabel="保留项目"
          busy={busy}
          description={
            <>
              即将永久删除项目「<strong>{current.name}</strong>
              」（当前无关联报告）。此操作无法撤销。
            </>
          }
          onConfirm={executeDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

export function Rules() {
  const { rules, reload, run, notify, busy } = useDesk();
  const [rows, set] = useState(rules);

  useEffect(() => {
    set(rules);
  }, [rules]);

  const dirty = JSON.stringify(rows) !== JSON.stringify(rules);

  function change(id: string, patch: Partial<(typeof rows)[number]>) {
    set(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  return (
    <>
      <Heading
        title="术语规则"
        badge={<ScopeBadge tone="global" label="全局配置 · 对所有项目生效" />}
        description="统一表达规范。按原文匹配，重叠时较长词优先；仅作用于 Prompt 工坊预览与复制结果。"
      >
        <button
          type="button"
          className="btn-secondary"
          onClick={() =>
            set([
              ...rows,
              { id: crypto.randomUUID(), from: "", to: "", enabled: true },
            ])
          }
        >
          <Plus />
          添加规则
        </button>
      </Heading>

      <form
        className="settings-stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.saveRules(rows);
            await reload();
            notify("全局术语规则已保存", "success");
          });
        }}
      >
        <section className="panel overflow-hidden">
          <div className="panel-bar">
            <div className="panel-bar-title">
              <h2>表达替换规则</h2>
              <span className="pill tabular-nums">
                已启用 {rows.filter((r) => r.enabled).length} / {rows.length}
              </span>
              {dirty && <span className="pill pill-warning">有未保存更改</span>}
            </div>
            <span className="pill pill-global">全局作用域</span>
          </div>

          <div className="settings-card-body">
            {!rows.length ? (
              <Empty>
                <p className="m-0">还没有术语规则，点击右上角「添加规则」开始配置。</p>
              </Empty>
            ) : (
              <div className="space-y-2">
                {rows.map((r, i) => (
                  <div
                    key={r.id}
                    className={`rule-row ${r.enabled ? "" : "is-disabled"}`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`启用规则 ${i + 1}`}
                      checked={r.enabled}
                      onChange={(e) =>
                        change(r.id, { enabled: e.target.checked })
                      }
                    />
                    <input
                      aria-label={`原词 ${i + 1}`}
                      required
                      placeholder="原词（例如：地毯式排查）"
                      maxLength={120}
                      value={r.from}
                      onChange={(e) => change(r.id, { from: e.target.value })}
                    />
                    <span className="rule-arrow" aria-hidden="true">
                      <ArrowRight />
                    </span>
                    <input
                      className="rule-to-input"
                      aria-label={`替换为 ${i + 1}`}
                      placeholder="替换为（留空即移除）"
                      maxLength={300}
                      value={r.to}
                      onChange={(e) => change(r.id, { to: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn-icon rule-del danger"
                      aria-label={`移除规则 ${i + 1}`}
                      onClick={() => set(rows.filter((x) => x.id !== r.id))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <hr className="my-1" />

            <div className="actions">
              {dirty && (
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={busy}
                  onClick={() => set(rules)}
                >
                  放弃更改
                </button>
              )}
              <button
                type="submit"
                disabled={busy}
                className="btn-primary"
              >
                <Save />
                保存规则
              </button>
            </div>
          </div>
        </section>
      </form>
    </>
  );
}

export function Backup() {
  const { projects, templates, rules, reload, run, notify, busy } = useDesk();
  const [directory, setDirectory] = useState("");
  useEffect(() => {
    if (desktop)
      dataDirectory()
        .then(setDirectory)
        .catch((e) => notify(String(e), "error"));
  }, [notify]);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState<{
    fileName: string;
    bundle: BackupBundle;
  } | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const dragDepth = useRef(0);

  const loadBackupFile = (file?: File) => {
    if (!file) return;
    run(async () => {
      const bundle = parseBackup(await readLocal(file, ".json", MAX_BACKUP));
      setPending({ fileName: file.name, bundle });
      notify(`已解析备份文件「${file.name}」，请核对下方数量`, "info");
    });
  };

  const executeRestore = () => {
    if (!pending) return;
    const { bundle, fileName } = pending;
    setConfirmRestore(false);
    run(async () => {
      await api.restore(bundle);
      await reload("");
      setPending(null);
      notify(`已从「${fileName}」恢复全部数据`, "success");
    });
  };

  return (
    <>
      <Heading
        title="备份与恢复"
        badge={
          <ScopeBadge tone="global" label="全局数据 · 全量导出与覆盖恢复" />
        }
        description="导出包含所有项目、模板、术语规则与报告正文的完整 JSON 备份，或从本地备份恢复。"
      />

      <div className="settings-stack">
        {desktop && (
          <section className="panel overflow-hidden">
            <div className="panel-bar">
              <h2>
                <Folder />
                当前数据目录
              </h2>
              <button
                type="button"
                className="btn-secondary"
                disabled={!directory || busy}
                onClick={() =>
                  run(async () => {
                    await openDataDirectory();
                  })
                }
              >
                <Folder />
                打开数据文件夹
              </button>
            </div>
            <div className="settings-card-body">
              <code className="break-all select-text text-sm">
                {directory || "正在读取…"}
              </code>
            </div>
          </section>
        )}
        {/* Export Card */}
        <section className="panel overflow-hidden">
          <div className="panel-bar">
            <h2>
              <Download />
              导出完整备份
            </h2>
            <span className="pill pill-global">全局快照</span>
          </div>
          <div className="settings-card-body">
            <p className="muted m-0 leading-relaxed">
              导出的 JSON 文件包含当前工作台全部项目约束、Prompt 模板、全局术语规则以及归档报告正文。请妥善保管其中的本机路径和代码片段。
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="pill tabular-nums">
                当前项目：{projects.length}
              </span>
              <span className="pill tabular-nums">
                当前模板：{templates.length}
              </span>
              <span className="pill tabular-nums">
                当前规则：{rules.length}
              </span>
            </div>
            <div>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const bundle = await api.export();
                    const fileName = `RelayDesk-${new Date().toISOString().slice(0, 10)}.json`;
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(
                      new Blob([JSON.stringify(bundle, null, 2)], {
                        type: "application/json",
                      }),
                    );
                    a.download = fileName;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
                    notify(`已导出完整备份 ${fileName}`, "success");
                  })
                }
              >
                <Download />
                导出完整 JSON 备份
              </button>
            </div>
          </div>
        </section>

        {/* Restore Card */}
        <section className="panel overflow-hidden">
          <div className="panel-bar">
            <h2>
              <Upload />
              从备份恢复
            </h2>
            <span className="pill pill-warning">覆盖写入</span>
          </div>
          <div className="settings-card-body">
            <p className="muted m-0 leading-relaxed">
              恢复操作将全量覆盖当前所有本地数据，建议先执行一次导出备份。仅接受 RelayDesk v1 格式 JSON，最大 16 MiB。
            </p>

            {!pending ? (
              <label
                className={`drop ${dragging ? "drop-active" : ""}`}
                onDragEnter={(e) => {
                  e.preventDefault();
                  dragDepth.current++;
                  setDragging(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  dragDepth.current = Math.max(0, dragDepth.current - 1);
                  if (dragDepth.current === 0) setDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  dragDepth.current = 0;
                  setDragging(false);
                  loadBackupFile(e.dataTransfer.files[0]);
                }}
              >
                <FileJson2 />
                <span className="drop-title">
                  {dragging
                    ? "松开鼠标以解析备份 JSON"
                    : "拖拽备份 .json 文件到此处，或点击选择文件"}
                </span>
                <span className="drop-sub">
                  选择后不会立即写入，将先展示数量核对摘要供您确认
                </span>
                <input
                  className="sr-only"
                  type="file"
                  disabled={busy}
                  accept=".json"
                  onChange={(e) => {
                    loadBackupFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            ) : (
              <div className="summary-card">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <FileJson2 className="text-teal-700" />
                    <strong className="text-[13.5px] break-all">
                      {pending.fileName}
                    </strong>
                    <span className="pill-mono">
                      schema v{pending.bundle.schemaVersion}
                    </span>
                  </div>
                  <span className="pill pill-info">待确认恢复</span>
                </div>

                <div className="metric-grid">
                  <div className="metric-tile">
                    <span className="metric-label">将覆盖项目</span>
                    <span className="metric-value">
                      {pending.bundle.projects.length}
                    </span>
                    <span className="metric-diff">当前 {projects.length}</span>
                  </div>
                  <div className="metric-tile">
                    <span className="metric-label">将覆盖模板</span>
                    <span className="metric-value">
                      {pending.bundle.templates.length}
                    </span>
                    <span className="metric-diff">当前 {templates.length}</span>
                  </div>
                  <div className="metric-tile">
                    <span className="metric-label">将覆盖规则</span>
                    <span className="metric-value">
                      {pending.bundle.phraseRules.length}
                    </span>
                    <span className="metric-diff">当前 {rules.length}</span>
                  </div>
                  <div className="metric-tile">
                    <span className="metric-label">将覆盖报告</span>
                    <span className="metric-value">
                      {pending.bundle.reports.length}
                    </span>
                    <span className="metric-diff">全项目汇总</span>
                  </div>
                </div>

                {pending.bundle.projects.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="muted text-[12px]">包含项目：</span>
                    {pending.bundle.projects.slice(0, 8).map((p) => (
                      <span className="pill-mono" key={p.id}>
                        {p.name} ({p.version})
                      </span>
                    ))}
                    {pending.bundle.projects.length > 8 && (
                      <span className="muted text-[12px]">
                        等 {pending.bundle.projects.length} 个
                      </span>
                    )}
                  </div>
                )}

                <div className="callout callout-danger">
                  <AlertTriangle className="shrink-0 mt-0.5" />
                  <span>
                    恢复后，当前本地数据（未包含在此备份中的项目、模板、规则与报告）将被完全替换且无法自动撤销。
                  </span>
                </div>

                <div className="actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => setPending(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={busy}
                    onClick={() => setConfirmRestore(true)}
                  >
                    <Upload />
                    继续恢复备份
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {confirmRestore && pending && (
        <ConfirmModal
          title="二次确认：覆盖本地全部数据"
          tone="danger"
          confirmLabel="确认覆盖并恢复"
          cancelLabel="暂不恢复"
          busy={busy}
          description={
            <div className="space-y-2">
              <p className="m-0">
                即将使用备份文件 <strong>{pending.fileName}</strong> 覆盖当前全部本地数据：
              </p>
              <ul className="list-disc pl-5 m-0 space-y-0.5 text-[13px] tabular-nums">
                <li>{pending.bundle.projects.length} 个项目</li>
                <li>{pending.bundle.templates.length} 个 Prompt 模板</li>
                <li>{pending.bundle.phraseRules.length} 条全局术语规则</li>
                <li>{pending.bundle.reports.length} 份归档报告</li>
              </ul>
              <p className="m-0 text-red-700 font-medium text-[12.5px]">
                确认前请确保已导出当前数据的最新备份。
              </p>
            </div>
          }
          onConfirm={executeRestore}
          onCancel={() => setConfirmRestore(false)}
        />
      )}
    </>
  );
}
