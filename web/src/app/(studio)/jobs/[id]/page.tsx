"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle, ImageIcon, RotateCcw, Square, XCircle, Loader2 } from "lucide-react";
import { api, allPages, isFieldStrengthJob, ORIGINAL_PREDICTOR_ID, type Job, type JobItem, useLoad, fmtSource, fmtTarget, fmtDuration, fmtTime, reasonText, ACTIVE, newKey } from "@/lib/api";
import { Badge, Button, Card, ErrorNotice, Frame, LinkButton, Loading, PageHeader, Progress, StatusBadge, Table, Td, Th, cx } from "@/components/ui";

const TITLE: Record<string, string> = {
  queued: "Queued", running: "Running", cancelling: "Stopping after the current item", succeeded: "Ready to review",
  partial: "Finished with some failures", failed: "Failed", cancelled: "Cancelled",
};

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [filter, setFilter] = useState("all");
  const { data, error, refresh } = useLoad(async () => {
    const job = await api<Job>(`/jobs/${id}`);
    if (!isFieldStrengthJob(job)) throw new Error("This run is unavailable in the field-strength lab.");
    const items = await allPages<JobItem>(`/jobs/${id}/items`);
    return { job, items };
  }, [id], (d) => (d && ACTIVE.includes(d.job.status) ? 2000 : null));

  async function act(kind: "cancel" | "retry") {
    setBusy(kind);
    setErr(null);
    try {
      const j = await api<Job>(`/jobs/${id}/${kind}`, { method: "POST", headers: kind === "retry" ? { "Idempotency-Key": newKey() } : {} });
      if (kind === "retry") router.push(`/jobs/${j.id}`);
      else await refresh();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Frame crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Run details" }]}><ErrorNotice error={error} onRetry={refresh} /></Frame>;
  if (!data) return <Frame crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Run details" }]}><Loading /></Frame>;
  const { job: j, items } = data;
  const c = j.counts;
  const active = ACTIVE.includes(j.status);
  const pct = c.total ? (c.done / c.total) * 100 : 0;
  const first = items.find((i) => i.synthetic) ?? items[0];
  const failedOrCancelled = c.failed + c.cancelled;
  const shown = filter === "all" ? items : items.filter((i) => i.status === filter);
  const events = [
    { done: true, text: `Plan ${j.plan_id} frozen: ${j.configuration?.recipe === "harmonise" ? "one target setting" : "add edited copies"}, target ${j.target_label}, seed ${j.configuration?.seed}.` },
    { done: true, text: `Queued ${fmtTime(j.created_at)} from ${j.client ?? "the API"}${j.retry_of ? `, retrying failed items of ${j.retry_of}` : ""}.` },
    { done: !!j.started_at, text: j.started_at ? `Worker started ${fmtTime(j.started_at)} on ${j.backend === "modal" ? "the GPU worker" : j.backend === "replay" ? "saved outputs (replay)" : "the server CPU"}.` : "Waiting for a worker." },
    { done: c.edited > 0, text: `${c.edited} of ${c.edits_total} edits written${c.passed_through ? `, ${c.passed_through} originals kept` : ""}.` },
    { done: !active, text: active ? "Running." : `Finished ${fmtTime(j.finished_at)}: ${j.status}${j.elapsed_s != null ? ` in ${fmtDuration(j.elapsed_s)}` : ""}.` },
  ];

  return (
    <Frame crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Run details" }]}>
      <PageHeader eyebrow="Job workspace" title="Run details" subtitle="Track the batch and jump into review when it finishes."
        actions={<LinkButton kind="secondary" href="/jobs" icon={<ArrowLeft className="h-4 w-4" />}>All jobs</LinkButton>} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
        <Card dark>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="eyebrow text-bright">{j.mode === "preview" ? "Slice preview" : "Dataset transformation"} · {j.id}</div>
              <h2 className="mt-2 text-2xl font-bold">{TITLE[j.status]}</h2>
              <p className="mt-1 text-sm text-white/85">{first ? `${fmtSource(first.source)} → ${fmtTarget(first.requested_target)} requested` : j.target_label} · {j.dataset_name}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              {j.replay ? <Badge tone="pending">Saved replay</Badge> : <Badge tone="ok">{j.backend === "modal" ? "GPU worker" : "Live CPU"}</Badge>}
              {j.cancel_requested && active && <Badge tone="pending">Cancel requested</Badge>}
            </div>
          </div>
          <div className="mt-5"><Progress value={pct} live={active} dark /></div>
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-white/85">
            <span>{c.done} of {c.total} items · {c.edited} edited · {c.passed_through} kept · {c.skipped} skipped · {c.failed} failed{c.cancelled ? ` · ${c.cancelled} cancelled` : ""}</span>
            {j.elapsed_s != null && <span>{fmtDuration(j.elapsed_s)}</span>}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {!active && (c.edited > 0 || c.passed_through > 0) && <LinkButton href={`/jobs/${j.id}/review`} kind="tinted" icon={<ImageIcon className="h-4 w-4" />}>Review results</LinkButton>}
            {active && !j.cancel_requested && <Button kind="secondary" onClick={() => act("cancel")} loading={busy === "cancel"} icon={<Square className="h-4 w-4" />}>Request cancellation</Button>}
            {!active && failedOrCancelled > 0 && <Button kind="tinted" onClick={() => act("retry")} loading={busy === "retry"} icon={<RotateCcw className="h-4 w-4" />}>Retry {failedOrCancelled} failed or cancelled</Button>}
          </div>
          {j.error && <p className="mt-3 text-sm text-danger">{j.error}</p>}
        </Card>
        <Card title="Job events">
          <ul className="space-y-3 text-sm">
            {events.map((e, i) => (
              <li key={i} className="flex gap-2">
                {e.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-signal" /> : active ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-hair" />}
                <span>{e.text}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted">Failed and skipped items stay visible with a reason. Retry runs failed items only, in a new linked job with the same frozen plan. If the worker restarts, it resumes from the recorded item outcomes.</p>
          <p className="mt-2 break-words font-mono text-xs text-muted">{j.model_version}</p>
        </Card>
      </div>
      <ErrorNotice error={err} />
      <Card className="mt-5" pad={false} title="Per-item outcomes">
        <div className="flex flex-wrap gap-2 border-b border-hair px-5 pb-3">
          {["all", "edited", "passed_through", "skipped", "failed", "cancelled", "queued", "running"].filter((s) => s === "all" || c[s]).map((s) => (
            <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)} className={cx("min-h-10 rounded-md border px-3 py-1 text-sm font-semibold", filter === s ? "border-signal/40 bg-wash text-accent" : "border-hair bg-field hover:bg-raised")}>
              {s === "all" ? "All" : s.replace("_", " ")} ({s === "all" ? items.length : c[s]})
            </button>
          ))}
        </div>
        <Table>
          <thead><tr><Th>File</Th><Th>Source</Th><Th>Status</Th><Th>Predictor hit</Th><Th>SSIM</Th><Th>Time</Th><Th>Reason</Th></tr></thead>
          <tbody>
            {shown.slice(0, 300).map((i) => (
              <tr key={i.id}>
                <Td className="max-w-[200px] truncate font-medium">{i.filename}</Td>
                <Td>{fmtSource(i.source)}</Td>
                <Td><span className="flex items-center gap-1"><StatusBadge status={i.status} />{i.replay && <Badge tone="pending">replay</Badge>}{i.status === "failed" && <XCircle className="h-4 w-4 text-danger" />}</span></Td>
                <Td>{i.reader_verdicts.filter((v) => v.reader_id === ORIGINAL_PREDICTOR_ID).map((v) => v.agrees ? "Yes" : "No")[0] ?? "—"}</Td>
                <Td>{i.metrics ? i.metrics.ssim.toFixed(3) : "—"}</Td>
                <Td className="text-muted">{i.elapsed_s != null ? fmtDuration(i.elapsed_s) : ""}</Td>
                <Td className="text-xs text-muted">{reasonText(i.reason)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </Frame>
  );
}
