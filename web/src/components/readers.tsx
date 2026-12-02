"use client";

import type { Target, Verdict } from "@/lib/api";
import { Badge, cx } from "./ui";

function labels(target?: Target): [string, string] {
  if (!target) return ["target", "other"];
  if ("manufacturer" in target) return [target.manufacturer, target.manufacturer === "GE" ? "Siemens" : "GE"];
  const t = Number(target.field_strength_t);
  return [`${t.toFixed(1)} T`, t === 3 ? "1.5 T" : "3.0 T"];
}

/** Scanner readers before and after the edit. Scores are each reader's probability of the requested target. */
export function ReaderTable({ verdicts, target, compact }: { verdicts: Verdict[]; target?: Target; compact?: boolean }) {
  const [yes, no] = labels(target);
  const indep = verdicts.filter((v) => v.independent);
  const agree = indep.filter((v) => v.agrees).length;
  return (
    <div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th className="th py-2 pr-2">Reader</th>
            <th className="th py-2 pr-2">Original</th>
            <th className="th py-2">Edited</th>
          </tr>
        </thead>
        <tbody>
          {verdicts.map((v) => (
            <tr key={v.reader_id} className="border-t border-hair/70">
              <td className={cx("py-2 pr-2", compact && "text-xs")}>{v.reader_name}{!v.independent && <span className="block text-xs text-muted">original predictor</span>}</td>
              <td className="py-2 pr-2">
                <span className="font-medium">{v.source_score >= 0.5 ? yes : no}</span>
                <span className="block text-xs text-muted">P({yes}) {v.source_score.toFixed(2)}</span>
              </td>
              <td className="py-2">
                <Badge tone={v.agrees ? "ok" : "pending"}>{v.agrees ? yes : no}</Badge>
                <span className="block text-xs text-muted">P({yes}) {v.edited_score.toFixed(2)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">
        {agree} of {indep.length} independent readers see the requested setting in the edit. Readers can disagree on the same slice; their verdicts describe the scanner setting only, not lesion or anatomy preservation.
      </p>
    </div>
  );
}
