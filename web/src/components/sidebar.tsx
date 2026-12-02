"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, Database, Layers, Menu, ScanSearch, Sparkles, Terminal, X, KeyRound, LogOut } from "lucide-react";
import { cx } from "./ui";

const NAV = [
  { href: "/datasets", label: "Datasets", icon: Database },
  { href: "/jobs", label: "Jobs", icon: Activity },
  { href: "/integrations", label: "Integrations", icon: Terminal },
  { href: "/showcase", label: "Best cases", icon: Sparkles },
  { href: "/showcase/detection", label: "Detection demo", icon: ScanSearch },
];

type Session = { workspace: string | null; connected: boolean; online: boolean };

function WorkspaceBox() {
  const [s, setS] = useState<Session | null>(null);
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/session").then((r) => r.json()).then(setS).catch(() => setS({ workspace: null, connected: false, online: false }));
  }, []);
  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const r = await fetch("/api/session", { method: "POST", body: JSON.stringify({ token }), headers: { "content-type": "application/json" } });
    const b = await r.json();
    if (!r.ok) return setErr(b.message);
    window.location.reload();
  }
  async function disconnect() {
    await fetch("/api/session", { method: "DELETE" });
    window.location.reload();
  }
  return (
    <div className="border-t border-hair pt-4 text-xs">
      <div className="flex items-center gap-2">
        <span className={cx("h-2 w-2 rounded-full", s?.online ? "live-dot bg-bright" : s ? "bg-danger" : "bg-hair")} aria-hidden />
        <span className="font-semibold text-ink">
          {s ? (s.online ? (s.connected ? `Workspace: ${s.workspace}` : "Public demo workspace") : "Service offline") : "Checking service"}
        </span>
      </div>
      <p className="mt-1 text-muted">
        {s?.connected ? "Jobs from Python, the CLI and 3D Slicer show here." : "Shared and open. Files are removed after 14 days."}
      </p>
      {s?.connected ? (
        <button onClick={disconnect} className="mt-2 inline-flex items-center gap-1 font-semibold text-accent hover:underline">
          <LogOut className="h-3.5 w-3.5" aria-hidden /> Back to public workspace
        </button>
      ) : open ? (
        <form onSubmit={connect} className="mt-2 space-y-1.5">
          <label className="sr-only" htmlFor="ws-token">Workspace token</label>
          <input id="ws-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Workspace token"
            className="w-full rounded border border-hair bg-field px-2 py-1.5 text-xs outline-none focus:border-green" />
          {err && <p className="text-danger">{err}</p>}
          <div className="flex gap-2">
            <button className="btn-primary rounded px-2 py-1 font-semibold">Connect</button>
            <button type="button" onClick={() => setOpen(false)} className="px-1 text-muted">Cancel</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setOpen(true)} className="mt-2 inline-flex items-center gap-1 font-semibold text-accent hover:underline">
          <KeyRound className="h-3.5 w-3.5" aria-hidden /> Connect a token workspace
        </button>
      )}
    </div>
  );
}

export function Sidebar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  const nav = (
    <>
      <Link href="/" className="flex items-center gap-3 px-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#123d30] to-[#06140f] text-bright ring-1 ring-green/30 shadow-[0_0_24px_-4px_rgba(47,213,159,0.55)]">
          <Layers className="h-5 w-5" aria-hidden />
        </span>
        <span>
          <span className="block font-[family-name:var(--font-display)] text-xl font-bold leading-tight tracking-tight">MRI-one</span>
          <span className="block text-xs text-muted">Research workspace</span>
        </span>
      </Link>
      <nav className="mt-8 flex flex-col gap-1" aria-label="Main">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = path === href || (path.startsWith(href + "/") && !NAV.some((n) => n.href.length > href.length && path.startsWith(n.href)));
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined}
              className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition",
                active ? "bg-mint text-accent ring-1 ring-inset ring-green/25 shadow-[0_0_24px_-10px_rgba(47,213,159,0.6)]" : "text-muted hover:bg-white/[0.04] hover:text-ink")}>
              <Icon className="h-[18px] w-[18px]" aria-hidden /> {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto pt-6">
        <WorkspaceBox />
        <p className="mt-4 text-[11px] leading-snug text-muted">
          Synthetic research images. Not for diagnosis. Thapar Institute capstone CPG-328.
        </p>
      </div>
    </>
  );
  return (
    <>
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-hair bg-sidebar px-4 md:hidden">
        <Link href="/" className="flex items-center gap-2 font-bold">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-mint text-bright ring-1 ring-green/30"><Layers className="h-4 w-4" aria-hidden /></span>
          MRI-one
        </Link>
        <button onClick={() => setOpen(!open)} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} className="rounded p-2 hover:bg-white/5">
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 top-14 z-20 flex flex-col overflow-y-auto bg-sidebar p-5 md:hidden">{nav}</div>
      )}
      <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-hair/80 bg-sidebar/80 px-4 py-7 backdrop-blur-xl md:flex">{nav}</aside>
    </>
  );
}
