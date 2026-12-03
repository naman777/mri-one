"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, FileWarning, FolderOpen, Loader2, ScanLine, ShieldCheck, Table2, UploadCloud, X, Download } from "lucide-react";
import { api, type Dataset, type Item, type Meta, newKey, ApiError } from "@/lib/api";
import { Badge, Button, Card, ErrorNotice, Frame, LinkButton, Notice, PageHeader, cx, inputCls } from "@/components/ui";

type Row = { file: File; status: "ready" | "uploading" | "added" | "failed" | "skipped"; message?: string; meta?: Meta; item?: Item };

const CSV_COLS = ["file", "patient_key", "split", "sequence", "manufacturer", "field_strength_t", "echo_time_ms"];

function parseCsv(text: string): Record<string, Meta> {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!lines.length) return {};
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "", q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  if (!head.includes("file")) throw new Error("The CSV needs a 'file' column with each image's filename.");
  const map: Record<string, Meta> = {};
  for (const l of lines.slice(1)) {
    const cells = split(l);
    const r: Record<string, string> = {};
    head.forEach((h, i) => (r[h] = cells[i] ?? ""));
    const name = r.file.replaceAll("\\", "/").split("/").pop()!;
    const m: Meta = {};
    if (r.patient_key) m.patient_key = r.patient_key;
    if (r.split) m.split = r.split;
    if (r.sequence) m.sequence = r.sequence;
    if (r.manufacturer) m.manufacturer = r.manufacturer;
    if (r.field_strength_t) m.field_strength_t = Number(r.field_strength_t);
    if (r.echo_time_ms) m.echo_time_ms = Number(r.echo_time_ms);
    map[name] = m;
  }
  return map;
}

const IMAGE_RE = /\.(dcm|dicom|png|npy)$/i;

