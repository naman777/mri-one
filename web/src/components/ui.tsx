"use client";

import Link from "next/link";
import { ChevronRight, Loader2, AlertTriangle, Info, CheckCircle2 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { ApiError } from "@/lib/api";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Frame({ crumbs, children, badge }: { crumbs: { label: string; href?: string }[]; children: ReactNode; badge?: ReactNode }) {
  return (
    <div className="min-h-screen">
      <div className="flex h-16 items-center justify-between gap-4 border-b border-hair bg-surface/70 px-4 md:px-9">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
          {crumbs.map((c, i) => (
            <span key={i} className="flex min-w-0 items-center gap-2">
              {i > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />}
              {c.href ? (
                <Link href={c.href} className="truncate text-muted hover:text-ink">{c.label}</Link>
              ) : (
                <span className="truncate font-semibold">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
        {badge ?? (
          <span className="hidden shrink-0 items-center gap-1.5 rounded bg-mint px-2 py-1 text-xs font-semibold text-dark sm:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-dark" /> Research preview
          </span>
        )}
      </div>
      <main className="mx-auto max-w-[1200px] px-4 pb-16 pt-8 md:px-9">{children}</main>
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2 text-dark">{eyebrow}</div>}
        <h1 className="text-3xl font-bold leading-tight md:text-[44px]">{title}</h1>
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
    <section className={cx("rounded-lg border", dark ? "border-deep bg-dark text-white" : "border-hair bg-surface", className)}>
      {(title || actions) && (
        <div className={cx("flex items-start justify-between gap-3", pad ? "px-5 pt-5" : "px-5 py-4")}>
          <div>
            {title && <h2 className="text-xl font-bold">{title}</h2>}
            {subtitle && <p className={cx("mt-1 text-sm", dark ? "text-white/75" : "text-muted")}>{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

type BtnKind = "primary" | "secondary" | "mint" | "ghost" | "danger";
const BTN: Record<BtnKind, string> = {
  primary: "bg-dark text-white hover:bg-deep border border-dark",
  secondary: "bg-surface text-ink border border-hair hover:border-muted",
  mint: "bg-mint text-dark border border-mint hover:bg-bright",
  ghost: "text-ink hover:bg-mint/60 border border-transparent",
  danger: "bg-surface text-danger border border-danger/40 hover:bg-danger-bg",
};

export function Button({ kind = "primary", loading, icon, children, className, ...p }: ComponentProps<"button"> & { kind?: BtnKind; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx("inline-flex min-h-[39px] items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50", BTN[kind], className)}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export function LinkButton({ kind = "primary", icon, children, className, ...p }: ComponentProps<typeof Link> & { kind?: BtnKind; icon?: ReactNode }) {
  return (
    <Link {...p} className={cx("inline-flex min-h-[39px] items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition", BTN[kind], className)}>
      {icon}
      {children}
    </Link>
  );
}

type Tone = "ok" | "pending" | "danger" | "neutral" | "dark" | "info";
const TONE: Record<Tone, string> = {
  ok: "bg-mint text-dark",
  pending: "bg-pending-bg text-pending",
  danger: "bg-danger-bg text-danger",
  neutral: "bg-paper text-muted border border-hair",
  dark: "bg-dark text-white",
  info: "bg-[#e1ebf5] text-[#1d3d5c]",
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
      <div className="mt-1 truncate text-2xl font-bold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 divide-hair overflow-hidden rounded-lg border border-hair bg-surface md:grid-cols-4 md:divide-x [&>*]:border-hair max-md:[&>*:nth-child(-n+2)]:border-b">{children}</div>;
}

export function Notice({ tone = "ok", title, children, icon }: { tone?: "ok" | "pending" | "danger" | "info"; title?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  const cls = { ok: "bg-mint/70 text-dark", pending: "bg-pending-bg text-pending", danger: "bg-danger-bg text-danger", info: "bg-[#e1ebf5] text-[#1d3d5c]" }[tone];
  const Icon = tone === "danger" || tone === "pending" ? AlertTriangle : tone === "ok" ? CheckCircle2 : Info;
  return (
    <div className={cx("flex gap-3 rounded-lg px-4 py-3 text-sm", cls)} role={tone === "danger" ? "alert" : undefined}>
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
    <div className="flex items-center gap-2 py-10 text-sm text-muted" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      {icon && <div className="mb-1 rounded-md bg-mint p-2 text-dark">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options, dark }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; dark?: boolean }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-md border px-3 py-1.5 text-sm font-semibold transition",
            dark
              ? value === o.value ? "border-white/25 bg-white/15 text-white" : "border-transparent text-white/85 hover:text-white"
              : value === o.value ? "border-green/30 bg-mint text-dark" : "border-transparent text-ink hover:bg-mint/50",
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

export const inputCls = "w-full rounded-md border border-hair bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-green";

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cx("th border-b border-hair bg-paper/70 px-4 py-3 text-left", className)}>{children}</th>;
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx("border-b border-hair/70 px-4 py-3 align-middle", className)}>{children}</td>;
}

export function Progress({ value, live, dark }: { value: number; live?: boolean; dark?: boolean }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={cx("h-2 w-full overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-hair/60")} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx("h-full rounded-full transition-all", dark ? "bg-bright" : "bg-green", live && "progress-live")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function MriImage({ src, label, className }: { src: string; label?: ReactNode; className?: string }) {
  return (
    <figure className={cx("relative overflow-hidden rounded-md bg-black", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={typeof label === "string" ? label : "MRI slice"} className="mri block aspect-square w-full object-contain" />
      {label && <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-6 text-xs font-medium text-white">{label}</figcaption>}
    </figure>
  );
}
