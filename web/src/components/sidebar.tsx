"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Activity, Database, FileChartColumn, Images, KeyRound, LogOut, Menu, Orbit, Route, ScanLine, ScanSearch, Terminal, X } from "lucide-react";
import { Brand } from "./brand";
import { Button, cx, inputCls } from "./ui";

const GROUPS = [
  { title: "Workspace", links: [
    { href: "/datasets", label: "Datasets", icon: Database },
    { href: "/jobs", label: "Jobs", icon: Activity },
    { href: "/integrations", label: "Integrations", icon: Terminal },
  ] },
  { title: "Explore", links: [
    { href: "/research", label: "Research results", icon: FileChartColumn },
    { href: "/research/journey", label: "Research journey", icon: Route },
    { href: "/research/model", label: "Model explorer", icon: Orbit },
    { href: "/showcase", label: "Saved edits", icon: Images },
    { href: "/showcase/detection", label: "Detection demo", icon: ScanSearch },
    { href: "/showcase/detection/live", label: "Live detection", icon: ScanLine },
  ] },
];
const LINKS = GROUPS.flatMap((group) => group.links);

type Session = { workspace: string | null; connected: boolean; online: boolean };

function WorkspaceBox() {
  const tokenId = useId();
  const [session, setSession] = useState<Session | null>(null);
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/session").then((response) => response.json()).then(setSession)
      .catch(() => setSession({ workspace: null, connected: false, online: false }));
  }, []);

  async function updateWorkspace(method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/session", method === "POST"
        ? { method, body: JSON.stringify({ token }), headers: { "content-type": "application/json" } }
        : { method });
      if (!response.ok) {
        const result = await response.json();
        setError(result.message || "Could not update the workspace. Try again.");
        return;
      }
      window.location.reload();
    } catch {
      setError("Could not reach the workspace service. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const workspace = session?.connected ? session.workspace : "Public demo workspace";
  return (
    <div className="border-t border-hair px-2 pt-4 text-xs">
      <div className="flex items-center gap-2" role="status">
        <span aria-hidden className={cx("h-2 w-2 shrink-0 rounded-full", session?.online ? "bg-success" : session ? "bg-danger" : "bg-hair")} />
        <strong className="break-all">{session ? session.online ? workspace : "Service offline" : "Checking service"}</strong>
      </div>
      {session?.online && (
        <p className="mt-1.5 leading-relaxed text-muted">
          {session.connected ? "Jobs from Python, the CLI and 3D Slicer appear here." : "Shared workspace. Files expire after 14 days."}
        </p>
      )}
      {session?.connected ? (
        <button type="button" disabled={busy} onClick={() => updateWorkspace("DELETE")} className="mt-1 inline-flex min-h-9 items-center gap-1.5 text-left font-semibold text-accent hover:underline">
          <LogOut size={14} className="shrink-0" aria-hidden /> Back to public workspace
        </button>
      ) : open ? (
        <form onSubmit={(event) => { event.preventDefault(); void updateWorkspace("POST"); }} className="mt-3 space-y-2">
          <label className="font-semibold" htmlFor={tokenId}>Workspace token</label>
          <input id={tokenId} type="password" required value={token} onChange={(event) => setToken(event.target.value)}
            className={inputCls} autoFocus />
          <div className="flex flex-wrap gap-1">
            <Button type="submit" loading={busy} className="px-2.5">Connect</Button>
            <Button kind="ghost" type="button" onClick={() => { setOpen(false); setError(""); }} className="px-2.5">Cancel</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex min-h-9 items-center gap-1.5 text-left font-semibold text-accent hover:underline">
          <KeyRound size={14} className="shrink-0" aria-hidden /> Connect with a token
        </button>
      )}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </div>
  );
}

function Navigation({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const current = LINKS.reduce((best, { href }) =>
    (path === href || path.startsWith(`${href}/`)) && href.length > best.length ? href : best, "");

  return (
    <nav className="rail-nav" aria-label="Research workspace">
      {GROUPS.map(({ title, links }) => (
        <div key={title}>
          <p className="rail-group-title">{title}</p>
          <ul className="rail-group">
            {links.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link href={href} aria-current={current === href ? "page" : undefined} className="rail-link" onClick={onNavigate}>
                  <Icon aria-hidden /> {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar() {
  const path = usePathname();
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = menuPath === path;
  const mobileId = useId();

  function close() { setMenuPath(null); }

  return (
    <>
      <header className="studio-mobile on-dark" onKeyDown={(event) => {
        if (event.key === "Escape" && open) { close(); trigger.current?.focus(); }
      }}>
        <Brand />
        <button ref={trigger} type="button" onClick={() => setMenuPath(open ? null : path)}
          aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls={mobileId}
          className="grid size-11 place-items-center rounded-md text-ink hover:bg-raised">
          {open ? <X size={21} aria-hidden /> : <Menu size={21} aria-hidden />}
        </button>
        <div id={mobileId} className="mobile-navigation" hidden={!open}>
          {open && <>
            <Navigation path={path} onNavigate={close} />
            <div className="rail-bottom"><WorkspaceBox /></div>
          </>}
        </div>
      </header>
      <aside className="studio-rail on-dark">
        <Brand />
        <Navigation path={path} />
        <div className="rail-bottom">
          <WorkspaceBox />
          <p className="rail-footnote px-2">Synthetic images for research use.<br />Thapar Institute capstone CPG-328.</p>
        </div>
      </aside>
    </>
  );
}
