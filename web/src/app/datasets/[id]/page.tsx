"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { RefreshCw, SlidersHorizontal, Trash2, Upload, Eye } from "lucide-react";
import { api, allPages, type Dataset, type Item, type Validation, useLoad, reasonText } from "@/lib/api";
import { Badge, Button, Card, ErrorNotice, Frame, LinkButton, Loading, Notice, PageHeader, Stat, StatRow, StatusBadge, Table, Tabs, Td, Th, cx } from "@/components/ui";

const FILTERS = ["all", "eligible", "metadata_missing", "unsupported", "duplicate", "split_conflict", "unchecked"] as const;
type Filter = (typeof FILTERS)[number];
const LABEL: Record<Filter, string> = { all: "All", eligible: "Eligible", metadata_missing: "Metadata missing", unsupported: "Unsupported", duplicate: "Duplicate", split_conflict: "Split conflict", unchecked: "Not checked" };

export default function InventoryPage() {
  const { id } = useParams<{ id: string }>();
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [preview, setPreview] = useState<Item | null>(null);
  const { data, error, loading, refresh } = useLoad(async () => {
    const dataset = await api<Dataset>(`/datasets/${id}`);
    const items = await allPages<Item>(`/datasets/${id}/items`);
    const validation = dataset.latest_validation_id ? await api<Validation>(`/validations/${dataset.latest_validation_id}`) : null;
    return { dataset, items, validation };
  }, [id]);

  async function validate() {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/datasets/${id}/validations`, { method: "POST" });
      await refresh();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  }
  async function removeItem(item: Item) {
    if (!confirm(`Remove ${item.filename} from this dataset? You can upload a corrected file afterwards.`)) return;
    setActionError(null);
    try {
      await api(`/datasets/${id}/items/${item.id}`, { method: "DELETE" });
      await refresh();
    } catch (e) {
      setActionError(e);
    }
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: data?.items.length ?? 0 };
    for (const it of data?.items ?? []) c[it.eligibility] = (c[it.eligibility] ?? 0) + 1;
    return c;
  }, [data]);

  if (loading && !data) return <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, { label: "Inventory" }]}><Loading /></Frame>;
  if (error || !data) return <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, { label: "Inventory" }]}><ErrorNotice error={error} onRetry={refresh} /></Frame>;

  const { dataset: d, items, validation: v } = data;
  const current = d.validation_current && v;
  const byField = [1.5, 3.0].map((f) => {
    const groups = v?.groups.filter((g) => g.field_strength_t === f) ?? [];
    return { field: f, patients: groups.reduce((a, g) => a + g.patient_count, 0), slices: groups.reduce((a, g) => a + g.slice_count, 0) };
  });
  const maxPatients = Math.max(1, ...byField.map((b) => b.patients));
  const smallest = v?.groups.length ? Math.min(...v.groups.map((g) => g.slice_count)) : 0;
  const shown = filter === "all" ? items : items.filter((i) => i.eligibility === filter);
  const issues = v ? Object.entries(v.eligibility_counts).filter(([k]) => k !== "eligible") : [];

  return (
    <Frame crumbs={[{ label: "Datasets", href: "/datasets" }, { label: d.name }]}>
      <PageHeader
        eyebrow="Dataset inventory"
        title={d.name}
        subtitle="See how many patients and slices you have in each scanner group, and which files can be edited."
        actions={<>
          <LinkButton kind="secondary" href={`/datasets/new?dataset=${d.id}`} icon={<Upload className="h-4 w-4" />}>Add files</LinkButton>
          <Button kind="secondary" onClick={validate} loading={busy} icon={<RefreshCw className="h-4 w-4" />}>{v ? "Validate again" : "Validate"}</Button>
          <LinkButton href={`/datasets/${d.id}/recipe`} icon={<SlidersHorizontal className="h-4 w-4" />}
            className={cx(!(current && v.eligible_count) && "pointer-events-none opacity-50")} aria-disabled={!(current && v.eligible_count)}>Build recipe</LinkButton>
        </>}
      />
      <div className="space-y-5">
        <ErrorNotice error={actionError} />
        {!v && items.length > 0 && <Notice tone="pending" title="Not validated yet">Validate to count patients per scanner group and flag files that cannot be edited.</Notice>}
        {v && !d.validation_current && <Notice tone="pending" title="Files changed since the last check">Validate again before building a recipe. A plan always uses one validated revision.</Notice>}
        {items.length === 0 && <Notice tone="info" title="This dataset is empty">Add DICOM files, or PNG slices with a CSV.</Notice>}

        <StatRow>
          <Stat label="Patients" value={v?.patient_count ?? d.patient_count} hint={v ? `${v.eligible_patient_count} with eligible slices` : undefined} />
          <Stat label="Slices" value={items.length} hint={v ? `${v.eligible_count} eligible` : undefined} />
          <Stat label="Sequence" value="Axial T1" hint="pre-contrast" />
          <Stat label="Source" value={d.sample ? "Saved cohort" : "Uploaded"} hint={`revision ${d.revision}`} />
        </StatRow>

        {v && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
            <Card pad={false} title="Scanner inventory" subtitle="Eligible slices grouped by field strength and manufacturer. Patients are counted separately from slices."
              actions={d.sample ? <Badge tone="ok">Saved sample</Badge> : undefined}>
              <Table>
                <thead><tr><Th>Field</Th><Th>Manufacturer</Th><Th>Patients</Th><Th>Slices</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {v.groups.length === 0 && <tr><Td className="text-muted">No eligible slices yet.</Td></tr>}
                  {v.groups.map((g) => (
                    <tr key={`${g.manufacturer}${g.field_strength_t}`}>
                      <Td className="font-bold">{g.field_strength_t.toFixed(1)} T</Td>
                      <Td>{g.manufacturer}</Td>
                      <Td>{g.patient_count}</Td>
                      <Td>{g.slice_count}</Td>
                      <Td>{v.groups.length > 1 && g.slice_count === smallest ? <Badge tone="pending">Smallest group</Badge> : <Badge tone="ok">{d.sample ? "In saved cohort" : "Eligible"}</Badge>}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
            <Card title="Patients by field strength">
              <div className="space-y-3">
                {byField.map((b, i) => (
                  <div key={b.field} className="grid grid-cols-[52px_1fr_44px] items-center gap-3 text-sm">
                    <span>{b.field.toFixed(1)} T</span>
                    <div className="h-3 rounded bg-paper"><div className={cx("h-3 rounded", i ? "bg-[#86c09d]" : "bg-green")} style={{ width: `${(b.patients / maxPatients) * 100}%` }} /></div>
                    <span className="font-bold">{b.patients}</span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-sm text-muted">
                {byField[0].patients === byField[1].patients ? "The two field strengths have the same number of patients." :
                  `${byField[0].patients < byField[1].patients ? "1.5 T" : "3.0 T"} is the smaller group. Adding edited copies can balance training data, but the copies are synthetic.`}
              </p>
              {Object.keys(v.splits).length > 0 && (
                <div className="mt-4 border-t border-hair pt-3 text-sm">
                  <div className="th mb-2">Patient-level split</div>
                  {Object.entries(v.splits).map(([s, c]) => (
                    <div key={s} className="flex justify-between py-0.5"><span className="capitalize">{s}</span><span className="text-muted">{c.patient_count} patients · {c.slice_count} slices</span></div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {v && (issues.length ? (
          <Notice tone="pending" title="Compatibility checks">
            {issues.map(([k, n]) => `${n} ${LABEL[k as Filter]?.toLowerCase() ?? k}`).join(" · ")}. These files stay listed with a reason and are left out of edits. Remove a file and upload a corrected one to fix it.
            {v.missing_patient_keys > 0 && ` ${v.missing_patient_keys} file(s) have no patient code, so they are not counted as patients.`}
          </Notice>
        ) : (
          <Notice tone="ok" title="Compatibility checks passed">Every file has the scanner details it needs, no duplicates, and no patient appears in two splits.
            {v.missing_patient_keys > 0 && ` ${v.missing_patient_keys} file(s) have no patient code.`}</Notice>
        ))}

        <Card pad={false} title="Files" subtitle="Filter by eligibility. Click a thumbnail to see what the scanner readers make of the source slice.">
          <div className="border-b border-hair px-5 pb-3">
            <Tabs value={filter} onChange={setFilter} options={FILTERS.filter((f) => f === "all" || counts[f]).map((f) => ({ value: f, label: `${LABEL[f]} (${counts[f] ?? 0})` }))} />
          </div>
          <Table>
            <thead><tr><Th>Slice</Th><Th>File</Th><Th>Patient · split</Th><Th>Scanner</Th><Th>EchoTime</Th><Th>Eligibility</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {shown.slice(0, 300).map((it) => (
                <tr key={it.id}>
                  <Td>
                    <button onClick={() => setPreview(it)} aria-label={`Preview ${it.filename}`} className="block h-11 w-11 overflow-hidden rounded bg-black">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/v1/datasets/${d.id}/items/${it.id}/image?size=96`} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  </Td>
                  <Td><div className="max-w-[220px] truncate font-medium">{it.filename}</div><div className="text-xs text-muted">{it.sha256.slice(0, 10)}</div></Td>
                  <Td>{it.metadata.patient_key ?? <span className="text-muted">no code</span>}<div className="text-xs capitalize text-muted">{it.metadata.split ?? "unspecified"}</div></Td>
                  <Td>{[it.metadata.manufacturer, it.metadata.field_strength_t != null ? `${it.metadata.field_strength_t} T` : null].filter(Boolean).join(" · ") || <span className="text-muted">unknown</span>}
                    <div className="text-xs text-muted">{it.metadata.sequence ?? "sequence unknown"}</div></Td>
                  <Td>{it.metadata.echo_time_ms != null ? `${it.metadata.echo_time_ms} ms` : <span className="text-muted">—</span>}</Td>
                  <Td><StatusBadge status={it.eligibility} />{it.reason_codes.length > 0 && <div className="mt-1 max-w-[240px] text-xs text-muted">{it.reason_codes.map(reasonText).join("; ")}</div>}</Td>
                  <Td>{!d.sample && <button onClick={() => removeItem(it)} aria-label={`Remove ${it.filename}`} className="rounded p-1.5 text-muted hover:bg-danger-bg hover:text-danger"><Trash2 className="h-4 w-4" /></button>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {shown.length > 300 && <p className="px-5 py-3 text-sm text-muted">Showing the first 300 of {shown.length} files.</p>}
        </Card>
      </div>
      {preview && <SlicePreview datasetId={d.id} item={preview} onClose={() => setPreview(null)} />}
    </Frame>
  );
}

