import { useEffect, useMemo, useRef, useState } from "react";
import {
  Columns2,
  Trash2,
  FileUp,
  Search,
  Plus,
  Save,
  FileText,
  X,
  Sparkles,
  CheckCircle2,
  Clock,
  Layers,
} from "lucide-react";
import { api, readLocal } from "../api";
import {
  Heading,
  ScopeBadge,
  RoleBadge,
  SeverityBadges,
  Empty,
  Modal,
  ConfirmModal,
  useDesk,
  message,
} from "../ui";
import {
  roles,
  reportTypes,
  MAX_MARKDOWN,
  type ReportDetail,
  type ReportInput,
  type ReportRecord,
  type Role,
} from "../core/types";
import type { DiffLine } from "../core/diff";
import { renderMarkdown } from "../core/markdown";
import { parseReport } from "../core/reportParser";

function inferReportMeta(
  fileName: string,
  markdown: string,
  fallbackVersion: string,
): Partial<ReportInput> & { detected: string[] } {
  const baseName = fileName.replace(/\.md$/i, "").trim();
  const head = markdown.split(/\r\n?|\n/).slice(0, 30).join("\n");
  const source = `${baseName}\n${head}`;
  const detected: string[] = [];
  const result: Partial<ReportInput> = {};

  // Title: prefer first H1 heading, fallback to filename
  const h1 = head.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const title = (h1 || baseName).slice(0, 200);
  if (title) {
    result.title = title;
    detected.push("标题");
  }

  // Version: semver pattern like v1.3.7 or 0.1.0
  const verMatch =
    baseName.match(/\bv?(\d+\.\d+\.\d+(?:[-.][A-Za-z0-9]+)*)\b/i) ??
    head.match(/\bv(\d+\.\d+\.\d+(?:[-.][A-Za-z0-9]+)*)\b/i);
  if (verMatch) {
    const raw = verMatch[0];
    result.version = raw.toLowerCase().startsWith("v") ? raw : `v${raw}`;
    detected.push("版本");
  } else if (fallbackVersion) {
    result.version = fallbackVersion;
  }

  // Round: 第2轮 / round 2 / r2
  const roundMatch =
    source.match(/第\s*(\d{1,4})\s*轮/) ??
    source.match(/(?:^|[\s_\-/])(?:round|r)[-_\s]?(\d{1,4})(?=$|[\s_\-./])/i);
  if (roundMatch) {
    const n = Number(roundMatch[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 9999) {
      result.round = n;
      detected.push("轮次");
    }
  }

  // Role
  const rolePatterns: [Role, RegExp][] = [
    ["Antigravity", /\bantigravity\b/i],
    ["Gemini", /\bgemini\b/i],
    ["GPT", /\bgpt\b/i],
    ["Release", /\brelease\b|发版/i],
  ];
  for (const [role, re] of rolePatterns) {
    if (re.test(source)) {
      result.role = role;
      detected.push("角色");
      break;
    }
  }

  // Report type
  const typePatterns: [(typeof reportTypes)[number], RegExp][] = [
    ["只读审查", /只读审查|code\s*review|审查报告|\breview\b/i],
    ["问题分诊", /分诊|triage/i],
    ["修复记录", /修复记录|修复报告|bug\s*fix|\bfix\b/i],
    ["终检", /终检|放行|gate/i],
    ["发版", /发版|release\s*notes|发布清单/i],
  ];
  for (const [kind, re] of typePatterns) {
    if (re.test(source)) {
      result.type = kind;
      detected.push("类型");
      break;
    }
  }

  return { ...result, detected };
}

function ImportReport({
  close,
  saved,
}: {
  close: () => void;
  saved: (id: string) => void;
}) {
  const { project } = useDesk();
  const [form, set] = useState<ReportInput>({
    projectId: project!.id,
    version: project!.version,
    round: 1,
    title: "",
    role: "Gemini",
    type: "只读审查",
    markdown: "",
  });
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [loadedFile, setLoadedFile] = useState("");
  const [detected, setDetected] = useState<string[]>([]);
  const dragDepth = useRef(0);

  async function read(file?: File) {
    if (!file) return;
    lock(true);
    try {
      const markdown = await readLocal(file, ".md", MAX_MARKDOWN);
      const inferred = inferReportMeta(file.name, markdown, project!.version);
      set((old) => ({
        ...old,
        title: inferred.title ?? file.name.slice(0, -3),
        version: inferred.version ?? old.version,
        round: inferred.round ?? old.round,
        role: inferred.role ?? old.role,
        type: inferred.type ?? old.type,
        markdown,
      }));
      setLoadedFile(file.name);
      setDetected(inferred.detected);
      fail("");
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }

  const parsed = useMemo(() => parseReport(form.markdown), [form.markdown]);

  return (
    <Modal close={close} title="导入 Markdown 报告" size="lg">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          lock(true);
          try {
            saved((await api.create(form)).id);
          } catch (e) {
            fail(message(e));
          } finally {
            lock(false);
          }
        }}
      >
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
            read(e.dataTransfer.files[0]);
          }}
        >
          <FileUp />
          <span className="drop-title">
            {dragging
              ? "松开鼠标以导入 Markdown 报告"
              : loadedFile
                ? `已载入：${loadedFile}`
                : "拖拽 .md 文件到此处，或点击选择文件"}
          </span>
          <span className="drop-sub">
            UTF-8 Markdown · 单份上限 512 KiB · 自动识别标题、版本、轮次与角色
          </span>
          <input
            disabled={busy}
            type="file"
            className="sr-only"
            accept=".md"
            onChange={(e) => {
              read(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>

        {detected.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="pill pill-success">
              <Sparkles />
              已自动识别并预填：{detected.join("、")}
            </span>
            <span className="muted text-[11.5px]">保存前可随时手动微调</span>
          </div>
        )}

        <label className="field">
          <span className="field-label">报告标题</span>
          <input
            required
            maxLength={200}
            placeholder="例如：v1.3.7 第一轮全仓库只读审查"
            value={form.title}
            onChange={(e) => set({ ...form, title: e.target.value })}
          />
        </label>

        <div className="form-grid">
          <label className="field">
            <span className="field-label">版本</span>
            <input
              required
              className="font-mono"
              value={form.version}
              onChange={(e) => set({ ...form, version: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field-label">轮次</span>
            <input
              type="number"
              required
              min={1}
              max={9999}
              className="font-mono tabular-nums"
              value={form.round || ""}
              onChange={(e) => set({ ...form, round: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            <span className="field-label">角色</span>
            <select
              value={form.role}
              onChange={(e) =>
                set({ ...form, role: e.target.value as ReportInput["role"] })
              }
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">报告类型</span>
            <select
              value={form.type}
              onChange={(e) =>
                set({ ...form, type: e.target.value as ReportInput["type"] })
              }
            >
              {reportTypes.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field">
          <span className="field-label">
            <span>Markdown 正文</span>
            <span className="muted font-normal tabular-nums">
              {form.markdown.length.toLocaleString()} /{" "}
              {MAX_MARKDOWN.toLocaleString()}
            </span>
          </span>
          <textarea
            required
            rows={8}
            maxLength={MAX_MARKDOWN}
            className="font-mono text-[12.5px]"
            placeholder="也可以直接在此粘贴 Markdown 报告内容"
            value={form.markdown}
            onChange={(e) => set({ ...form, markdown: e.target.value })}
          />
        </label>

        {error && (
          <div className="callout callout-danger" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="actions pt-1">
          <div className="flex items-center gap-2 mr-auto flex-wrap">
            <span className="pill tabular-nums">
              BUG/NEW {parsed.bugIds.length}
            </span>
            <SeverityBadges severity={parsed.severity} compact />
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            <Save />
            保存报告
          </button>
        </div>
      </form>
    </Modal>
  );
}

function timeline(rows: ReportRecord[]) {
  const groups = new Map<string, Map<number, ReportRecord[]>>();
  for (const r of rows) {
    if (!groups.has(r.version)) groups.set(r.version, new Map());
    const rounds = groups.get(r.version)!;
    if (!rounds.has(r.round)) rounds.set(r.round, []);
    rounds.get(r.round)!.push(r);
  }
  return [...groups];
}

function Comparison({
  lines,
  names,
  close,
}: {
  lines: DiffLine[];
  names: string[];
  close: () => void;
}) {
  const [page, set] = useState(0);
  const count = Math.max(1, Math.ceil(lines.length / 500));
  const stats = useMemo(() => {
    let added = 0,
      removed = 0,
      equal = 0;
    for (const l of lines) {
      if (l.type === "added") added++;
      else if (l.type === "removed") removed++;
      else equal++;
    }
    return { added, removed, equal };
  }, [lines]);

  return (
    <section className="panel overflow-hidden" aria-label="左右分栏报告对比">
      <div className="panel-bar">
        <div className="panel-bar-title flex-wrap">
          <h2>
            <Columns2 />
            报告对比
          </h2>
          <span className="pill pill-success tabular-nums">
            + {stats.added} 新增
          </span>
          <span className="pill pill-danger tabular-nums">
            - {stats.removed} 删除
          </span>
          <span className="pill tabular-nums">· {stats.equal} 相同</span>
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={close}>
          <X />
          退出对比
        </button>
      </div>

      <div className="diff-viewport">
        <div className="diff-grid">
          <div className="diff-col-head">
            <span className="diff-col-kicker">基准 · 左侧</span>
            <span className="diff-col-name" title={names[0]}>
              {names[0]}
            </span>
          </div>
          <div className="diff-col-head">
            <span className="diff-col-kicker">对比 · 右侧</span>
            <span className="diff-col-name" title={names[1]}>
              {names[1]}
            </span>
          </div>

          {lines.slice(page * 500, page * 500 + 500).map((line, i) => (
            <div className="contents" key={`${page}-${i}`}>
              {(["left", "right"] as const).map((side) => {
                const lineNum = line[side];
                const present = lineNum !== null;
                const cellType = present ? line.type : "gap";
                const symbol = !present
                  ? ""
                  : line.type === "removed"
                    ? "-"
                    : line.type === "added"
                      ? "+"
                      : "·";
                return (
                  <div
                    key={side}
                    className={`diff-cell ${cellType} ${side === "right" ? "is-right" : ""}`}
                  >
                    <span className="diff-num">{present ? lineNum : ""}</span>
                    <span className="diff-sign" aria-hidden="true">
                      {symbol}
                    </span>
                    <span className="diff-text">
                      {present ? line.text || "\u200b" : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {count > 1 && (
        <div className="actions p-3 border-t border-slate-200 justify-center">
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={!page}
            onClick={() => set(page - 1)}
          >
            上一页
          </button>
          <span className="muted tabular-nums px-2">
            第 {page + 1} / {count} 页
          </span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={page + 1 >= count}
            onClick={() => set(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </section>
  );
}

function Reader({
  report: r,
  removed,
}: {
  report: ReportDetail;
  removed: () => void;
}) {
  const { run, busy } = useDesk();
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <>
      <section className="panel overflow-hidden" aria-label="报告正文">
        <div className="panel-bar">
          <div className="panel-bar-title">
            <FileText className="text-teal-700 shrink-0" />
            <h2 className="break-words">{r.title}</h2>
          </div>
          <button
            type="button"
            className="btn-danger-outline btn-sm"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 />
            删除报告
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="reader-meta">
            <span className="pill-mono">{r.version}</span>
            <span className="pill">第 {r.round} 轮</span>
            <RoleBadge role={r.role} />
            <span className="pill">{r.type}</span>
            <span className="inline-flex items-center gap-1 text-[12px] text-slate-500 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              {new Date(r.createdAt).toLocaleString()}
            </span>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <span className="pill tabular-nums font-semibold">
              BUG/NEW × {r.summary.bugIds.length}
            </span>
            <SeverityBadges severity={r.summary.severity} />
          </div>

          {!!r.summary.bugIds.length && (
            <div className="bug-chip-list">
              {r.summary.bugIds.map((bugId) => (
                <span className="bug-chip" key={bugId}>
                  {bugId}
                </span>
              ))}
            </div>
          )}

          <div className="conclusion-box">
            <div className="conclusion-label">结论摘要</div>
            <p className="conclusion-text">
              {r.summary.conclusion || "暂无自动提取的结论摘要。"}
            </p>
          </div>

          <article
            className="markdown"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(r.markdown) }}
          />
        </div>
      </section>

      {confirmDelete && (
        <ConfirmModal
          title="确认删除归档报告"
          tone="danger"
          confirmLabel="确认删除"
          cancelLabel="保留报告"
          busy={busy}
          description={
            <>
              即将永久删除报告「<strong>{r.title}</strong>
              」（{r.version} · 第 {r.round} 轮）及其 Markdown 正文，无法恢复。
            </>
          }
          onConfirm={() => {
            setConfirmDelete(false);
            run(async () => {
              await api.removeReport(r.id);
              removed();
            });
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

export function Reports() {
  const { project, run, notify } = useDesk();
  const [query, search] = useState("");
  const [rows, list] = useState<ReportRecord[]>();
  const [id, select] = useState("");
  const [detail, show] = useState<ReportDetail>();
  const [checked, check] = useState<string[]>([]);
  const [diff, compare] = useState<DiffLine[]>();
  const [open, toggle] = useState(false);
  const [revision, refresh] = useState(0);
  const [error, fail] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const projectId = project!.id;
  const current = rows?.find((r) => r.id === id) ?? rows?.[0];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "/" && !inField && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        api
          .reports(projectId, query)
          .then((result) => {
            if (live) {
              list(result);
              fail("");
            }
          })
          .catch((e) => {
            if (live) fail(message(e));
          }),
      query ? 180 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [projectId, query, revision]);

  useEffect(() => {
    let live = true;
    if (current)
      api
        .detail(current.id)
        .then((result) => {
          if (live) show(result);
        })
        .catch((e) => {
          if (live) fail(message(e));
        });
    return () => {
      live = false;
    };
  }, [current]);

  const reset = (next: string) => {
    check([]);
    compare(undefined);
    search("");
    select(next);
    show(undefined);
    list(undefined);
    refresh((n) => n + 1);
    toggle(false);
  };

  const names = checked.map(
    (key) => rows?.find((r) => r.id === key)?.title ?? "",
  );

  return (
    <>
      <Heading
        title="报告归档"
        badge={
          project ? (
            <ScopeBadge tone="project" label={`当前项目 · ${project.name}`} />
          ) : undefined
        }
        description="按版本与轮次归档审查报告，支持全文检索、严重级别追踪与左右分栏 Diff 对比。"
      >
        <button
          type="button"
          className="btn-primary"
          onClick={() => toggle(true)}
        >
          <Plus />
          导入报告
        </button>
      </Heading>

      <div className="reports-toolbar">
        <div className="search-wrap">
          <Search className="search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            aria-label="搜索报告"
            placeholder="搜索标题、版本、角色或全文…"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              check([]);
              compare(undefined);
            }}
          />
          {query ? (
            <button
              type="button"
              className="search-clear"
              aria-label="清除搜索"
              onClick={() => {
                search("");
                check([]);
                compare(undefined);
                searchRef.current?.focus();
              }}
            >
              <X />
            </button>
          ) : (
            <kbd className="search-kbd" aria-hidden="true">
              /
            </kbd>
          )}
        </div>

        <div className="compare-controls">
          {checked.length > 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                check([]);
                compare(undefined);
              }}
            >
              清除勾选
            </button>
          )}
          <button
            type="button"
            className={checked.length === 2 ? "btn-primary" : "btn-secondary"}
            disabled={checked.length !== 2}
            onClick={() =>
              run(async () =>
                compare(await api.compare(checked[0], checked[1])),
              )
            }
          >
            <Columns2 />
            开始对比 ({checked.length}/2)
          </button>
        </div>
      </div>

      {error && (
        <div className="callout callout-danger mb-3" role="alert">
          <span>{error}</span>
        </div>
      )}

      {diff ? (
        <Comparison
          lines={diff}
          names={names}
          close={() => compare(undefined)}
        />
      ) : !rows ? (
        <Empty>
          <p className="m-0">正在读取报告归档…</p>
        </Empty>
      ) : !rows.length ? (
        <Empty>
          <p className="m-0">
            {query
              ? `未找到匹配「${query}」的报告。`
              : `「${project!.name}」尚无归档报告。点击「导入报告」拖拽或粘贴 Markdown 即可归档。`}
          </p>
        </Empty>
      ) : (
        <div className="archive-grid">
          <aside className="panel overflow-hidden" aria-label="版本时间线">
            <div className="panel-bar">
              <div className="panel-bar-title">
                <h2>
                  <Layers />
                  版本时间线
                </h2>
                <span className="pill tabular-nums">{rows.length} 份</span>
              </div>
              {checked.length === 1 && (
                <span className="pill pill-info">再选 1 份对比</span>
              )}
            </div>

            <div className="timeline-scroll scroller">
              {timeline(rows).map(([version, rounds]) => {
                const versionCount = [...rounds.values()].reduce(
                  (sum, list) => sum + list.length,
                  0,
                );
                return (
                  <section className="timeline-group" key={version}>
                    <span className="timeline-node" aria-hidden="true" />
                    <div className="timeline-version-head">
                      <span className="pill-mono font-semibold">{version}</span>
                      <span className="muted text-[11.5px] tabular-nums">
                        {versionCount} 份报告
                      </span>
                    </div>

                    {[...rounds]
                      .sort(([a], [b]) => b - a)
                      .map(([round, items]) => (
                        <div className="timeline-round" key={round}>
                          <p className="timeline-round-label">第 {round} 轮</p>
                          {items.map((r) => {
                            const checkIdx = checked.indexOf(r.id);
                            const isChecked = checkIdx !== -1;
                            const isActive = current === r;
                            return (
                              <div
                                key={r.id}
                                className={`entry ${isActive ? "selected" : ""}`}
                              >
                                <div className="entry-check-col">
                                  <input
                                    type="checkbox"
                                    aria-label={`对比 ${r.title}`}
                                    checked={isChecked}
                                    disabled={!isChecked && checked.length === 2}
                                    onChange={(e) =>
                                      check(
                                        e.target.checked
                                          ? [...checked, r.id]
                                          : checked.filter((v) => v !== r.id),
                                      )
                                    }
                                  />
                                  {isChecked && (
                                    <span className="side-tag">
                                      {checkIdx === 0 ? "左" : "右"}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  className="entry-btn"
                                  onClick={() => select(r.id)}
                                >
                                  <strong className="entry-title">
                                    {r.title}
                                  </strong>
                                  <div className="entry-meta-row">
                                    <RoleBadge role={r.role} />
                                    <span className="pill">{r.type}</span>
                                    <span className="entry-date">
                                      {new Date(
                                        r.createdAt,
                                      ).toLocaleDateString()}
                                    </span>
                                  </div>
                                  <div className="entry-meta-row">
                                    <span
                                      className={`pill tabular-nums ${r.summary.bugIds.length > 0 ? "pill-project" : ""}`}
                                    >
                                      BUG/NEW {r.summary.bugIds.length}
                                    </span>
                                    <SeverityBadges
                                      severity={r.summary.severity}
                                      compact
                                    />
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                  </section>
                );
              })}
            </div>
          </aside>

          {detail && detail.id === current?.id ? (
            <Reader
              report={detail}
              removed={() => {
                reset("");
                notify("报告已删除", "info");
              }}
            />
          ) : (
            <Empty icon={<CheckCircle2 />}>
              <p className="m-0">正在加载报告正文…</p>
            </Empty>
          )}
        </div>
      )}

      {open && (
        <ImportReport
          close={() => toggle(false)}
          saved={(next) => {
            reset(next);
            notify("报告已归档", "success");
          }}
        />
      )}
    </>
  );
}
