"use client";

import { ORIGINAL_PREDICTOR_ID, type Target, type Verdict } from "@/lib/api";
import { Badge, cx } from "./ui";

function labels(target?: Target): [string, string] {
  if (!target) return ["target", "other"];
  const t = Number(target.field_strength_t);
  return [`${t.toFixed(1)} T`, t === 3 ? "1.5 T" : "3.0 T"];
}

/** Original predictor probabilities for the requested field strength before and after editing. */
export function ReaderTable({ verdicts, target, compact }: { verdicts: Verdict[]; target?: Target; compact?: boolean }) {
  const [yes, no] = labels(target);
  const predictor = verdicts.find((verdict) => verdict.reader_id === ORIGINAL_PREDICTOR_ID);
  if (!predictor) return <p className="text-sm text-muted">No predictor score is available.</p>;
  return (
    <div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th className="th py-2 pr-2">Predictor</th>
            <th className="th py-2 pr-2">Original</th>
            <th className="th py-2">Edited</th>
          </tr>
        </thead>
        <tbody>
          {[predictor].map((v) => (
            <tr key={v.reader_id} className="border-t border-hair/70">
              <td className={cx("py-2 pr-2", compact && "text-xs")}>Original predictor</td>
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
        Scores are probabilities for the requested field strength.
      </p>
    </div>
  );
}
