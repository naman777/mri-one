"""mrione: command-line client for the MRI-one research service.

Reads MRIONE_URL and MRIONE_TOKEN from the environment (or --url / --token).
Prints JSON for every command, so output can be piped to jq.
"""
from __future__ import annotations

import argparse
import json
import sys

from .client import Client, MRIoneError


def _print(x):
    print(json.dumps(x, indent=2, default=str))


def _target(a):
    if a.field_strength is not None:
        return {"field_strength_t": a.field_strength}
    if a.manufacturer:
        return {"manufacturer": a.manufacturer}
    raise SystemExit("Choose --field-strength 1.5|3.0 or --manufacturer GE|Siemens")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="mrione", description="MRI-one research service client")
    p.add_argument("--url", help="service URL (default: $MRIONE_URL)")
    p.add_argument("--token", help="workspace token (default: $MRIONE_TOKEN)")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("capabilities", help="supported inputs, presets, scanners and limits")
    sub.add_parser("ready", help="service readiness")

    ds = sub.add_parser("dataset", help="datasets").add_subparsers(dest="sub", required=True)
    c = ds.add_parser("create"); c.add_argument("--name", required=True)
    ds.add_parser("list")
    s = ds.add_parser("show"); s.add_argument("dataset")
    u = ds.add_parser("upload", help="upload a folder or files")
    u.add_argument("dataset"); u.add_argument("paths", nargs="+"); u.add_argument("--csv")
    v = ds.add_parser("validate"); v.add_argument("dataset")
    i = ds.add_parser("items"); i.add_argument("dataset"); i.add_argument("--eligibility")
    d = ds.add_parser("delete"); d.add_argument("dataset"); d.add_argument("--yes", action="store_true")

    pl = sub.add_parser("plan", help="plans").add_subparsers(dest="sub", required=True)
    pc = pl.add_parser("create")
    pc.add_argument("dataset"); pc.add_argument("--validation", required=True)
    pc.add_argument("--recipe", choices=["augment", "harmonise"], default="augment")
    pc.add_argument("--field-strength", type=float, choices=[1.5, 3.0])
    pc.add_argument("--manufacturer", choices=["GE", "Siemens"])
    pc.add_argument("--max-edits", type=int); pc.add_argument("--seed", type=int, default=42)
    ps = pl.add_parser("show"); ps.add_argument("plan")
    pi = pl.add_parser("items"); pi.add_argument("plan"); pi.add_argument("--action")

    jb = sub.add_parser("job", help="jobs").add_subparsers(dest="sub", required=True)
    js = jb.add_parser("start"); js.add_argument("plan"); js.add_argument("--mode", choices=["preview", "batch"], default="batch")
    js.add_argument("--item"); js.add_argument("--key", help="idempotency key")
    jw = jb.add_parser("wait"); jw.add_argument("job"); jw.add_argument("--timeout", type=float)
    jsh = jb.add_parser("show"); jsh.add_argument("job")
    jl = jb.add_parser("list"); jl.add_argument("--dataset"); jl.add_argument("--status")
    ji = jb.add_parser("items"); ji.add_argument("job"); ji.add_argument("--status")
    jc = jb.add_parser("cancel"); jc.add_argument("job")
    jr = jb.add_parser("retry"); jr.add_argument("job")

    ex = sub.add_parser("export", help="build and download a job export")
    ex.add_argument("job"); ex.add_argument("--out", required=True)
    ex.add_argument("--no-previews", action="store_true"); ex.add_argument("--allow-partial", action="store_true")
    return p


def main(argv=None) -> int:
    a = build_parser().parse_args(argv)
    try:
        if a.url or a.token:
            import os
            mr = Client(a.url or os.environ.get("MRIONE_URL", "http://127.0.0.1:8300"),
                        a.token or os.environ.get("MRIONE_TOKEN", ""), client_name="cli")
        else:
            mr = Client.from_env(client_name="cli")
        if a.cmd == "capabilities":
            _print(mr.capabilities())
        elif a.cmd == "ready":
            _print(mr.ready())
        elif a.cmd == "dataset":
            if a.sub == "create":
                _print(mr.create_dataset(a.name))
            elif a.sub == "list":
                _print(mr.datasets())
            elif a.sub == "show":
                _print(mr.dataset(a.dataset))
            elif a.sub == "upload":
                res = None
                for path in a.paths:
                    r = mr.add_files(a.dataset, path, csv=a.csv)
                    res = r if res is None else {"added": res["added"] + r["added"], "failed": res["failed"] + r["failed"]}
                _print({"added": len(res["added"]), "failed": res["failed"]})
            elif a.sub == "validate":
                _print(mr.validate(a.dataset))
            elif a.sub == "items":
                _print(mr.items(a.dataset, a.eligibility))
            elif a.sub == "delete":
                if not a.yes:
                    raise SystemExit("Deleting removes the dataset, its jobs and exports. Re-run with --yes.")
                mr.delete_dataset(a.dataset)
                _print({"deleted": a.dataset})
        elif a.cmd == "plan":
            if a.sub == "create":
                _print(mr.plan(a.dataset, a.validation, a.recipe, _target(a), seed=a.seed, max_edits=a.max_edits))
            elif a.sub == "show":
                _print(mr.get_plan(a.plan))
            elif a.sub == "items":
                _print(mr.plan_items(a.plan, a.action))
        elif a.cmd == "job":
            if a.sub == "start":
                _print(mr.start_job(a.plan, a.mode, a.item, a.key))
            elif a.sub == "wait":
                _print(mr.wait_for_job(a.job, timeout=a.timeout))
            elif a.sub == "show":
                _print(mr.job(a.job))
            elif a.sub == "list":
                _print(mr.jobs(a.dataset, a.status))
            elif a.sub == "items":
                _print(mr.job_items(a.job, a.status))
            elif a.sub == "cancel":
                _print(mr.cancel(a.job))
            elif a.sub == "retry":
                _print(mr.retry(a.job))
        elif a.cmd == "export":
            out = mr.export(a.job, a.out, include_previews=not a.no_previews, allow_partial=a.allow_partial)
            _print({"saved": str(out)})
        return 0
    except MRIoneError as e:
        print(json.dumps({"code": e.code, "message": e.message, "details": e.details, "trace_id": e.trace_id}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
