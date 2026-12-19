import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Plus,
  Check,
  Braces,
  Eye,
  Pencil,
  Copy,
  Trash2,
  Save,
  Undo2,
  ArrowRight,
  ChevronDown,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";
import { api } from "../api";
import {
  Heading,
  ScopeBadge,
  RoleBadge,
  Modal,
  ConfirmModal,
  Empty,
  useDesk,
  message,
} from "../ui";
import { roles, type PromptTemplate } from "../core/types";
import {
  context,
  renderTemplate,
  statistics,
  variables,
} from "../core/templateEngine";
import { normalizePhrases } from "../core/phraseNormalizer";
import { diffLines } from "../core/diff";

const labels: Record<string, string> = {
  focus: "审查重点",
  extra: "补充说明",
  bugs: "本批问题",
  round: "复核轮次",
  previous_report: "上轮报告",
  decision: "终检结论",
};

const builtinLabels: Record<string, string> = {
  project_name: "项目名称",
  repo_path: "仓库路径",
  version: "当前版本",
  invariants: "技术栈与约束",
  verify_cmds: "验证命令",
  excluded_paths: "排除路径",
};

function Editor({
  initial,
  close,
  select,
}: {
  initial: PromptTemplate;
  close: () => void;
  select: (id: string) => void;
}) {
  const { reload, notify } = useDesk();
  const [draft, set] = useState(initial);
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function submit(remove = false) {
    lock(true);
    try {
      let id = "";
      if (remove) await api.templates.remove(draft.id);
      else id = (await api.templates.save(draft)).id;
      await reload();
      select(id);
      close();
      notify(remove ? "模板已删除" : "模板已保存", remove ? "info" : "success");
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
      setConfirmDelete(false);
    }
  }

  return (
    <>
      <Modal
        title={draft.id ? "编辑模板" : "新建模板"}
        close={close}
        size="lg"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="form-grid">
            <label className="field">
              <span className="field-label">适用角色</span>
              <select
                value={draft.role}
                onChange={(e) =>
                  set({
                    ...draft,
                    role: e.target.value as PromptTemplate["role"],
                  })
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
              <span className="field-label">模板标题</span>
              <input
                required
                maxLength={200}
                placeholder="例如：全仓库只读 Code Review"
                value={draft.title}
                onChange={(e) => set({ ...draft, title: e.target.value })}
              />
            </label>
          </div>
          <label className="field">
            <span className="field-label">简介说明</span>
            <input
              placeholder="简短说明这个模板的使用场景"
              value={draft.description}
              onChange={(e) => set({ ...draft, description: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field-label">
              <span>模板正文</span>
              <span className="muted font-normal">
                支持 {"{{变量名}}"} 占位符
              </span>
            </span>
            <textarea
              required
              rows={12}
              maxLength={64000}
              className="font-mono text-[12.5px]"
              value={draft.body}
              onChange={(e) => set({ ...draft, body: e.target.value })}
            />
          </label>
          <p className="muted m-0 leading-relaxed">
            内置变量：
            {Object.keys(context()).map((key, idx) => (
              <span key={key}>
                {idx > 0 ? "、" : ""}
                <code className="pill-mono mx-0.5">{key}</code>
              </span>
            ))}
          </p>
          {initial.id && initial.body !== draft.body && (
            <details>
              <summary className="link cursor-pointer text-[12.5px]">
                查看正文改动对比
              </summary>
              <div className="inline-diff scroller">
                {diffLines(initial.body, draft.body).map((line, i) => (
                  <div className={`inline-diff-row ${line.type}`} key={i}>
                    <span>
                      {line.type === "added"
                        ? "+"
                        : line.type === "removed"
                          ? "-"
                          : "·"}
                    </span>
                    <span>{line.text || " "}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
          {error && (
            <div className="callout callout-danger" role="alert">
              <span>{error}</span>
            </div>
          )}
          <div className="actions pt-1">
            {draft.id && (
              <button
                type="button"
                disabled={busy}
                className="btn-danger-outline mr-auto"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 />
                删除模板
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={close}
            >
              取消
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              <Save />
              保存模板
            </button>
          </div>
        </form>
      </Modal>

      {confirmDelete && (
        <ConfirmModal
          title="确认删除模板"
          description={
            <>
              即将删除模板「<strong>{draft.title || "未命名模板"}</strong>
              」。此操作无法撤销，已归档的历史报告不会受到影响。
            </>
          }
          confirmLabel="确认删除"
          cancelLabel="保留模板"
          tone="danger"
          busy={busy}
          onConfirm={() => submit(true)}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

type Parts = ReturnType<typeof renderTemplate>["parts"];

function Preview({ parts }: { parts: Parts }) {
  if (parts.some((p) => p.text.length > 100000) || parts.length > 5000) {
    return (
      <pre className="flex-1 whitespace-pre-wrap break-all p-4 max-h-[70vh] overflow-auto m-0 font-mono text-[12.5px]">
        {parts.map((p) => p.text).join("")}
      </pre>
    );
  }
  const rows: ReactNode[][] = [[]];
  for (const part of parts) {
    part.text.split(/\r\n?|\n/).forEach((text, i) => {
      if (i) rows.push([]);
      if (text)
        rows.at(-1)!.push(
          part.kind === "text" ? (
            text
          ) : (
            <mark className={part.kind} key={rows.at(-1)!.length}>
              {text}
            </mark>
          ),
        );
    });
  }
  return (
    <div className="code-view">
      {rows.map((row, i) => (
        <div className="code-line" key={i}>
          <span className="code-line-num">{i + 1}</span>
          <div
            className={`code-line-text ${String(row[0] ?? "").startsWith("#") ? "is-heading" : ""}`}
          >
            {row.length ? row : "\u200b"}
          </div>
        </div>
      ))}
    </div>
  );
}

function Workspace({
  template: t,
  edit,
}: {
  template: PromptTemplate;
  edit: () => void;
}) {
  const { project, rules, run, notify, navigate } = useDesk();
  const [values, set] = useState<Record<string, string>>(
    (): Record<string, string> =>
      t.id === "review"
        ? {
            focus:
              "重点检查本次变更的正确性、边界情况、潜在回归风险、性能与可维护性。",
            extra: "请用简洁、可操作的方式说明影响与建议，按优先级排序。",
          }
        : {},
  );
  const [applied, apply] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
  const slotRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const builtins = context(project);
  const usedVars = new Set(variables(t.body));
  const usedBuiltins = Object.entries(builtins).filter(([key]) =>
    usedVars.has(key),
  );
  const unusedBuiltins = Object.entries(builtins).filter(
    ([key]) => !usedVars.has(key),
  );

  let out, normalized;
  try {
    out = renderTemplate(t.body, project, values);
    normalized = normalizePhrases(out.text, rules);
  } catch (e) {
    return (
      <div className="panel panel-body space-y-3">
        <div className="callout callout-danger" role="alert">
          <span>{message(e)}</span>
        </div>
        <div className="actions justify-start">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => set({})}
          >
            清空变量
          </button>
          <button type="button" className="btn-secondary" onClick={edit}>
            编辑模板
          </button>
        </div>
      </div>
    );
  }

  const text = applied ? normalized.text : out.text;
  const stats = statistics(text);
  const filledCustomCount = out.custom.filter(
    (key) => !!(values[key] ?? "").trim(),
  ).length;
  const totalMissing = out.missing.length;

  const focusSlot = (key: string) => {
    const el = slotRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  };

  const performCopy = () =>
    run(async () => {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setConfirmCopy(false);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
      notify(
        applied
          ? "已复制规范化后的 Prompt 到剪贴板"
          : "已复制 Prompt 到剪贴板",
        "success",
      );
    });

  return (
    <div className="workspace-grid">
      {/* Left Pane: Variable Slots */}
      <section className="panel" aria-label="变量配置">
        <div className="panel-bar">
          <div className="panel-bar-title">
            <h2>
              <Braces />
              变量配置
            </h2>
            {totalMissing > 0 ? (
              <span className="pill pill-warning tabular-nums">
                待填 {totalMissing} 项
              </span>
            ) : (
              <span className="pill pill-success">全部就绪</span>
            )}
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={edit}
          >
            <Pencil />
            编辑模板
          </button>
        </div>

        <div className="panel-body space-y-4">
          {/* Auto-filled Project Builtins */}
          <div>
            <div className="var-section-head">
              <h3>
                项目变量
                <span className="pill pill-success">自动填充</span>
              </h3>
              <button
                type="button"
                className="link text-[12px]"
                onClick={() => navigate("projects")}
              >
                修改项目约束
              </button>
            </div>
            <div className="builtin-list">
              {(usedBuiltins.length ? usedBuiltins : Object.entries(builtins)).map(
                ([key, v]) => {
                  const hasVal = !!v.trim();
                  return (
                    <div
                      key={key}
                      className={`builtin-item ${hasVal ? "" : "is-empty"}`}
                    >
                      <div className="builtin-item-top">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <code className="pill-mono">{key}</code>
                          <span className="text-[11.5px] text-slate-500">
                            {builtinLabels[key] ?? key}
                          </span>
                        </span>
                        <span
                          className={`pill ${hasVal ? "pill-success" : "pill-warning"}`}
                        >
                          {hasVal ? "已自动填充" : "未配置"}
                        </span>
                      </div>
                      <p className="builtin-val">
                        {hasVal ? v : "（项目中暂未设置此字段）"}
                      </p>
                    </div>
                  );
                },
              )}
            </div>

            {usedBuiltins.length > 0 && unusedBuiltins.length > 0 && (
              <details className="unused-details">
                <summary>
                  <span>当前模板未引用的项目变量（{unusedBuiltins.length}）</span>
                  <ChevronDown />
                </summary>
                <div className="unused-body">
                  {unusedBuiltins.map(([key, v]) => (
                    <div key={key} className="text-[12px]">
                      <code className="pill-mono mr-1.5">{key}</code>
                      <span className="text-slate-500 break-words">
                        {v || "未设置"}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          <hr className="my-1" />

          {/* Custom User Slots */}
          <div>
            <div className="var-section-head">
              <h3>自定义变量</h3>
              {out.custom.length > 0 && (
                <span
                  className={`pill tabular-nums ${filledCustomCount === out.custom.length ? "pill-success" : "pill-warning"}`}
                >
                  已填 {filledCustomCount} / {out.custom.length}
                </span>
              )}
            </div>

            {!out.custom.length ? (
              <p className="muted m-0">
                此模板仅使用项目自动填充变量，可直接复制右侧结果。
              </p>
            ) : (
              <div className="slot-list">
                {out.custom.map((key) => {
                  const val = Object.hasOwn(values, key) ? values[key] : "";
                  const isFilled = !!val.trim();
                  return (
                    <div
                      key={key}
                      className={`slot-card ${isFilled ? "is-filled" : "is-missing"}`}
                    >
                      <div className="slot-head">
                        <label
                          htmlFor={`slot-${key}`}
                          className="slot-title cursor-pointer"
                        >
                          <span>
                            {Object.hasOwn(labels, key) ? labels[key] : key}
                          </span>
                          <code className="pill-mono">{`{{${key}}}`}</code>
                        </label>
                        <div className="slot-actions">
                          <span
                            className={`pill ${isFilled ? "pill-success" : "pill-warning"}`}
                          >
                            {isFilled ? "已填写" : "待填写"}
                          </span>
                          {val && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              aria-label={`清空 ${key}`}
                              onClick={() => {
                                set({ ...values, [key]: "" });
                                apply(false);
                              }}
                            >
                              <RotateCcw />
                              清空
                            </button>
                          )}
                        </div>
                      </div>
                      <textarea
                        id={`slot-${key}`}
                        ref={(el) => {
                          slotRefs.current[key] = el;
                        }}
                        rows={3}
                        placeholder={`填写 ${Object.hasOwn(labels, key) ? labels[key] : key}…`}
                        value={val}
                        onChange={(e) => {
                          set({ ...values, [key]: e.target.value });
                          apply(false);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Right Pane: Live Preview & Term Normalization */}
      <section className="panel preview-panel" aria-label="实时预览">
        <div className="panel-bar">
          <div className="panel-bar-title">
            <h2>
              <Eye />
              实时预览
            </h2>
            {applied && normalized.count > 0 && (
              <span className="pill pill-success">
                <CheckCircle2 />
                已应用规范
              </span>
            )}
          </div>
          <button
            type="button"
            className={copied ? "btn-success" : "btn-primary"}
            onClick={() => {
              if (out.missing.length) setConfirmCopy(true);
              else performCopy();
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "已复制" : "复制 Prompt"}
          </button>
        </div>

        <Preview parts={applied ? [{ kind: "text", text }] : out.parts} />

        {out.missing.length > 0 && (
          <div className="missing-strip">
            <AlertTriangle className="shrink-0" />
            <span className="font-medium">仍有未填变量（点击跳转填写）：</span>
            {out.missing.map((key) =>
              out.custom.includes(key) ? (
                <button
                  key={key}
                  type="button"
                  className="missing-chip"
                  onClick={() => focusSlot(key)}
                >
                  {`{{${key}}}`}
                </button>
              ) : (
                <button
                  key={key}
                  type="button"
                  className="missing-chip"
                  title="来自项目约束，点击前往项目约束配置"
                  onClick={() => navigate("projects")}
                >
                  {`{{${key}}}`}
                </button>
              ),
            )}
          </div>
        )}

        {/* Dedicated Term Normalization Panel */}
        <div className="norm-panel">
          <div className="norm-head">
            <div className="flex items-center gap-2 flex-wrap">
              <h3>
                <Sparkles />
                术语规范化
              </h3>
              {normalized.count === 0 ? (
                <span className="pill pill-success">
                  <CheckCircle2 />
                  检测通过 · 0 处命中
                </span>
              ) : applied ? (
                <span className="pill pill-success tabular-nums">
                  已应用 {normalized.count} 处替换
                </span>
              ) : (
                <span className="pill pill-warning tabular-nums">
                  命中 {normalized.count} 处待规范表达
                </span>
              )}
            </div>

            {normalized.count > 0 && (
              <button
                type="button"
                className={
                  applied
                    ? "btn-secondary btn-sm"
                    : "btn-primary btn-sm"
                }
                onClick={() => {
                  const next = !applied;
                  apply(next);
                  notify(
                    next
                      ? `已应用 ${normalized.count} 处术语替换`
                      : "已撤销术语替换，恢复原文",
                    "info",
                  );
                }}
              >
                {applied ? (
                  <>
                    <Undo2 />
                    一键撤销替换
                  </>
                ) : (
                  <>
                    <Check />
                    一键应用替换（{normalized.count}）
                  </>
                )}
              </button>
            )}
          </div>

          {normalized.count > 0 && (
            <div className="norm-list">
              {normalized.hits.map((h) => (
                <div
                  key={h.rule.id}
                  className={`norm-row ${applied ? "is-applied" : ""}`}
                >
                  <code className="term-from">{h.rule.from}</code>
                  <ArrowRight className="norm-arrow" aria-hidden="true" />
                  <code className="term-to">{h.rule.to || "（移除）"}</code>
                  <span className="norm-count">× {h.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="preview-footer">
          <div className="preview-stats">
            <span>字符：{stats.chars}</span>
            <span>·</span>
            <span>行数：{stats.lines}</span>
            {out.custom.length > 0 && (
              <>
                <span>·</span>
                <span>
                  自定义变量：{filledCustomCount}/{out.custom.length}
                </span>
              </>
            )}
          </div>
          <span className="muted text-[11.5px]">
            复制内容与上方预览逐字一致
          </span>
        </footer>
      </section>

      {confirmCopy && (
        <ConfirmModal
          title="仍有未填变量"
          tone="warning"
          confirmLabel="保留占位符并复制"
          cancelLabel="返回填写"
          description={
            <div className="space-y-2">
              <p className="m-0">
                当前 Prompt 中仍有 <strong>{out.missing.length}</strong>{" "}
                个未填充变量，复制后将保留原始占位符：
              </p>
              <div className="flex flex-wrap gap-1.5">
                {out.missing.map((key) => (
                  <code key={key} className="pill-mono">
                    {`{{${key}}}`}
                  </code>
                ))}
              </div>
            </div>
          }
          onConfirm={performCopy}
          onCancel={() => setConfirmCopy(false)}
        />
      )}
    </div>
  );
}

export function Workshop() {
  const { templates, project } = useDesk();
  const [filter, filterBy] = useState("全部");
  const [id, select] = useState("");
  const [draft, edit] = useState<PromptTemplate>();

  const choices = templates.filter(
    (t) => filter === "全部" || t.role === filter,
  );
  const active = choices.find((t) => t.id === id) ?? choices[0];

  const countByRole = (role: string) =>
    role === "全部"
      ? templates.length
      : templates.filter((t) => t.role === role).length;

  return (
    <>
      <Heading
        title="Prompt 工坊"
        badge={
          project ? (
            <ScopeBadge tone="project" label={`当前项目 · ${project.name}`} />
          ) : undefined
        }
        description="选择角色模板并填写任务变量，实时预览并一键复制标准化 Prompt。"
      >
        <button
          type="button"
          className="btn-secondary"
          onClick={() =>
            edit({
              id: "",
              role: roles.find((r) => r === filter) ?? "Gemini",
              title: "",
              body: "",
              description: "",
            })
          }
        >
          <Plus />
          新建模板
        </button>
      </Heading>

      <div className="capsule-bar scroller" role="group" aria-label="按角色筛选模板">
        {["全部", ...roles].map((r) => (
          <button
            key={r}
            type="button"
            className="capsule"
            aria-pressed={filter === r}
            onClick={() => {
              filterBy(r);
              select("");
            }}
          >
            {r !== "全部" && (
              <span className={`role-dot role-dot-${r}`} aria-hidden="true" />
            )}
            <span>{r}</span>
            <span className="capsule-count">{countByRole(r)}</span>
          </button>
        ))}
      </div>

      {active ? (
        <>
          <div className="templates-grid">
            {choices.map((t) => {
              const isSelected = t.id === active.id;
              return (
                <button
                  type="button"
                  className="tile"
                  key={t.id}
                  title={t.description}
                  aria-pressed={isSelected}
                  onClick={() => select(t.id)}
                >
                  <div className="tile-head">
                    <RoleBadge role={t.role} />
                    {isSelected && (
                      <span className="tile-check" aria-hidden="true">
                        <Check />
                      </span>
                    )}
                  </div>
                  <strong className="tile-title">{t.title}</strong>
                  {t.description && (
                    <span className="tile-desc">{t.description}</span>
                  )}
                </button>
              );
            })}
          </div>
          <Workspace
            key={active.id}
            template={active}
            edit={() => edit(active)}
          />
        </>
      ) : (
        <Empty>
          <p className="m-0">这个角色还没有模板，点击右上角「新建模板」开始。</p>
        </Empty>
      )}

      {draft && (
        <Editor
          initial={draft}
          close={() => edit(undefined)}
          select={(next) => {
            filterBy("全部");
            select(next);
          }}
        />
      )}
    </>
  );
}
