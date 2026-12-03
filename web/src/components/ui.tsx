"use client";

import Link from "next/link";
import { ChevronRight, Loader2, AlertTriangle, Info, CheckCircle2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ComponentProps, ReactNode } from "react";
import { ApiError } from "@/lib/api";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Frame({ crumbs, children, badge }: { crumbs: { label: string; href?: string }[]; children: ReactNode; badge?: ReactNode }) {
  return (
    <div className="min-h-screen">
      <div className="studio-toolbar">
        <nav aria-label="Breadcrumb" className="studio-crumbs flex min-w-0 items-center gap-2 text-sm">
          {crumbs.map((c, i) => (
            <span key={i} className="flex min-w-0 items-center gap-2">
              {i > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />}
              {c.href ? (
                <Link href={c.href} className="truncate text-muted hover:text-ink">{c.label}</Link>
              ) : (
                <span aria-current={i === crumbs.length - 1 ? "page" : undefined} className="truncate font-semibold">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
        {badge}
      </div>
      <main id="content" className="studio-main" tabIndex={-1}>{children}</main>
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="studio-page-header mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2 text-accent">{eyebrow}</div>}
        <h1>{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className, pad = true, dark }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; pad?: boolean; dark?: boolean;
}) {
  return (
    <section className={cx("studio-panel border", dark ? "on-dark border-dark bg-dark" : "card border-hair", className)}>
      {(title || actions) && (
        <div className="studio-panel-header flex items-start justify-between gap-3 px-4 py-4 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-[1.35rem] leading-tight font-semibold">{title}</h2>}
            {subtitle && <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={pad ? cx("px-4 pb-4 sm:px-5 sm:pb-5", !(title || actions) && "pt-4 sm:pt-5") : undefined}>{children}</div>
    </section>
  );
}

type BtnKind = "primary" | "secondary" | "tinted" | "ghost" | "danger";
const BTN: Record<BtnKind, string> = {
  primary: "btn-primary border border-transparent",
  secondary: "bg-surface text-ink border border-hair hover:border-signal/60 hover:bg-field",
  tinted: "bg-wash text-accent border border-signal/25 hover:border-signal/50 hover:bg-wash/80",
  ghost: "text-ink hover:bg-raised border border-transparent",
  danger: "bg-transparent text-danger border border-danger/40 hover:bg-danger-bg",
};

export function Button({ kind = "primary", loading, icon, children, className, ...p }: ComponentProps<"button"> & { kind?: BtnKind; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      aria-busy={loading || undefined}
      className={cx("inline-flex min-h-11 items-center justify-center gap-2 rounded-[5px] px-4 py-1 text-sm font-semibold transition-colors disabled:opacity-50", BTN[kind], className)}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export function LinkButton({ kind = "primary", icon, children, className, ...p }: ComponentProps<typeof Link> & { kind?: BtnKind; icon?: ReactNode }) {
  return (
    <Link {...p} className={cx("inline-flex min-h-11 items-center justify-center gap-2 rounded-[5px] px-4 py-1 text-sm font-semibold transition-colors", BTN[kind], className)}>
      {icon}
      {children}
    </Link>
  );
}

type Tone = "ok" | "pending" | "danger" | "neutral" | "dark" | "info";
const TONE: Record<Tone, string> = {
  ok: "bg-success-bg text-success ring-1 ring-inset ring-success/22",
  pending: "bg-pending-bg text-pending ring-1 ring-inset ring-pending/25",
  danger: "bg-danger-bg text-danger ring-1 ring-inset ring-danger/25",
  neutral: "bg-raised text-muted ring-1 ring-inset ring-hair",
  dark: "bg-wash text-accent ring-1 ring-inset ring-signal/25",
  info: "bg-info-bg text-info ring-1 ring-inset ring-info/25",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold", TONE[tone], className)}>{children}</span>;
}

export const STATUS_TONE: Record<string, Tone> = {
  queued: "neutral", running: "info", cancelling: "pending", succeeded: "ok", partial: "pending", failed: "danger",
  cancelled: "neutral", edited: "ok", passed_through: "neutral", skipped: "pending", eligible: "ok", unchecked: "neutral",
  unsupported: "danger", metadata_missing: "pending", duplicate: "pending", split_conflict: "danger",
  ready: "ok", building: "info",
};

export const STATUS_TEXT: Record<string, string> = {
  passed_through: "carried across", metadata_missing: "metadata missing", split_conflict: "split conflict",
  edited: "edited", keep_original: "original kept", pass_through: "carried across", exclude: "excluded", edit: "edit", skip: "skipped",
};

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{STATUS_TEXT[status] ?? status}</Badge>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-1 break-words font-[family-name:var(--font-display)] text-[28px] font-semibold tracking-tight tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="card grid grid-cols-2 divide-hair overflow-hidden rounded-xl border border-hair md:grid-cols-4 md:divide-x [&>*]:border-hair max-md:[&>*:nth-child(-n+2)]:border-b">{children}</div>;
}

export function Notice({ tone = "ok", title, children, icon }: { tone?: "ok" | "pending" | "danger" | "info"; title?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  const cls = { ok: "bg-success-bg text-success ring-1 ring-inset ring-success/20", pending: "bg-pending-bg text-pending", danger: "bg-danger-bg text-danger", info: "bg-info-bg text-info" }[tone];
  const Icon = tone === "danger" || tone === "pending" ? AlertTriangle : tone === "ok" ? CheckCircle2 : Info;
  return (
    <div className={cx("flex gap-3 rounded-xl px-4 py-3 text-sm", cls)} role={tone === "danger" ? "alert" : undefined}>
      <span className="mt-0.5 shrink-0">{icon ?? <Icon className="h-4 w-4" aria-hidden />}</span>
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const e = error as ApiError;
  return (
    <Notice tone="danger" title={e.code ? e.code.replaceAll("_", " ") : "Something went wrong"}>
      {e.message}
      {onRetry && (
        <button onClick={onRetry} className="ml-2 font-semibold underline">Try again</button>
      )}
    </Notice>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 px-4 py-10 text-sm text-muted" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      {icon && <div className="mb-2 rounded-xl bg-wash p-3 text-accent ring-1 ring-signal/25">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "min-h-10 rounded-[5px] border px-3 py-1.5 text-sm font-semibold transition-colors",
            value === o.value ? "border-signal/40 bg-wash text-accent" : "border-hair bg-field text-muted hover:bg-raised hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const inputCls = "min-h-11 w-full min-w-0 rounded-[5px] border border-hair bg-field px-3 py-2.5 text-sm font-medium text-ink transition-colors placeholder:text-muted focus:border-signal";

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="studio-table w-full min-w-[560px] text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th scope="col" className={cx("th border-b border-hair bg-field px-4 py-3 text-left", className)}>{children}</th>;
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx("border-b border-hair/60 px-4 py-3 align-middle", className)}>{children}</td>;
}

export function Progress({ value, live, dark }: { value: number; live?: boolean; dark?: boolean }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={cx("h-2 w-full overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-ink/[0.08]")} role="progressbar" aria-label="Job progress" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx("h-full rounded-full transition-all", dark ? "bg-soft" : "bg-bright", live && "progress-live")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function MriImage({ src, label, className }: { src: string; label?: ReactNode; className?: string }) {
  return (
    <figure className={cx("relative overflow-hidden rounded-lg bg-black ring-1 ring-white/5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} loading="lazy" alt={typeof label === "string" ? label : "MRI slice"} className="mri block aspect-square w-full object-contain" />
      {label && <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-6 text-xs font-medium text-white">{label}</figcaption>}
    </figure>
  );
}

export function Modal({ label, onClose, onKeyDown, children }: {
  label: string; onClose: () => void; onKeyDown?: ComponentProps<"dialog">["onKeyDown"]; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    const trigger = document.activeElement;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);
  return (
    <dialog ref={ref} aria-label={label} className="studio-dialog" onKeyDown={onKeyDown}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="studio-dialog-content">{children}</div>
    </dialog>
  );
}
