"use client";

import { useState } from "react";
import { Copy, Check, Download, Server, BookOpen, Box } from "lucide-react";
import { api, useLoad } from "@/lib/api";
import { Badge, Button, Card, Frame, Notice, PageHeader, Tabs } from "@/components/ui";

type Caps = {
  api_version: string; model_version: string; preset_ids: string[]; input_formats: string[]; manufacturers: string[];
  field_strengths_t: number[]; editable_axes: string[]; workspace: string; scope: string;
  limits: Record<string, number | boolean>;
};

const ROUTES = [
  ["GET", "/v1/capabilities"], ["POST", "/v1/datasets"], ["POST", "/v1/datasets/{id}/items"], ["POST", "/v1/datasets/{id}/validations"],
  ["POST", "/v1/datasets/{id}/plans"], ["POST", "/v1/jobs"], ["GET", "/v1/jobs/{job_id}"], ["POST", "/v1/jobs/{job_id}/exports"],
];

export default function IntegrationsPage() {
  const [tab, setTab] = useState<"python" | "cli" | "http" | "slicer">("python");
  const [copied, setCopied] = useState(false);
  const origin = process.env.NEXT_PUBLIC_MRIONE_PUBLIC_URL ?? "https://mri-one.namankundra.com";
  const { data: caps } = useLoad(() => api<Caps>("/capabilities"), []);

  const code = {
    python: `# pip install "${origin}/downloads/mrione_client-1.0.0-py3-none-any.whl"
# export MRIONE_URL=${origin}  MRIONE_TOKEN=<workspace token>
from mrione_client import Client

mr = Client.from_env()
ds = mr.create_dataset(name="Breast MRI training")
mr.add_files(ds.id, "./training-scans", csv="scans.csv")
check = mr.validate(ds.id)
plan = mr.plan(ds.id, validation_id=check.id,
               recipe="augment", target={"field_strength_t": 3.0})
preview = mr.start_job(plan.id, mode="preview")   # one slice first
mr.wait_for_job(preview.id)
job = mr.start_job(plan.id, mode="batch")
mr.wait_for_job(job.id)
mr.export(job.id, "./mri-one-dataset.zip")`,
    cli: `export MRIONE_URL=${origin}
export MRIONE_TOKEN=<workspace token>

mrione capabilities
mrione dataset create --name "Breast MRI training"
mrione dataset upload DATASET ./training-scans --csv scans.csv
mrione dataset validate DATASET
mrione plan create DATASET --validation VALIDATION \\
  --recipe augment --field-strength 3.0
mrione job start PLAN --mode batch
mrione job wait JOB
mrione export JOB --out mri-one-dataset.zip`,
    http: `TOKEN=<workspace token>; API=${origin}
curl -s -H "Authorization: Bearer $TOKEN" $API/v1/capabilities
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
     -d '{"name":"Breast MRI training"}' $API/v1/datasets
curl -s -X POST -H "Authorization: Bearer $TOKEN" \\
     -F file=@slice_001.dcm -F 'metadata_json={"patient_key":"P001","split":"train"}' \\
     $API/v1/datasets/$DATASET/items
curl -s -X POST -H "Authorization: Bearer $TOKEN" $API/v1/datasets/$DATASET/validations
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
     -d '{"validation_id":"'$VALIDATION'","recipe":"augment","target":{"field_strength_t":3.0}}' \\
     $API/v1/datasets/$DATASET/plans
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
     -H "Idempotency-Key: run-1" -d '{"plan_id":"'$PLAN'","mode":"batch"}' $API/v1/jobs`,
    slicer: `# 3D Slicer: Developer Tools > Extension Wizard > Add module from path
#   point it at integrations/slicer/MRIone (download below)
# In the MRI-one panel:
#   1. Service URL ${origin} and workspace token
#   2. Pick a scalar volume and slice, or a de-identified DICOM file
#   3. Enter scanner details (read from DICOM when present), choose the target
#   4. "Send preview job": the panel shows the job ID, then both images
# Open the same job here: /jobs/<job id> (connect the same token workspace)`,
  }[tab];

  return (
    <Frame crumbs={[{ label: "Integrations" }]}>
      <PageHeader title="Integrations" subtitle="Use one service from the web app, a notebook, a terminal or 3D Slicer. Every client gets the same plan, job and record."
        actions={<Badge tone="ok">API {caps?.api_version ?? "…"}</Badge>} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,.8fr)]">
        <Card pad={false} title="Quickstart" subtitle="Python and the CLI need a workspace token. Ask the team for one; the web app's public workspace is separate."
          actions={<Button kind="secondary" onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }} icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}>{copied ? "Copied" : "Copy example"}</Button>}>
          <div className="border-t border-hair p-5">
            <Tabs label="Quickstart client" value={tab} onChange={setTab} options={[{ value: "python", label: "Python" }, { value: "cli", label: "CLI" }, { value: "http", label: "HTTP" }, { value: "slicer", label: "3D Slicer" }]} />
            <div className="mt-4 min-w-0 overflow-hidden rounded-lg bg-deep text-white">
              <p className="border-b border-white/15 px-4 py-3 text-xs font-semibold text-soft">{({ python: "Python", cli: "Terminal", http: "HTTP", slicer: "3D Slicer" })[tab]}</p>
              <pre tabIndex={0} aria-label="Quickstart code" className="overflow-x-auto px-4 py-5 text-[13px] leading-relaxed"><code>{code}</code></pre>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <a href="/downloads/mrione_client-1.0.0-py3-none-any.whl" className="inline-flex items-center gap-2 rounded-md border border-hair px-3 py-2 text-sm font-semibold hover:border-muted"><Box className="h-4 w-4" /> Python client + CLI (.whl)</a>
              <a href="/downloads/mri-one-quickstart.ipynb" className="inline-flex items-center gap-2 rounded-md border border-hair px-3 py-2 text-sm font-semibold hover:border-muted"><BookOpen className="h-4 w-4" /> Sample notebook</a>
              <a href="/downloads/MRIone-slicer-module.zip" className="inline-flex items-center gap-2 rounded-md border border-hair px-3 py-2 text-sm font-semibold hover:border-muted"><Download className="h-4 w-4" /> 3D Slicer module</a>
            </div>
          </div>
        </Card>
        <div className="space-y-5">
          <Card title="Explore the API">
            <ul className="divide-y divide-hair font-mono text-xs">
              {ROUTES.map(([m, p]) => <li key={p + m} className="flex gap-2 py-2"><span className="shrink-0 font-semibold text-accent">{m}</span><span className="min-w-0 break-all">{p}</span></li>)}
            </ul>
            <p className="mt-3 text-sm text-muted">The OpenAPI contract lists every route, schema and typed error. Reusing an Idempotency-Key with the same body returns the same response.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href="/openapi.json" download="mri-one-openapi.json" className="inline-flex min-h-[39px] items-center gap-2 rounded-md border border-hair px-4 text-sm font-semibold hover:border-muted"><Download className="h-4 w-4" /> OpenAPI contract</a>
              <a href="/docs" target="_blank" rel="noreferrer" className="inline-flex min-h-[39px] items-center gap-2 rounded-md border border-hair px-4 text-sm font-semibold hover:border-muted">Interactive reference</a>
            </div>
          </Card>
          {caps && (
            <Card title="What this service supports">
              <dl className="grid grid-cols-[minmax(0,.8fr)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm [&_dd]:break-words">
                <dt className="text-muted">Inputs</dt><dd>{caps.input_formats.join(", ")}</dd>
                <dt className="text-muted">Scanners</dt><dd>{caps.manufacturers.join(", ")} · {caps.field_strengths_t.map((f) => `${f.toFixed(1)} T`).join(", ")}</dd>
                <dt className="text-muted">Edits</dt><dd>{caps.editable_axes.map((a) => (a === "field_strength_t" ? "field strength" : a)).join(", ")}</dd>
                <dt className="text-muted">Presets</dt><dd>{caps.preset_ids.join(", ")}</dd>
                <dt className="text-muted">Live edits / job</dt><dd>{String(caps.limits.max_live_edits_per_job)}{caps.limits.gpu_worker ? " (GPU worker on)" : " (server CPU)"}</dd>
                <dt className="text-muted">Model</dt><dd className="break-all font-mono text-xs">{caps.model_version}</dd>
              </dl>
              <p className="mt-3 text-xs text-muted">{caps.scope}</p>
            </Card>
          )}
          <Notice tone="ok" title="Runs where your data lives" icon={<Server className="h-4 w-4" />}>
            The service is one FastAPI process, a worker and a folder. A lab can run it on its own machine or inside a hospital research network with its own token and storage.
          </Notice>
        </div>
      </div>
    </Frame>
  );
}
