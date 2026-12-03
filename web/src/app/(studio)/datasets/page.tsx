"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Database, MoreHorizontal, Plus, Pencil, ScanLine, Trash2 } from "lucide-react";
import { api, allPages, type Dataset, type Job, type JobItem, useLoad, fmtSource, fmtTarget, fmtTime } from "@/lib/api";
import { Badge, Button, Card, Empty, ErrorNotice, Frame, LinkButton, Loading, Modal, MriImage, PageHeader, Table, Td, Th, inputCls } from "@/components/ui";
import examples from "@/data/showcase-cases.json";

type Hero = { job: Job; item: JobItem };
const example = examples.find((item) => item.axis === "field_strength") ?? examples[0];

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
  function close() {
    if (busy) return;
    setOpen(false);
    setMode(null);
    setName(d.name);
    setErr(null);
  }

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
    <>
      <button aria-label={`Actions for ${d.name}`} aria-haspopup="dialog" onClick={() => setOpen(true)} className="grid size-10 place-items-center rounded-md hover:bg-wash">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <Modal label={`Manage ${d.name}`} onClose={close}>
          <div className="mx-auto max-w-md">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <h2 className="break-words text-2xl font-semibold">{d.name}</h2>
              <Button kind="ghost" onClick={close} disabled={busy}>Close</Button>
            </div>
          {mode === null && (
            <div className="flex flex-wrap gap-2">
              <Button kind="secondary" onClick={() => setMode("rename")} icon={<Pencil size={16} aria-hidden />}>Rename dataset</Button>
              <Button kind="danger" onClick={() => setMode("delete")} disabled={d.sample} icon={<Trash2 size={16} aria-hidden />}>Delete dataset</Button>
              {d.sample && <p className="basis-full text-xs text-muted">The saved example is protected from deletion.</p>}
            </div>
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
        </Modal>
      )}
    </>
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
      <Card title="Workspace datasets" pad={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-4"><ErrorNotice error={error} onRetry={refresh} /></div> :
          !data?.datasets.length ? (
            <Empty icon={<Database className="h-5 w-5" />} title="No datasets yet" action={<LinkButton kind="secondary" href="/datasets/new" icon={<Plus className="h-4 w-4" />}>Import a dataset</LinkButton>}>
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
                    <Td><Link href={`/datasets/${d.id}`} className="font-semibold text-accent hover:underline">Open dataset</Link></Td>
                    <Td><DatasetMenu d={d} onChanged={refresh} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
      </Card>
      <section className="on-dark mt-6 grid items-center gap-5 rounded-lg border border-dark bg-dark p-4 sm:p-6 lg:grid-cols-[1fr_minmax(0,390px)]">
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-accent"><ScanLine size={17} aria-hidden /> {hero && !hero.job.replay ? "Completed workspace edit" : "Saved Duke example"}</p>
          <h2 className="text-3xl leading-tight font-semibold">Inspect a scanner edit</h2>
          <p className="mt-2 max-w-[39ch] text-sm leading-relaxed text-muted">Compare the acquired slice and the synthetic image, then check what the scanner readers scored.</p>
          <LinkButton href={hero ? `/jobs/${hero.job.id}/review` : "/showcase"} kind="tinted" className="mt-4" icon={<ArrowRight size={16} aria-hidden />}>Open saved {hero ? "run" : "edits"}</LinkButton>
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-md border border-hair bg-deep p-2">
          <MriImage src={hero ? `/api/v1/jobs/${hero.job.id}/items/${hero.item.id}/artifacts/original_png` : example.images.a}
            label={`Original · ${hero ? fmtSource(hero.item.source) : example.source}`} />
          <MriImage src={hero ? `/api/v1/jobs/${hero.job.id}/items/${hero.item.id}/artifacts/edited_png` : example.images.b}
            label={`Synthetic · ${hero ? fmtTarget(hero.item.requested_target) : example.target} requested`} />
        </div>
      </section>
    </Frame>
  );
}
