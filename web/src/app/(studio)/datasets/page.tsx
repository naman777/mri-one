"use client";

import { useState } from "react";
import { ArrowRight, Database, MoreHorizontal, Plus, Pencil, Trash2 } from "lucide-react";
import { api, allPages, type Dataset, type Job, type JobItem, useLoad, fmtSource, fmtTarget, fmtTime } from "@/lib/api";
import { Badge, Button, Card, Empty, ErrorNotice, Frame, LinkButton, Loading, MriImage, PageHeader, Table, Td, Th, inputCls } from "@/components/ui";

type Hero = { job: Job; item: JobItem };

async function loadHero(datasets: Dataset[]): Promise<Hero | null> {
  const sample = datasets.find((d) => d.sample) ?? datasets[0];
  if (!sample) return null;
  const jobs = (await api<{ items: Job[] }>(`/jobs?dataset_id=${sample.id}&status=succeeded&limit=20`)).items;
  for (const job of jobs) {
    const items = (await api<{ items: JobItem[] }>(`/jobs/${job.id}/items?status=edited&limit=1`)).items;
    if (items[0]) return { job, item: items[0] };
  }
  return null;
}

function DatasetMenu({ d, onChanged }: { d: Dataset; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(d.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      setMode(null);
      setOpen(false);
      onChanged();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="relative">
      <button aria-label={`Actions for ${d.name}`} aria-expanded={open} onClick={() => setOpen(!open)} className="rounded p-1.5 hover:bg-mint">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 z-10 mt-1 w-72 rounded-lg border border-hair bg-raised p-2 shadow-xl shadow-[#0b2240]/15">
          {mode === null && (
            <>
              <button onClick={() => setMode("rename")} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-mint/60"><Pencil className="h-4 w-4" /> Rename</button>
              <button onClick={() => setMode("delete")} disabled={d.sample} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-danger hover:bg-danger-bg disabled:opacity-40"><Trash2 className="h-4 w-4" /> Delete…</button>
              {d.sample && <p className="px-2 pb-1 text-xs text-muted">The saved example cannot be deleted.</p>}
            </>
          )}
          {mode === "rename" && (
            <form className="space-y-2 p-1" onSubmit={(e) => { e.preventDefault(); run(() => api(`/datasets/${d.id}`, { method: "PATCH", body: JSON.stringify({ name }) })); }}>
              <label className="text-xs font-semibold" htmlFor={`rn-${d.id}`}>New name</label>
              <input id={`rn-${d.id}`} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <div className="flex gap-2"><Button loading={busy}>Save</Button><Button kind="ghost" type="button" onClick={() => setMode(null)}>Cancel</Button></div>
            </form>
          )}
          {mode === "delete" && (
            <div className="space-y-2 p-1 text-sm">
              <p>Delete <b>{d.name}</b>, its files, plans, jobs and exports? This cannot be undone.</p>
              <div className="flex gap-2">
                <Button kind="danger" loading={busy} onClick={() => run(() => api(`/datasets/${d.id}`, { method: "DELETE" }))}>Delete dataset</Button>
                <Button kind="ghost" onClick={() => setMode(null)}>Cancel</Button>
              </div>
            </div>
          )}
          {err ? <div className="mt-2"><ErrorNotice error={err} /></div> : null}
        </div>
      )}
    </div>
  );
}

export default function DatasetsPage() {
  const { data, error, loading, refresh } = useLoad(async () => {
    const datasets = await allPages<Dataset>("/datasets");
    const hero = await loadHero(datasets).catch(() => null);
    return { datasets, hero };
  }, []);
  const hero = data?.hero;
  return (
    <Frame crumbs={[{ label: "Datasets" }]}>
      <PageHeader
        title="Dataset Drop Lab"
        subtitle="Prepare breast MRI research datasets for training or scanner comparisons."
        actions={<LinkButton href="/datasets/new" icon={<Plus className="h-4 w-4" />}>New dataset</LinkButton>}
      />
      {hero && (
        <section className="mb-8 grid items-center gap-6 on-dark rounded-lg bg-dark p-6 text-white md:grid-cols-[1fr_minmax(0,520px)] md:p-8">
          <div>
            <div className="eyebrow text-bright">{hero.job.replay ? "Saved Duke example · replay" : "Latest example"}</div>
            <h2 className="mt-3 text-3xl font-bold leading-tight md:text-[34px]">Same slice.<br />Different scanner setting.</h2>
            <p className="mt-3 text-white/85">Inspect the original and the edit before building a batch.</p>
            <LinkButton href={`/jobs/${hero.job.id}/review`} kind="mint" className="mt-6" icon={<ArrowRight className="h-4 w-4" />}>Open example</LinkButton>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-white/15 bg-black p-1">
            <MriImage src={`/api/v1/jobs/${hero.job.id}/items/${hero.item.id}/artifacts/original_png`} label={`Original · ${fmtSource(hero.item.source)}`} />
            <MriImage src={`/api/v1/jobs/${hero.job.id}/items/${hero.item.id}/artifacts/edited_png`} label={`Synthetic · ${fmtTarget(hero.item.requested_target)} requested`} />
          </div>
        </section>
      )}
      <div className="mb-3 flex items-end justify-between">
        <h2 className="text-xl font-bold">Datasets</h2>
        <span className="text-sm text-muted">This workspace</span>
      </div>
      <Card pad={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-4"><ErrorNotice error={error} onRetry={refresh} /></div> :
          !data?.datasets.length ? (
            <Empty icon={<Database className="h-5 w-5" />} title="No datasets yet" action={<LinkButton href="/datasets/new" icon={<Plus className="h-4 w-4" />}>Import a dataset</LinkButton>}>
              Import de-identified slices to check scanner groups and plan an edit.
            </Empty>
          ) : (
            <Table>
              <thead><tr><Th>Name</Th><Th>Files</Th><Th>Availability</Th><Th>Updated</Th><Th>Open</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {data.datasets.map((d) => (
                  <tr key={d.id}>
                    <Td><div className="font-semibold">{d.name}</div><div className="text-xs text-muted">Axial T1 breast MRI</div></Td>
                    <Td>{d.patient_count} patients · {d.item_count} slices</Td>
                    <Td>
                      {d.sample ? <Badge tone="ok">Sample available</Badge> : d.item_count === 0 ? <Badge>Empty</Badge> :
                        d.validation_current ? <Badge tone="ok">Validated</Badge> : <Badge tone="pending">Needs validation</Badge>}
                    </Td>
                    <Td className="text-muted">{fmtTime(d.updated_at)}</Td>
                    <Td><a href={`/datasets/${d.id}`} className="font-semibold text-accent hover:underline">Open dataset →</a></Td>
                    <Td><DatasetMenu d={d} onChanged={refresh} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
      </Card>
    </Frame>
  );
}