type ReaderRead = { reader_id: string; reader_name: string; independent: boolean; manufacturer: string; field_strength_t: number; p_siemens: number; p_3t: number };

function SlicePreview({ datasetId, item, onClose }: { datasetId: string; item: Item; onClose: () => void }) {
  const { data, error, loading } = useLoad(() => api<{ readers: ReaderRead[] }>(`/datasets/${datasetId}/items/${item.id}/readers`), [item.id]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={onClose} role="dialog" aria-modal aria-label={`Slice ${item.filename}`}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div><h2 className="text-xl font-bold">{item.filename}</h2><p className="text-sm text-muted">Source slice as the service sees it (128×128 after preprocessing).</p></div>
          <Button kind="secondary" onClick={onClose}>Close</Button>
        </div>
        <div className="grid gap-5 md:grid-cols-[280px_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/v1/datasets/${datasetId}/items/${item.id}/image?size=384`} alt="Source slice" className="mri aspect-square w-full rounded" />
          <div>
            <div className="th mb-2 flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> Scanner readers on the source</div>
            {loading ? <Loading label="Reading" /> : error ? <ErrorNotice error={error} /> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-muted"><th className="py-1">Reader</th><th>Reads</th><th>P(Siemens)</th><th>P(3 T)</th></tr></thead>
                <tbody>
                  {data?.readers.map((r) => (
                    <tr key={r.reader_id} className="border-t border-hair/70">
                      <td className="py-1.5">{r.reader_name}</td>
                      <td>{r.manufacturer} · {r.field_strength_t.toFixed(1)} T</td>
                      <td>{r.p_siemens.toFixed(2)}</td><td>{r.p_3t.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-3 text-xs text-muted">Header: {item.metadata.manufacturer ?? "?"} · {item.metadata.field_strength_t ?? "?"} T · EchoTime {item.metadata.echo_time_ms ?? "?"} ms. Readers were trained on the Duke collection; on other sites their reads are unverified.</p>
            {item.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-muted">{item.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          </div>
        </div>
      </div>
    </div>
  );
}
