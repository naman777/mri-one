"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Meta = {
  sequence?: string;
  manufacturer?: string;
  field_strength_t?: number;
  echo_time_ms?: number;
  patient_key?: string;
  split?: string;
};

export type Dataset = {
  id: string;
  name: string;
  revision: number;
  created_at: string;
  updated_at: string;
  item_count: number;
  patient_count: number;
  sample: boolean;
  description?: string | null;
  latest_validation_id: string | null;
  validation_current: boolean;
};

export type Item = {
  id: string;
  sha256: string;
  filename: string;
  metadata: Meta;
  eligibility: string;
  reason_codes: string[];
  notes: string[];
  created_at: string;
};

export type Group = { manufacturer: string; field_strength_t: number; patient_count: number; slice_count: number };

export type Validation = {
  id: string;
  dataset_id: string;
  dataset_revision: number;
  created_at: string;
  groups: Group[];
  issues: { item_id: string; filename: string; eligibility: string; reason: string }[];
  missing_patient_keys: number;
  eligible_count: number;
  total_count: number;
  patient_count: number;
  eligible_patient_count: number;
  eligibility_counts: Record<string, number>;
  splits: Record<string, { patient_count: number; slice_count: number }>;
};

export type Target = { field_strength_t: number } | { manufacturer: string };

export type Plan = {
  id: string;
  dataset_id: string;
  dataset_revision: number;
  validation_id: string;
  configuration: { recipe: string; target: Target; preset_id: string; seed: number; max_edits: number | null };
  model_version: string;
  sample_item_id: string | null;
  counts: Record<string, number>;
  issue_counts: Record<string, number>;
  created_at: string;
  target_label: string;
};

export type Job = {
  id: string;
  plan_id: string;
  dataset_id: string;
  dataset_name: string | null;
  mode: "preview" | "batch";
  status: "queued" | "running" | "cancelling" | "succeeded" | "partial" | "failed" | "cancelled";
  counts: Record<string, number>;
  model_version: string;
  replay: boolean;
  retry_of: string | null;
  backend: string;
  cancel_requested: boolean;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  elapsed_s: number | null;
  error: string | null;
  client: string | null;
  configuration: Plan["configuration"] | null;
  target_label: string | null;
};

export type Verdict = {
  reader_id: string;
  reader_name: string;
  independent: boolean;
  source_score: number;
  edited_score: number;
  agrees: boolean;
};

export type JobItem = {
  id: string;
  source_item_id: string;
  filename: string;
  status: string;
  synthetic: boolean;
  seed: number | null;
  source: Meta;
  requested_target: Target;
  reader_verdicts: Verdict[];
  artefacts: string[];
  reason: string | null;
  metrics: { ssim: number; mean_abs_change: number; independent_readers_agreeing: number; independent_readers_total: number } | null;
  replay: boolean;
  elapsed_s: number | null;
};

export type Export = {
  id: string;
  job_id: string;
  status: "queued" | "building" | "ready" | "failed";
  byte_count: number | null;
  sha256: string | null;
  error: string | null;
  created_at: string;
  options: { include_previews: boolean; allow_partial: boolean };
};

export type Page<T> = { items: T[]; next_cursor?: string };

export class ApiError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const API = "/api/v1";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const r = await fetch(`${API}${path}`, { ...init, headers, cache: "no-store" });
  if (r.status === 204) return undefined as T;
  const text = await r.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { message: text };
  }
  if (!r.ok) {
    throw new ApiError(r.status, String(body.code ?? "error"), String(body.message ?? `Request failed (${r.status})`),
      (body.details as Record<string, unknown>) ?? {});
  }
  return body as T;
}

export async function allPages<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  const sep = path.includes("?") ? "&" : "?";
  for (let i = 0; i < 50; i++) {
    const page = await api<Page<T>>(`${path}${sep}limit=500${cursor ? `&cursor=${cursor}` : ""}`);
    out.push(...page.items);
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return out;
}

/** Load data, refresh on demand, and optionally poll while `pollMs(data)` returns a number. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], pollMs?: (d: T | undefined) => number | null) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  const pollRef = useRef(pollMs);
  useEffect(() => {
    loadRef.current = load;
    pollRef.current = pollMs;
  });
  const refresh = useCallback(async () => {
    try {
      const d = await loadRef.current();
      setData(d);
      setError(null);
      return d;
    } catch (e) {
      setError(e as Error);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const d = await refresh();
      const next = pollRef.current?.(d ?? undefined);
      if (!stop && next) timer = setTimeout(tick, next);
    };
    tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading, refresh, setData };
}

export const ACTIVE = ["queued", "running", "cancelling"];

export function fmtTarget(t?: Target | null): string {
  if (!t) return "";
  if ("manufacturer" in t) return t.manufacturer;
  return `${Number(t.field_strength_t).toFixed(1)} T`;
}

export function fmtSource(m?: Meta): string {
  if (!m) return "";
  const parts = [m.manufacturer, m.field_strength_t != null ? `${Number(m.field_strength_t).toFixed(1)} T` : undefined];
  return parts.filter(Boolean).join(" · ");
}

export function fmtBytes(n?: number | null): string {
  if (!n) return "";
  if (n > 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  return `${Math.round(n / 1e3)} kB`;
}

export function fmtTime(s?: string | null): string {
  if (!s) return "";
  const d = new Date(s);
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function fmtDuration(sec?: number | null): string {
  if (sec == null) return "";
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.floor(sec / 60);
  return `${m} min ${Math.round(sec - m * 60)} s`;
}

export function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
}

export const REASON_TEXT: Record<string, string> = {
  missing_manufacturer: "Manufacturer is missing",
  missing_field_strength: "Field strength is missing",
  missing_echo_time: "EchoTime is missing",
  missing_sequence: "Sequence is missing",
  manufacturer_unsupported: "Manufacturer is not GE or Siemens",
  field_strength_unsupported: "Field strength is not 1.5 T or 3.0 T",
  sequence_unsupported: "Sequence is not axial T1 (ax t1)",
  echo_time_invalid: "EchoTime is not a positive number",
  patient_in_multiple_splits: "Same patient appears in more than one split",
  already_matches_target: "Already at the requested setting",
  held_out_split: "Validation or test split: kept as an original only",
  edit_cap: "Over the edit limit for this recipe",
  cancelled_by_request: "Cancelled on request",
  cancelled_before_start: "Cancelled before it started",
  worker_error: "The worker stopped with an error",
};

export function reasonText(r?: string | null): string {
  if (!r) return "";
  if (r.startsWith("duplicate_of:")) return `Same file as ${r.slice(13)}`;
  if (r.startsWith("edit_failed")) return `Edit failed (${r.split(":")[1]?.trim() ?? "error"})`;
  const [head, rest] = r.split(": ");
  if (rest) return `${head.replace("_", " ")}: ${rest.split(", ").map((x) => REASON_TEXT[x] ?? x).join("; ")}`;
  return REASON_TEXT[r] ?? r.replaceAll("_", " ");
}
