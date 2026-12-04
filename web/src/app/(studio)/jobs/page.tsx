"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Activity } from "lucide-react";
import Link from "next/link";
import { allPages, isFieldStrengthJob, type Dataset, type Job, useLoad, fmtTime, ACTIVE } from "@/lib/api";
import { Badge, Card, Empty, ErrorNotice, Frame, LinkButton, Loading, PageHeader, Progress, StatusBadge, Table, Td, Th, inputCls } from "@/components/ui";

const STATUSES = ["", "queued", "running", "cancelling", "succeeded", "partial", "failed", "cancelled"];

function JobsInner() {
  const params = useSearchParams();
  const [dataset, setDataset] = useState(params.get("dataset") ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const { data, error, loading, refresh } = useLoad(async () => {
    const q = new URLSearchParams({ ...(dataset ? { dataset_id: dataset } : {}), ...(status ? { status } : {}) });
    const [jobs, datasets] = await Promise.all([allPages<Job>(`/jobs?${q}`), allPages<Dataset>("/datasets")]);
    return { jobs: jobs.filter(isFieldStrengthJob), datasets };
  }, [dataset, status], (d) => (d?.jobs.some((j) => ACTIVE.includes(j.status)) ? 3000 : null));

  return (
    <Frame crumbs={[{ label: "Jobs" }]}>
      <PageHeader title="Jobs" subtitle="Saved, active and finished runs. Open a run to track it, or go straight to review when it is done." />
      <div className="mb-4 flex flex-wrap gap-3 rounded-lg border border-hair bg-surface p-4">
        <label className="w-full sm:w-72"><span className="mb-1.5 block text-sm font-semibold">Dataset</span>
          <select className={inputCls} value={dataset} onChange={(e) => setDataset(e.target.value)}>
            <option value="">All datasets</option>
            {data?.datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></label>
        <label className="w-full sm:w-52"><span className="mb-1.5 block text-sm font-semibold">Status</span>
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{s ? s[0].toUpperCase() + s.slice(1) : "Any status"}</option>)}
          </select></label>
      </div>
      <Card pad={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-4"><ErrorNotice error={error} onRetry={refresh} /></div> :
          !data?.jobs.length ? (
            <Empty icon={<Activity className="h-5 w-5" />} title={dataset || status ? "No jobs match these filters" : "No jobs yet"} action={<LinkButton href="/datasets">Choose a dataset</LinkButton>}>
              Build a recipe on a validated dataset, preview a slice, then queue a batch.
            </Empty>
          ) : (
            <Table>
              <thead><tr><Th>Job</Th><Th>Dataset</Th><Th>Change</Th><Th>Progress</Th><Th>Status</Th><Th>Started</Th><Th>Open</Th></tr></thead>
              <tbody>
                {data.jobs.map((j) => {
                  const c = j.counts;
                  const pct = c.total ? (c.done / c.total) * 100 : 0;
                  return (
                    <tr key={j.id}>
                      <Td>
                        <div className="font-mono text-xs">{j.id}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge>{j.mode}</Badge>
                          {j.replay && <Badge tone="pending">replay</Badge>}
                          {j.retry_of && <Badge tone="info">retry</Badge>}
                          {j.client && j.client !== "web" && <Badge tone="info">{j.client}</Badge>}
                        </div>
                      </Td>
                      <Td className="max-w-[200px] truncate">{j.dataset_name}</Td>
                      <Td>{j.configuration?.recipe === "harmonise" ? "One target" : "Add copies"} → {j.target_label}</Td>
                      <Td className="min-w-[140px]">
                        <Progress value={pct} live={ACTIVE.includes(j.status)} />
                        <div className="mt-1 text-xs text-muted">{c.edited} edited · {c.passed_through} kept · {c.skipped} skipped{c.failed ? ` · ${c.failed} failed` : ""}</div>
                      </Td>
                      <Td><StatusBadge status={j.status} /></Td>
                      <Td className="text-muted">{fmtTime(j.created_at)}</Td>
                      <Td>
                        <Link href={ACTIVE.includes(j.status) ? `/jobs/${j.id}` : `/jobs/${j.id}/review`} className="font-semibold text-accent hover:underline">
                          {ACTIVE.includes(j.status) ? "Track" : "Review"}
                        </Link>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
      </Card>
    </Frame>
  );
}

export default function JobsPage() {
  return <Suspense><JobsInner /></Suspense>;
}
