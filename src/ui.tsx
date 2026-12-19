import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  X,
  Folder,
  Globe,
  Sparkle,
  Atom,
  CodeXml,
  Rocket,
  CheckCircle2,
  Info,
  AlertTriangle,
  CircleAlert,
  Inbox,
} from "lucide-react";
import type {
  ProjectContext,
  PromptTemplate,
  PhraseRule,
  Role,
} from "./core/types";

export type PageKey = "workshop" | "reports" | "projects" | "rules" | "backup";
export type ToastTone = "success" | "info" | "warning" | "error";
export type ToastItem = { id: string; message: string; tone: ToastTone };

export type Desk = {
  project?: ProjectContext;
  projects: ProjectContext[];
  templates: PromptTemplate[];
  rules: PhraseRule[];
  page: PageKey;
  navigate: (page: PageKey) => void;
  reload: (projectId?: string) => Promise<void>;
  notify: (message: string, tone?: ToastTone) => void;
  busy: boolean;
  run: (task: () => Promise<void>) => void;
};

export const DeskContext = createContext<Desk>(null!);
export const useDesk = () => useContext(DeskContext);

export const message = (e: unknown) =>
  e instanceof Error ? e.message : "操作失败";

export const roleIcons: Record<Role, typeof Sparkle> = {
  Gemini: Sparkle,
  GPT: Atom,
  Antigravity: CodeXml,
  Release: Rocket,
};

export function Heading({
  title,
  badge,
  description,
  children,
}: {
  title: string;
  badge?: ReactNode;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-head-left">
        <div className="page-head-title">
          <h1>{title}</h1>
          {badge}
        </div>
        {description && <p className="page-head-desc">{description}</p>}
      </div>
      {children && <div className="page-head-actions">{children}</div>}
    </header>
  );
}

export function ScopeBadge({
  tone,
  label,
}: {
  tone: "project" | "global";
  label: string;
}) {
  const Icon = tone === "project" ? Folder : Globe;
  return (
    <span className={`pill pill-${tone}`}>
      <Icon />
      {label}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const Icon = roleIcons[role];
  return (
    <span className={`role-badge role-${role}`}>
      <Icon />
      {role}
    </span>
  );
}

export function SeverityBadges({
  severity,
  compact = false,
}: {
  severity: Record<"P0" | "P1" | "P2", number>;
  compact?: boolean;
}) {
  return (
    <span className="sev-group">
      {(["P0", "P1", "P2"] as const).map((level) => {
        const count = severity[level] ?? 0;
        const tone = count > 0 ? `sev-${level.toLowerCase()}` : "sev-zero";
        return (
          <span
            key={level}
            className={`sev-badge ${tone} ${compact ? "compact" : ""}`}
          >
            {level} {compact ? count : `× ${count}`}
          </span>
        );
      })}
    </span>
  );
}

export function Modal({
  title,
  close,
  size = "md",
  closeOnBackdrop = false,
  children,
}: {
  title: string;
  close: () => void;
  size?: "sm" | "md" | "lg";
  closeOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutside = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open) el.showModal();
    return () => {
      if (el.open) el.close();
    };
  }, []);

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const el = ref.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  return (
    <dialog
      ref={ref}
      className={`ui-dialog size-${size}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = closeOnBackdrop && isOutside(e);
      }}
      onPointerUp={(e) => {
        if (closeOnBackdrop && pressedOutside.current && isOutside(e)) {
          close();
        }
        pressedOutside.current = false;
      }}
    >
      <div className="dialog-head">
        <h2 className="dialog-title" id={titleId}>
          {title}
        </h2>
        <button
          type="button"
          className="btn-icon"
          aria-label="关闭对话框"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body scroller">{children}</div>
    </dialog>
  );
}

export function ConfirmModal({
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  tone = "default",
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger" | "warning";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const safeFocus = tone === "danger" || tone === "warning";
  const confirmClass =
    tone === "danger"
      ? "btn-danger"
      : tone === "warning"
        ? "btn-warning"
        : "btn-primary";
  return (
    <Modal title={title} close={onCancel} size="sm">
      <div className="space-y-4">
        <div className="text-[13.5px] leading-relaxed text-slate-700">
          {description}
        </div>
        <div className="actions pt-1">
          <button
            type="button"
            className="btn-secondary"
            autoFocus={safeFocus}
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={confirmClass}
            autoFocus={!safeFocus}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const toastIcons = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: CircleAlert,
};

function ToastEntry({
  item,
  dismiss,
  hold,
}: {
  item: ToastItem;
  dismiss: (id: string) => void;
  hold: (id: string, paused: boolean) => void;
}) {
  const Icon = toastIcons[item.tone];
  return (
    <div
      className={`toast-card tone-${item.tone}`}
      onMouseEnter={() => hold(item.id, true)}
      onMouseLeave={() => hold(item.id, false)}
      onFocus={() => hold(item.id, true)}
      onBlur={() => hold(item.id, false)}
    >
      <Icon className="toast-icon" />
      <span className="toast-msg">{item.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="关闭通知"
        onClick={() => dismiss(item.id)}
      >
        <X />
      </button>
    </div>
  );
}

export function ToastStack({
  items,
  dismiss,
  hold,
}: {
  items: ToastItem[];
  dismiss: (id: string) => void;
  hold: (id: string, paused: boolean) => void;
}) {
  return (
    <div
      className="toast-region"
      role="region"
      aria-label="系统通知"
      aria-live="polite"
    >
      {items.map((item) => (
        <ToastEntry key={item.id} item={item} dismiss={dismiss} hold={hold} />
      ))}
    </div>
  );
}

export function Empty({
  icon,
  children,
}: {
  icon?: ReactNode;
  children: ReactNode;
}) {
  const [mounted] = useState(true);
  return (
    <div className="panel empty-card" data-empty={mounted ? "" : undefined}>
      <div className="empty-icon">{icon ?? <Inbox />}</div>
      <div>{children}</div>
    </div>
  );
}
