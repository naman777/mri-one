"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, CopyPlus, Equal, Play, ScanEye, ClipboardList } from "lucide-react";
import { api, allPages, type Dataset, type Job, type JobItem, type Plan, type Target, type Meta, useLoad, newKey, reasonText, fmtSource, fmtDuration, ACTIVE, ApiError } from "@/lib/api";
import { Badge, Button, Card, ErrorNotice, Frame, LinkButton, Loading, MriImage, Notice, PageHeader, Progress, StatusBadge, Table, Td, Th, cx, inputCls } from "@/components/ui";
import { ReaderTable } from "@/components/readers";

type PlanItem = { item_id: string; action: string; reason: string | null; filename: string; source: Meta };

function RecipeOption({ active, onClick, icon, title, text }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; text: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("flex w-full gap-3 rounded-lg border p-4 text-left transition", active ? "border-signal/40 bg-wash/50" : "border-hair hover:border-muted")}>
      <span className="mt-0.5 text-accent">{icon}</span>
      <span><span className="block font-semibold">{title}</span><span className="mt-1 block text-sm text-muted">{text}</span></span>
    </button>
  );
}

export default function RecipePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [recipe, setRecipe] = useState<"augment" | "harmonise">("augment");
  const [axis, setAxis] = useState<"field_strength_t" | "manufacturer">("field_strength_t");
  const [value, setValue] = useState<string>("3.0");
  const [cap, setCap] = useState<string>("");
  const [seed, setSeed] = useState("42");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planItems, setPlanItems] = useState<PlanItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [previewItem, setPreviewItem] = useState<string>("");
  const [previewJob, setPreviewJob] = useState<Job | null>(null);
  const [itemFilter, setItemFilter] = useState<string>("edit");

  const { data: d, error } = useLoad(() => api<Dataset>(`/datasets/${id}`), [id]);
  const target: Target = axis === "field_strength_t" ? { field_strength_t: Number(value) } : { manufacturer: value };
  const configKey = JSON.stringify([recipe, target, cap, seed]);
  const outdated = plan && plan.id && JSON.stringify([plan.configuration.recipe, plan.configuration.target, plan.configuration.max_edits == null ? "" : String(plan.configuration.max_edits), String(plan.configuration.seed)]) !== configKey;

  async function savePlan() {
    if (!d?.latest_validation_id) return;
    setBusy("plan");
    setErr(null);
    setPreviewJob(null);
    try {
      const p = await api<Plan>(`/datasets/${id}/plans`, {
        method: "POST",
        body: JSON.stringify({ validation_id: d.latest_validation_id, recipe, target, seed: Number(seed) || 0, ...(cap ? { max_edits: Number(cap) } : {}) }),
      });
      setPlan(p);
      const items = await allPages<PlanItem>(`/plans/${p.id}/items`);
      setPlanItems(items);
      setPreviewItem(p.sample_item_id ?? "");
      setItemFilter(p.counts.edit ? "edit" : "all");
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }

  async function startPreview() {
    if (!plan) return;
    setBusy("preview");
    setErr(null);
    try {
      const j = await api<Job>("/jobs", { method: "POST", body: JSON.stringify({ plan_id: plan.id, mode: "preview", item_id: previewItem || undefined }), headers: { "Idempotency-Key": newKey() } });
      setPreviewJob(j);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }

  async function queueBatch() {
    if (!plan) return;
    setBusy("batch");
    setErr(null);
    try {
      const j = await api<Job>("/jobs", { method: "POST", body: JSON.stringify({ plan_id: plan.id, mode: "batch" }), headers: { "Idempotency-Key": `batch-${plan.id}` } });
      router.push(`/jobs/${j.id}`);
    } catch (e) {
      setErr(e);
      setBusy(null);
    }
  }

  const editCandidates = planItems.filter((p) => p.action === "edit" || p.reason === "edit_cap");
  const shownItems = itemFilter === "all" ? planItems : planItems.filter((p) => p.action === itemFilter);
  const summaryTitle = recipe === "augment" ? `Add ${axis === "field_strength_t" ? `${Number(value).toFixed(1)} T` : value}–style images` : `One target: ${axis === "field_strength_t" ? `${Number(value).toFixed(1)} T` : value}`;
  const keepLabel = recipe === "augment" ? "keep_original" : "pass_through";
  const errCode = (err as ApiError | null)?.code;

  if (error) return <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, { label: "Build a recipe" }]}><ErrorNotice error={error} /></Frame>;
  if (!d) return <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, { label: "Build a recipe" }]}><Loading /></Frame>;

  return (
    <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, { label: d.name, href: `/datasets/${d.id}` }, { label: "Build a recipe" }]}>
      <PageHeader title="Build a recipe"
        subtitle="Choose the change you want, save the plan, and preview one slice before starting a batch."
        actions={<LinkButton kind="secondary" href={`/datasets/${d.id}`} icon={<ArrowLeft className="h-4 w-4" />}>Back to inventory</LinkButton>} />
      {!d.validation_current && <div className="mb-5"><Notice tone="pending" title="Validate the dataset first">The inventory has changed since the last validation. <a className="font-semibold underline" href={`/datasets/${d.id}`}>Open the inventory</a> and validate again.</Notice></div>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,.85fr)]">
        <div className="space-y-5">
          <Card title="Choose a recipe">
            <div className="space-y-3">
              <RecipeOption active={recipe === "augment"} onClick={() => setRecipe("augment")} icon={<CopyPlus className="h-5 w-5" />} title="Add edited copies" text="Keep every original and add target-style copies of training scans that differ from the target." />
              <RecipeOption active={recipe === "harmonise"} onClick={() => setRecipe("harmonise")} icon={<Equal className="h-5 w-5" />} title="Use one target setting" text="Create a separate dataset at the chosen setting. Scans already at the target are carried across; every copy links to its source." />
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="mb-1.5 block text-sm font-semibold">Setting</span>
                <select className={inputCls} value={axis} onChange={(e) => { const a = e.target.value as typeof axis; setAxis(a); setValue(a === "field_strength_t" ? "3.0" : "Siemens"); }}>
                  <option value="field_strength_t">Field strength</option><option value="manufacturer">Manufacturer</option>
                </select></label>
              <label className="block"><span className="mb-1.5 block text-sm font-semibold">Requested target</span>
                <select className={inputCls} value={value} onChange={(e) => setValue(e.target.value)}>
                  {axis === "field_strength_t" ? <><option value="3.0">3.0 T</option><option value="1.5">1.5 T</option></> : <><option>Siemens</option><option>GE</option></>}
                </select></label>
              <label className="block"><span className="mb-1.5 block text-sm font-semibold">Edit limit (optional)</span>
                <input className={inputCls} inputMode="numeric" placeholder="No limit" value={cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, ""))} />
                <span className="mt-1 block text-xs text-muted">Useful when testing augmentation. In augment, slices over the limit keep their original; in harmonise they are skipped.</span></label>
              <label className="block"><span className="mb-1.5 block text-sm font-semibold">Seed</span>
                <input className={inputCls} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ""))} />
                <span className="mt-1 block text-xs text-muted">Each slice uses seed + its position in the dataset.</span></label>
            </div>
            <ul className="mt-5 space-y-2 text-sm">
              <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-signal" /> Change one setting per run. Keep the original EchoTime.</li>
              <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-signal" /> Keep each source and edited copy in the same patient split{recipe === "augment" ? "; validation and test scans are not edited" : ""}.</li>
              <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-signal" /> {axis === "field_strength_t" ? "Field-strength preset: 100 noise steps, guidance 5." : "Manufacturer preset: 300 noise steps, guidance 5 (slower, larger change)."}</li>
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button onClick={savePlan} loading={busy === "plan"} disabled={!d.validation_current} icon={<ClipboardList className="h-4 w-4" />}>{plan ? "Save updated plan" : "Review plan"}</Button>
              {outdated && <span className="text-sm text-pending">Options changed: save the plan again.</span>}
            </div>
          </Card>

          {plan && (
            <Card pad={false} title="Planned actions" subtitle={`Plan ${plan.id} · dataset revision ${plan.dataset_revision} · ${plan.model_version}`}>
              <div className="flex flex-wrap gap-2 border-b border-hair px-5 pb-3">
                {[["edit", "To edit"], [keepLabel, recipe === "augment" ? "Original kept" : "Carried across"], ["skip", "Skipped"], ["exclude", "Excluded"], ["all", "All"]].map(([k, label]) => (
                  (k === "all" || plan.counts[k]) ? (
                    <button key={k} aria-pressed={itemFilter === k} onClick={() => setItemFilter(k)} className={cx("min-h-10 rounded-md border px-3 py-1 text-sm font-semibold", itemFilter === k ? "border-signal/40 bg-wash text-accent" : "border-hair bg-field hover:bg-raised")}>
                      {label} ({k === "all" ? planItems.length : plan.counts[k]})
                    </button>
                  ) : null
                ))}
              </div>
              <Table>
                <thead><tr><Th>File</Th><Th>Source</Th><Th>Patient · split</Th><Th>Action</Th><Th>Reason</Th></tr></thead>
                <tbody>
                  {shownItems.slice(0, 200).map((p) => (
                    <tr key={p.item_id}>
                      <Td className="max-w-[200px] truncate font-medium">{p.filename}</Td>
                      <Td>{fmtSource(p.source)}</Td>
                      <Td>{p.source.patient_key ?? "—"} <span className="text-xs capitalize text-muted">{p.source.split ?? "unspecified"}</span></Td>
                      <Td><StatusBadge status={p.action} /></Td>
                      <Td className="text-xs text-muted">{reasonText(p.reason)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {shownItems.length > 200 && <p className="px-5 py-3 text-sm text-muted">Showing 200 of {shownItems.length}.</p>}
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card dark>
            <div className="text-sm font-semibold text-accent">Recipe summary</div>
            <h2 className="mt-2 text-2xl font-semibold">{summaryTitle}</h2>
            <p className="mt-2 text-sm text-white/80">Unsupported items are listed before processing. Already-matching items stay linked to their originals.</p>
            {plan && !outdated ? (
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded bg-white/10 p-3"><dt className="text-white/70">Edits</dt><dd className="text-2xl font-bold">{plan.counts.edit ?? 0}</dd></div>
                <div className="rounded bg-white/10 p-3"><dt className="text-white/70">{recipe === "augment" ? "Originals kept" : "Carried across"}</dt><dd className="text-2xl font-bold">{(plan.counts[keepLabel] ?? 0) + (recipe === "augment" ? plan.counts.edit ?? 0 : 0)}</dd></div>
                <div className="rounded bg-white/10 p-3"><dt className="text-white/70">Excluded</dt><dd className="text-2xl font-bold">{plan.counts.exclude ?? 0}</dd></div>
                <div className="rounded bg-white/10 p-3"><dt className="text-white/70">Skipped (limit)</dt><dd className="text-2xl font-bold">{plan.counts.skip ?? 0}</dd></div>
              </dl>
            ) : <p className="mt-4 rounded bg-white/10 p-3 text-sm">Save the plan to see how many slices will be edited, kept and excluded.</p>}
          </Card>

          <Card title="Preview one slice" subtitle="Runs the same editor on one eligible slice. Saved cohort slices replay saved outputs; uploaded slices run live on the server CPU (on the 2-CPU server, about 1 minute per slice for field strength and about 3 minutes for manufacturer; a batch reuses the previewed slice).">
            {!plan || outdated ? <p className="text-sm text-muted">Save the plan first.</p> : !plan.counts.edit && !editCandidates.length ? (
              <Notice tone="pending" title="Nothing to edit">Every eligible slice already matches the target or is held out.</Notice>
            ) : (
              <div className="space-y-3">
                <label className="block"><span className="mb-1.5 block text-sm font-semibold">Slice</span>
                  <select className={inputCls} value={previewItem} onChange={(e) => { setPreviewItem(e.target.value); setPreviewJob(null); }}>
                    {editCandidates.map((p) => <option key={p.item_id} value={p.item_id}>{p.filename} · {fmtSource(p.source)}</option>)}
                  </select></label>
                <Button kind="tinted" onClick={startPreview} loading={busy === "preview"} disabled={!!previewJob && ACTIVE.includes(previewJob.status)} icon={<ScanEye className="h-4 w-4" />}>Preview slice</Button>
                {previewJob && <PreviewResult jobId={previewJob.id} />}
              </div>
            )}
          </Card>

          <Card title="Batch job" subtitle="Review the plan and a sample, then queue the job. A batch uses this frozen plan: later uploads cannot change its inputs.">
            {errCode === "limit_reached" && <div className="mb-3"><Notice tone="pending" title="Too many live edits for one job">{(err as Error).message}</Notice></div>}
            <Button onClick={queueBatch} loading={busy === "batch"} disabled={!plan || !!outdated || !plan.counts.edit && !plan.counts[keepLabel]} icon={<Play className="h-4 w-4" />}>Queue batch</Button>
          </Card>
          {err && errCode !== "limit_reached" ? <ErrorNotice error={err} /> : null}
        </div>
      </div>
    </Frame>
  );
}

function PreviewResult({ jobId }: { jobId: string }) {
  const { data } = useLoad(async () => {
    const job = await api<Job>(`/jobs/${jobId}`);
    const items = (await api<{ items: JobItem[] }>(`/jobs/${jobId}/items`)).items;
    return { job, item: items[0] };
  }, [jobId], (d) => (d && ACTIVE.includes(d.job.status) ? 2000 : null));
  const [view, setView] = useState<"edited" | "difference">("edited");
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!data) return <Loading label="Queuing" />;
  const { job, item } = data;
  if (ACTIVE.includes(job.status)) {
    return (
      <div className="space-y-2 rounded-lg bg-paper p-3 text-sm">
        <div className="flex justify-between"><span>{job.status === "queued" ? "Waiting for the worker" : "Editing the slice"}</span><span className="text-muted">{fmtDuration((now - started) / 1000)}</span></div>
        <Progress value={job.status === "queued" ? 5 : 60} live />
        <p className="text-xs text-muted">You can leave this page: the preview is saved as job <a className="underline" href={`/jobs/${job.id}`}>{job.id}</a>.</p>
      </div>
    );
  }
  if (!item || item.status !== "edited") return <Notice tone="danger" title={`Preview ${job.status}`}>{reasonText(item?.reason) || job.error || "No output."}</Notice>;
  const base = `/api/v1/jobs/${job.id}/items/${item.id}/artifacts`;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 text-sm">
          {(["edited", "difference"] as const).map((v) => <button key={v} onClick={() => setView(v)} className={cx("rounded px-2 py-1 font-semibold", view === v ? "bg-wash" : "")}>{v === "edited" ? "Edited copy" : "Difference"}</button>)}
        </div>
        {item.replay ? <Badge tone="pending">Saved replay</Badge> : <Badge tone="ok">Live · {fmtDuration(item.elapsed_s)}</Badge>}
      </div>
      <div className="grid grid-cols-2 gap-1 rounded bg-black p-1">
        <MriImage src={`${base}/original_png`} label={`Original · ${fmtSource(item.source)}`} />
        <MriImage src={`${base}/${view === "edited" ? "edited_png" : "difference_png"}`} label={view === "edited" ? "Synthetic · requested target" : "Red brighter · blue darker"} />
      </div>
      <ReaderTable verdicts={item.reader_verdicts} target={item.requested_target} compact />
      {item.metrics && <p className="text-xs text-muted">SSIM {item.metrics.ssim.toFixed(3)} · mean change {item.metrics.mean_abs_change.toFixed(3)} · seed {item.seed}</p>}
      <a href={`/jobs/${job.id}/review`} className="text-sm font-semibold text-accent hover:underline">Open in review →</a>
    </div>
  );
}