function ImportInner() {
  const router = useRouter();
  const params = useSearchParams();
  const existingId = params.get("dataset");
  const [existing, setExisting] = useState<Dataset | null>(null);
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [csvName, setCsvName] = useState<string | null>(null);
  const [csv, setCsv] = useState<Record<string, Meta>>({});
  const [csvError, setCsvError] = useState("");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sampleId, setSampleId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ items: Dataset[] }>("/datasets?limit=100").then((p) => setSampleId(p.items.find((d) => d.sample)?.id ?? null)).catch(() => {});
    if (existingId) api<Dataset>(`/datasets/${existingId}`).then((d) => { setExisting(d); setName(d.name); }).catch(setError);
  }, [existingId]);

  const addFiles = useCallback(async (files: File[]) => {
    const csvFiles = files.filter((f) => /\.csv$/i.test(f.name));
    let map = csv;
    if (csvFiles.length) {
      try {
        map = parseCsv(await csvFiles[0].text());
        setCsv(map);
        setCsvName(csvFiles[0].name);
        setCsvError("");
      } catch (e) {
        setCsvError((e as Error).message);
      }
    }
    setRows((prev) => {
      const seen = new Set(prev.map((r) => `${r.file.name}:${r.file.size}`));
      const next = [...prev];
      for (const f of files) {
        if (/\.csv$/i.test(f.name)) continue;
        const key = `${f.name}:${f.size}`;
        if (!IMAGE_RE.test(f.name)) {
          next.push({ file: f, status: "skipped", message: "Not a DICOM, PNG or .npy file" });
        } else if (seen.has(key)) {
          next.push({ file: f, status: "skipped", message: "Already in this selection" });
        } else {
          seen.add(key);
          next.push({ file: f, status: "ready" });
        }
      }
      return next.map((r) => ({ ...r, meta: map[r.file.name] ?? r.meta }));
    });
  }, [csv]);

  const ready = rows.filter((r) => r.status === "ready" || r.status === "failed");
  const added = rows.filter((r) => r.status === "added").length;
  const pngWithoutCsv = rows.filter((r) => /\.(png|npy)$/i.test(r.file.name) && r.status !== "skipped" && !r.meta).length;

  async function upload() {
    setBusy(true);
    setError(null);
    try {
      let ds = existing;
      if (!ds) {
        if (!name.trim()) throw new ApiError(422, "validation_error", "Give the dataset a name first.");
        ds = await api<Dataset>("/datasets", { method: "POST", body: JSON.stringify({ name: name.trim() }), headers: { "Idempotency-Key": newKey() } });
        setExisting(ds);
      }
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.status !== "ready" && r.status !== "failed") continue;
        setRows((p) => p.map((x, k) => (k === i ? { ...x, status: "uploading", message: undefined } : x)));
        const fd = new FormData();
        fd.append("file", r.file, r.file.name);
        if (r.meta) fd.append("metadata_json", JSON.stringify(r.meta));
        try {
          const item = await api<Item>(`/datasets/${ds.id}/items`, { method: "POST", body: fd, headers: { "Idempotency-Key": `${ds.id}:${r.file.name}:${r.file.size}:${r.file.lastModified}` } });
          setRows((p) => p.map((x, k) => (k === i ? { ...x, status: "added", item, message: item.notes.find((n) => n.includes("instead")) } : x)));
        } catch (e) {
          setRows((p) => p.map((x, k) => (k === i ? { ...x, status: "failed", message: (e as Error).message } : x)));
          if ((e as ApiError).code === "limit_reached") break;
        }
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function continueToInventory() {
    if (!existing) return;
    setBusy(true);
    try {
      await api(`/datasets/${existing.id}/validations`, { method: "POST" });
    } catch {
      /* the inventory page shows the problem */
    }
    router.push(`/datasets/${existing.id}`);
  }

  return (
    <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, ...(existing && existingId ? [{ label: existing.name, href: `/datasets/${existing.id}` }] : []), { label: existingId ? "Add files" : "Import" }]}>
      <PageHeader
        title={existingId ? "Add or replace files" : "Import a dataset"}
        subtitle="Add de-identified MRI slices with the information needed to group them by scanner."
        actions={<LinkButton kind="secondary" href={existingId ? `/datasets/${existingId}` : "/datasets"} icon={<ArrowLeft className="h-4 w-4" />}>{existingId ? "Back to inventory" : "Back to datasets"}</LinkButton>}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,.8fr)]">
        <Card>
          <div className="space-y-5">
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">Dataset name</span>
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Breast MRI training cohort" disabled={!!existing} maxLength={120} />
            </label>
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(Array.from(e.dataTransfer.files)); }}
              className={cx("flex flex-col items-center rounded-md border border-dashed px-4 py-10 text-center transition-colors sm:px-6", drag ? "border-signal bg-wash" : "border-muted/55 bg-field")}
            >
              <span className="rounded-md bg-wash p-2 text-accent"><UploadCloud className="h-5 w-5" aria-hidden /></span>
              <h2 className="mt-4 text-2xl font-bold">Drop scan files here</h2>
              <p className="mt-2 text-sm text-muted">Select single-slice DICOM files, or PNG / .npy slices with a CSV.</p>
              <input ref={input} type="file" multiple accept=".dcm,.dicom,.png,.npy,.csv" className="hidden" onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              <Button kind="secondary" className="mt-5" icon={<FolderOpen className="h-4 w-4" />} onClick={() => input.current?.click()}>Browse files</Button>
            </div>

            {csvName && <Notice tone="ok" title={`Scan list: ${csvName}`}>{Object.keys(csv).length} rows. Files are matched by filename.</Notice>}
            {csvError && <Notice tone="danger" title="CSV not used">{csvError}</Notice>}
            {pngWithoutCsv > 0 && (
              <Notice tone="pending" title={`${pngWithoutCsv} PNG or .npy file${pngWithoutCsv > 1 ? "s have" : " has"} no CSV row`}>
                They will upload, but validation will mark them “metadata missing” until a CSV supplies sequence, manufacturer, field strength and EchoTime.
              </Notice>
            )}

            {rows.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-hair">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hair bg-field px-4 py-2 text-sm">
                  <span className="font-semibold">{rows.length} file{rows.length > 1 ? "s" : ""} · {added} added</span>
                  {!busy && <button className="text-muted hover:text-ink" onClick={() => setRows((p) => p.filter((r) => r.status === "added"))}>Clear pending</button>}
                </div>
                <ul className="max-h-80 divide-y divide-hair/70 overflow-y-auto text-sm">
                  {rows.map((r, i) => (
                    <li key={i} className="flex items-center gap-3 px-4 py-2">
                      {r.status === "uploading" ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted" /> :
                        r.status === "added" ? <CheckCircle2 className="h-4 w-4 shrink-0 text-signal" /> :
                          r.status === "ready" ? <ScanLine className="h-4 w-4 shrink-0 text-muted" /> : <FileWarning className="h-4 w-4 shrink-0 text-danger" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.file.name}</span>
                        {r.message && <span className={cx("block text-xs", r.status === "added" ? "text-muted" : "text-danger")}>{r.message}</span>}
                      </span>
                      {r.meta && <Badge tone="neutral">CSV</Badge>}
                      <Badge tone={r.status === "added" ? "ok" : r.status === "failed" || r.status === "skipped" ? "danger" : "neutral"}>{r.status === "ready" ? "waiting" : r.status}</Badge>
                      {(r.status === "ready" || r.status === "skipped" || r.status === "failed") && !busy && (
                        <button aria-label={`Remove ${r.file.name}`} onClick={() => setRows((p) => p.filter((_, k) => k !== i))} className="rounded p-1 hover:bg-wash"><X className="h-3.5 w-3.5" /></button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ErrorNotice error={error} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              {sampleId && !existingId ? <a href={`/datasets/${sampleId}`} className="text-sm text-muted hover:text-ink">Use the saved Duke sample →</a> : <span />}
              <div className="flex flex-wrap gap-2">
                {ready.length > 0 && (
                  <Button onClick={upload} loading={busy} kind={added ? "secondary" : "primary"} icon={<UploadCloud className="h-4 w-4" />}>
                    Upload {ready.length} file{ready.length > 1 ? "s" : ""}
                  </Button>
                )}
                <Button onClick={continueToInventory} disabled={!existing || busy || added === 0 && !existingId} icon={<ArrowRight className="h-4 w-4" />}>Continue to inventory</Button>
              </div>
            </div>
          </div>
        </Card>
        <div className="space-y-5">
          <Card title="What to bring">
            <ul className="space-y-4 text-sm">
              <li className="flex gap-3"><ScanLine className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden /><div><div className="font-semibold">Supported images</div><p className="mt-1 text-muted">Pre-contrast axial T1 breast MRI slices (series “ax t1”) from GE or Siemens at 1.5 T or 3.0 T. One slice per file.</p></div></li>
              <li className="flex gap-3 border-t border-hair pt-4"><Table2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden /><div><div className="font-semibold">Scan list (CSV)</div><p className="mt-1 text-muted">Columns: <code className="text-xs">{CSV_COLS.join(", ")}</code>. A CSV carries the patient code and split. For PNGs it must also give sequence, manufacturer, field strength and EchoTime. DICOM headers win over the CSV.</p></div></li>
              <li className="flex gap-3 border-t border-hair pt-4"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden /><div><div className="font-semibold">De-identified research files</div><p className="mt-1 text-muted">Use research codes in place of names. MRI One stores acquisition fields from DICOM headers and a preprocessed 128×128 image.</p></div></li>
            </ul>
          </Card>
          <Card title="Try it with example files">
            <p className="text-sm text-muted">Twelve Duke slices as PNG and DICOM with a CSV. Two rows are faulty on purpose, so validation has something to flag.</p>
            <a href="/samples/mri-one-import-example.zip" download className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline"><Download className="h-4 w-4" /> mri-one-import-example.zip</a>
          </Card>
        </div>
      </div>
    </Frame>
  );
}

export default function ImportPage() {
  return (
    <Suspense>
      <ImportInner />
    </Suspense>
  );
}
