import { createRoot } from "react-dom/client";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  Layers,
  Folder,
  ChevronDown,
  FileText,
  WandSparkles,
  Archive,
  ArrowRightLeft,
  CircleAlert,
  X,
  RefreshCw,
} from "lucide-react";
import { api } from "./api";
import {
  DeskContext,
  Empty,
  ToastStack,
  message,
  type Desk,
  type PageKey,
  type ToastItem,
  type ToastTone,
} from "./ui";
import { Workshop } from "./pages/Workshop";
import { Projects, Rules, Backup } from "./pages/Settings";
import { Reports } from "./pages/Reports";
import type { ProjectContext } from "./core/types";
import "./styles.css";

const navGroups: {
  label: string;
  items: { key: PageKey; title: string; icon: typeof Layers }[];
}[] = [
  {
    label: "当前项目",
    items: [
      { key: "workshop", title: "Prompt 工坊", icon: WandSparkles },
      { key: "reports", title: "报告归档", icon: Archive },
      { key: "projects", title: "项目约束", icon: FileText },
    ],
  },
  {
    label: "全局配置",
    items: [
      { key: "rules", title: "术语规则", icon: Layers },
      { key: "backup", title: "备份与恢复", icon: ArrowRightLeft },
    ],
  },
];

const pageMap: Record<PageKey, () => JSX.Element> = {
  workshop: Workshop,
  reports: Reports,
  projects: Projects,
  rules: Rules,
  backup: Backup,
};

const orderedKeys: PageKey[] = [
  "workshop",
  "reports",
  "projects",
  "rules",
  "backup",
];

function App() {
  const [page, setPage] = useState<PageKey>("workshop");
  const [state, setState] = useState<
    Pick<Desk, "rules" | "templates" | "projects"> & { version: string }
  >();
  const [selected, select] = useState("");
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(false);

  const lock = useRef(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const paused = useRef(new Set<string>());

  const project: ProjectContext | undefined =
    state?.projects.find((p) => p.id === selected) ?? state?.projects[0];

  const dismissToast = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    paused.current.delete(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleToast = useCallback(
    (id: string) => {
      const prev = timers.current.get(id);
      if (prev) clearTimeout(prev);
      if (paused.current.has(id)) return;
      const t = setTimeout(() => dismissToast(id), 2800);
      timers.current.set(id, t);
    },
    [dismissToast],
  );

  const holdToast = useCallback(
    (id: string, shouldHold: boolean) => {
      if (shouldHold) {
        paused.current.add(id);
        const t = timers.current.get(id);
        if (t) clearTimeout(t);
        timers.current.delete(id);
      } else {
        paused.current.delete(id);
        scheduleToast(id);
      }
    },
    [scheduleToast],
  );

  const notify = useCallback(
    (text: string, tone: ToastTone = "success") => {
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-2), { id, message: text, tone }]);
      scheduleToast(id);
      const doc = document as Document & {
        ariaNotify?: (msg: string) => void;
      };
      if (typeof doc.ariaNotify === "function") {
        try {
          doc.ariaNotify(text);
        } catch {
          // ignore if unsupported
        }
      }
    },
    [scheduleToast],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((t) => clearTimeout(t));
      map.clear();
    };
  }, []);

  const navigate = useCallback((next: PageKey) => {
    setPage(next);
    setError("");
  }, []);

  const reload = useCallback(async (id?: string) => {
    const [health, projects, templates, rules] = await Promise.all([
      api.health(),
      api.projects.list(),
      api.templates.list(),
      api.rules(),
    ]);
    setState({ version: health.version, projects, templates, rules });
    setOnline(true);
    if (id !== undefined) select(id);
  }, []);

  const run = useCallback(async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    run(() => reload());
    const timer = setInterval(() => {
      api
        .health()
        .then((h) => setOnline(h.ok))
        .catch(() => setOnline(false));
    }, 15000);
    return () => clearInterval(timer);
  }, [run, reload]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < orderedKeys.length) {
        e.preventDefault();
        navigate(orderedKeys[idx]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const effectiveKey: PageKey =
    state && !project && (page === "workshop" || page === "reports")
      ? "projects"
      : page;
  const ActivePage = pageMap[effectiveKey];
  const enabledRulesCount =
    state?.rules.filter((r) => r.enabled).length ?? 0;

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="主导航">
        <div className="brand-row">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              <Layers />
            </span>
            <span>RelayDesk</span>
          </div>
          <span className="version-tag">v{state?.version ?? "0.1.0"}</span>
        </div>

        <div className="switcher-box">
          <div className="switcher-label">
            <span>当前项目</span>
            {state && (
              <span className="tabular-nums">{state.projects.length}</span>
            )}
          </div>
          <div className="switcher">
            <Folder className="switcher-lead" aria-hidden="true" />
            <select
              aria-label="切换项目"
              value={project?.id ?? ""}
              onChange={(e) => {
                const nextId = e.target.value;
                select(nextId);
                setError("");
                const nextProject = state?.projects.find(
                  (p) => p.id === nextId,
                );
                if (nextProject) {
                  notify(`已切换至项目「${nextProject.name}」`, "info");
                }
              }}
            >
              {!project && <option value="">暂无项目</option>}
              {state?.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <ChevronDown className="switcher-caret" aria-hidden="true" />
          </div>
          {project && (
            <div className="switcher-meta" title={project.repoPath}>
              <span className="switcher-ver">{project.version}</span>
              <span className="switcher-path">{project.repoPath}</span>
            </div>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="功能视图">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-group-label">{group.label}</span>
              {group.items.map(({ key, title, icon: Icon }) => {
                const active = effectiveKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className="nav-item"
                    aria-current={active ? "page" : undefined}
                    onClick={() => navigate(key)}
                  >
                    <Icon />
                    <span>{title}</span>
                    {key === "rules" && state && (
                      <span
                        className="nav-count"
                        title={`已启用 ${enabledRulesCount} 条规则`}
                      >
                        {enabledRulesCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-status">
          <i
            className={`status-dot ${online ? "online" : "offline"}`}
            aria-hidden="true"
          />
          <span>{online ? "本地服务已连接" : "服务未连接"}</span>
        </div>
      </aside>

      <main className="workspace-main">
        {error && (
          <div className="error-banner" role="alert">
            <CircleAlert />
            <span className="flex-1 min-w-0">{error}</span>
            <button
              type="button"
              className="btn-icon"
              aria-label="关闭错误"
              onClick={() => setError("")}
            >
              <X />
            </button>
          </div>
        )}

        {state ? (
          <DeskContext.Provider
            value={{
              ...state,
              project,
              page: effectiveKey,
              navigate,
              reload,
              run,
              notify,
              busy,
            }}
          >
            <div
              className="page-stage"
              key={`${project?.id ?? "none"}:${effectiveKey}`}
            >
              <ActivePage />
            </div>
          </DeskContext.Provider>
        ) : (
          <div className="mt-10">
            <Empty>
              {busy ? (
                <p className="m-0">正在连接本地服务…</p>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <p className="m-0">暂未连接到 RelayDesk 本地服务。</p>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => run(() => reload())}
                  >
                    <RefreshCw />
                    重新连接
                  </button>
                </div>
              )}
            </Empty>
          </div>
        )}
      </main>

      <ToastStack items={toasts} dismiss={dismissToast} hold={holdToast} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
