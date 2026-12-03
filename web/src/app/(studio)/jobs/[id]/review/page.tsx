"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, FileArchive } from "lucide-react";
import { api, allPages, type Export, type Job, type JobItem, type Plan, useLoad, fmtSource, fmtTarget, fmtBytes, fmtTime, reasonText, ACTIVE, newKey } from "@/lib/api";
import { Badge, Button, Card, ErrorNotice, Frame, Loading, Notice, PageHeader, StatusBadge, Table, Tabs, Td, Th } from "@/components/ui";
import { ReaderTable } from "@/components/readers";

type View = "side" | "wipe" | "diff";

function Viewer({ job, item }: { job: Job; item: JobItem }) {
  const [view, setView] = useState<View>("side");
  const [wipe, setWipe] = useState(50);
  const base = `/api/v1/jobs/${job.id}/items/${item.id}/artifacts`;
  const left = `Original · ${fmtSource(item.source)}`;
  const right = `Synthetic · ${fmtTarget(item.requested_target)} requested`;
  return (
    <div className="overflow-hidden on-dark rounded-lg bg-deep text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
        <span className="text-sm">{item.filename} · {item.source.patient_key ?? "no patient code"}{item.replay ? " · saved replay" : ""}</span>
        <Tabs dark value={view} onChange={setView} options={[{ value: "side", label: "Side by side" }, { value: "wipe", label: "Wipe" }, { value: "diff", label: "Difference" }]} />
      </div>
      {view === "side" && (
        <div className="grid grid-cols-2 gap-px bg-white/10">
          {[[`${base}/original_png`, left], [`${base}/edited_png`, right]].map(([src, label]) => (
            <figure key={src} className="relative bg-black p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={label} className="mri mx-auto aspect-square w-full max-w-[360px]" />
              <figcaption className="mt-2 text-xs">{label}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {view === "wipe" && (
        <div className="bg-black p-3">
          <div className="relative mx-auto aspect-square w-full max-w-[420px] select-none overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/edited_png`} alt={right} className="mri absolute inset-0 h-full w-full" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/original_png`} alt={left} className="mri absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 ${100 - wipe}% 0 0)` }} />
            <div className="absolute inset-y-0 w-0.5 bg-bright" style={{ left: `${wipe}%` }} aria-hidden />
          </div>
          <label className="mx-auto mt-3 flex max-w-[420px] items-center gap-3 text-xs">
            <span className="shrink-0">Original</span>
            <input type="range" min={0} max={100} value={wipe} onChange={(e) => setWipe(Number(e.target.value))} className="w-full accent-[#1d63c4]" aria-label="Wipe position" />
            <span className="shrink-0">Edited</span>
          </label>
        </div>
      )}
      {view === "diff" && (
        <div className="grid gap-px bg-white/10 sm:grid-cols-[2fr_1fr]">
          <figure className="bg-black p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/difference_png`} alt="Difference map" className="mx-auto aspect-square w-full max-w-[380px]" style={{ imageRendering: "pixelated" }} />
            <figcaption className="mt-2 text-xs">Edited minus original. Red: brighter after the edit. Blue: darker. Scaled to the 99th percentile.</figcaption>
          </figure>
          <div className="space-y-2 bg-black p-4 text-sm">
            <div><span className="text-white/60">SSIM</span><div className="text-2xl font-bold">{item.metrics?.ssim.toFixed(3)}</div></div>
            <div><span className="text-white/60">Mean absolute change</span><div className="text-2xl font-bold">{item.metrics?.mean_abs_change.toFixed(3)}</div></div>
            <p className="text-xs text-white/60">Intensities are on the [0, 1] scale after preprocessing. A larger change is not a better edit.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function ExportPanel({ job }: { job: Job }) {
  const partial = job.status !== "succeeded";
  const [previews, setPreviews] = useState(true);
  const [allowPartial, setAllowPartial] = useState(false);
  const [exp, setExp] = useState<Export | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    api<{ items: Export[] }>(`/jobs/${job.id}/exports`).then((r) => setExp(r.items.find((e) => e.status !== "failed") ?? null)).catch(() => {});
  }, [job.id]);
  useEffect(() => {
    if (!exp || exp.status === "ready" || exp.status === "failed") return;
    const t = setTimeout(() => api<Export>(`/exports/${exp.id}`).then(setExp).catch(setErr), 1200);
    return () => clearTimeout(t);
  }, [exp]);
  async function build() {
    setBusy(true);
    setErr(null);
    try {
      setExp(await api<Export>(`/jobs/${job.id}/exports`, { method: "POST", body: JSON.stringify({ include_previews: previews, allow_partial: allowPartial }), headers: { "Idempotency-Key": newKey() } }));
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Export dataset" subtitle="A ZIP with lossless arrays, optional PNG previews, items.csv linking each copy to its source, and manifest.json with the plan, model, preset and seeds.">
      {exp?.status === "ready" ? (
        <div className="space-y-2">
          <a href={`/api/v1/exports/${exp.id}/download`} className="inline-flex min-h-[39px] items-center gap-2 rounded-md bg-bright px-4 text-sm font-semibold text-white hover:bg-[#1752a6]"><Download className="h-4 w-4" /> Download ZIP · {fmtBytes(exp.byte_count)}</a>
          <p className="break-all font-mono text-xs text-muted">SHA-256 {exp.sha256}</p>
          <button onClick={() => setExp(null)} className="text-sm text-muted underline">Build another export</button>
        </div>
      ) : exp && exp.status !== "failed" ? (
        <Loading label="Building the export" />
      ) : (
        <div className="space-y-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={previews} onChange={(e) => setPreviews(e.target.checked)} className="accent-[#1d63c4]" /> Include PNG previews and difference maps</label>
          {partial && (
            <Notice tone="pending" title={`This job ended as ${job.status}`}>
              <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={allowPartial} onChange={(e) => setAllowPartial(e.target.checked)} /> Export the {job.counts.edited + job.counts.passed_through} usable outputs; failed items are listed in items.csv</label>
            </Notice>
          )}
          <Button onClick={build} loading={busy} disabled={partial && !allowPartial} icon={<FileArchive className="h-4 w-4" />}>Build export</Button>
          {exp?.status === "failed" && <Notice tone="danger" title="Export failed">{exp.error}</Notice>}
        </div>
      )}
      <ErrorNotice error={err} />
    </Card>
  );
}

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<"compare" | "files" | "record">("compare");
  const [idx, setIdx] = useState(0);
  const { data, error, refresh } = useLoad(async () => {
    const job = await api<Job>(`/jobs/${id}`);
    const [items, plan] = await Promise.all([allPages<JobItem>(`/jobs/${id}/items`), api<Plan>(`/plans/${job.plan_id}`)]);
    return { job, items, plan };
  }, [id], (d) => (d && ACTIVE.includes(d.job.status) ? 3000 : null));
  const edited = useMemo(() => data?.items.filter((i) => i.status === "edited") ?? [], [data]);

  if (error) return <Frame crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Review results" }]}><ErrorNotice error={error} onRetry={refresh} /></Frame>;
  if (!data) return <Frame crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Review results" }]}><Loading /></Frame>;
  const { job, items, plan } = data;
  const item = edited[Math.min(idx, Math.max(0, edited.length - 1))];
  const agreeRate = edited.length ? edited.filter((i) => i.metrics && i.metrics.independent_readers_agreeing * 2 > i.metrics.independent_readers_total).length : 0;

  return (
    <Frame crumbs={[{ label: "Jobs", href: "/jobs" }, { label: job.id, href: `/jobs/${job.id}` }, { label: "Review results" }]}>
      <PageHeader eyebrow={job.replay ? "Saved Duke replay" : "Review"} title="Review results"
        subtitle="Inspect the edits, compare scanner-reader verdicts, and see what the run record contains." />
      {ACTIVE.includes(job.status) && <div className="mb-4"><Notice tone="info" title="This job is still running">Results appear as items finish. <a className="underline" href={`/jobs/${job.id}`}>Track progress</a>.</Notice></div>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} options={[{ value: "compare", label: "Compare" }, { value: "files", label: `Files (${items.length})` }, { value: "record", label: "Run record" }]} />
        <div className="flex gap-2">
          {job.replay ? <Badge tone="pending">Saved research replay</Badge> : <Badge tone="ok">Live run</Badge>}
          <StatusBadge status={job.status} />
        </div>
      </div>

      {tab === "compare" && (
        edited.length === 0 ? <Card><p className="text-sm text-muted">No edited slices in this job{job.counts.passed_through ? ": every eligible slice already matched the target or was kept as an original" : ""}.</p></Card> : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
            <div className="space-y-3">
              <Viewer job={job} item={item} />
              {edited.length > 1 && (
                <div className="flex items-center justify-between text-sm">
                  <Button kind="secondary" onClick={() => setIdx((i) => (i - 1 + edited.length) % edited.length)} icon={<ChevronLeft className="h-4 w-4" />}>Previous</Button>
                  <label className="flex items-center gap-2"><span className="sr-only">Slice</span>
                    <select className="rounded border border-hair bg-field px-2 py-1.5" value={idx} onChange={(e) => setIdx(Number(e.target.value))}>
                      {edited.map((e, i) => <option key={e.id} value={i}>{i + 1} / {edited.length} · {e.filename}</option>)}
                    </select></label>
                  <Button kind="secondary" onClick={() => setIdx((i) => (i + 1) % edited.length)}>Next <ChevronRight className="h-4 w-4" /></Button>
                </div>
              )}
            </div>
            <div className="space-y-5">
              <Card title="Scanner checks" subtitle="Models can disagree on the same edited slice.">
                <ReaderTable verdicts={item.reader_verdicts} target={item.requested_target} />
                <p className="mt-3 text-xs text-muted">The scanner verdicts describe the requested setting. Cancer accuracy and lesion preservation need separate tests.</p>
              </Card>
              <Card title="Across this run">
                <p className="text-sm"><b>{agreeRate}</b> of {edited.length} edited slices were read as the requested setting by most independent readers.</p>
                <p className="mt-1 text-xs text-muted">A small run says little; the paper reports rates with patient-level intervals on the Duke test split.</p>
              </Card>
              {job.mode === "batch" ? <ExportPanel job={job} /> : (
                <Card title="Preview only"><p className="text-sm text-muted">Previews are not exported. Queue a batch from the recipe page to export a dataset.</p>
                  <a className="mt-2 inline-block text-sm font-semibold text-accent hover:underline" href={`/datasets/${job.dataset_id}/recipe`}>Back to recipe →</a></Card>
              )}
            </div>
          </div>
        )
      )}

      {tab === "files" && (
        <div className="space-y-5">
          <Card pad={false}>
            <Table>
              <thead><tr><Th>Source file</Th><Th>Patient · split</Th><Th>Source → requested</Th><Th>Status</Th><Th>Downloads</Th><Th>Reason</Th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <Td className="max-w-[200px] truncate font-medium">{i.filename}</Td>
                    <Td>{i.source.patient_key ?? "—"} <span className="text-xs capitalize text-muted">{i.source.split ?? "unspecified"}</span></Td>
                    <Td>{fmtSource(i.source)} → {fmtTarget(i.requested_target)}</Td>
                    <Td><span className="flex gap-1"><StatusBadge status={i.status} />{i.synthetic && i.status === "edited" && <Badge tone="info">synthetic</Badge>}</span></Td>
                    <Td className="whitespace-nowrap text-xs">
                      {i.artefacts.includes("edited_npy") && <><a className="font-semibold text-accent underline" href={`/api/v1/jobs/${job.id}/items/${i.id}/artifacts/edited_npy`}>edited .npy</a> · </>}
                      {i.artefacts.includes("original_npy") && <a className="text-accent underline" href={`/api/v1/jobs/${job.id}/items/${i.id}/artifacts/original_npy`}>original .npy</a>}
                    </Td>
                    <Td className="text-xs text-muted">{reasonText(i.reason)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          {job.mode === "batch" && <ExportPanel job={job} />}
        </div>
      )}

      {tab === "record" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Run record">
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-2 text-sm">
              {([
                ["Job", job.id], ["Status", job.status], ["Mode", job.mode], ["Dataset", `${job.dataset_name} (${job.dataset_id})`],
                ["Dataset revision", String(plan.dataset_revision)], ["Validation", plan.validation_id], ["Plan", plan.id],
                ["Recipe", plan.configuration.recipe === "augment" ? "Add edited copies (augment)" : "Use one target setting (harmonise)"],
                ["Requested target", plan.target_label], ["Preset", plan.configuration.preset_id], ["Seed rule", `${plan.configuration.seed} + item sequence`],
                ["Edit limit", plan.configuration.max_edits == null ? "none" : String(plan.configuration.max_edits)],
                ["Model", job.model_version], ["Compute", job.backend], ["Replay", job.replay ? "yes: saved outputs of the same model" : "no"],
                ["Retry of", job.retry_of ?? "—"], ["Started", fmtTime(job.started_at)], ["Finished", fmtTime(job.finished_at)], ["Client", job.client ?? "—"],
              ] as [string, string][]).map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all font-medium">{v}</dd></div>
              ))}
            </dl>
          </Card>
          <Card title="Counts">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {Object.entries(job.counts).map(([k, v]) => <div key={k} className="rounded border border-hair p-3"><dt className="text-muted">{k.replace("_", " ")}</dt><dd className="text-xl font-bold">{v}</dd></div>)}
            </dl>
            <h3 className="mt-5 font-semibold">Plan issue counts</h3>
            <ul className="mt-2 text-sm text-muted">
              {Object.keys(plan.issue_counts).length === 0 ? <li>None.</li> : Object.entries(plan.issue_counts).map(([k, v]) => <li key={k}>{reasonText(k)}: {v}</li>)}
            </ul>
            <p className="mt-4 text-xs text-muted">The export&apos;s manifest.json holds this record, and items.csv holds one row per file with its source link.</p>
          </Card>
        </div>
      )}
    </Frame>
  );
}
