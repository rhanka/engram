import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type { WorkCentreRow } from "./plan-types.js";

/** §3.3 WorkCentre: `parentWorkCentreId` must resolve and the hierarchy must be acyclic (mfg-bom-cycle). */
export function checkWorkCentres(workCentres: readonly WorkCentreRow[]): MfgDiagnostic[] {
  const byId = new Map(workCentres.map(w => [w.id, w]));
  const out: MfgDiagnostic[] = [];
  workCentres.forEach((w, i) => {
    const ref = `WorkCentre[${i}]`;
    if (w.parentWorkCentreId === null) return;
    if (!byId.has(w.parentWorkCentreId)) {
      out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
      return;
    }
    const seen = new Set<string>([w.id]);
    let cur: string | null = w.parentWorkCentreId;
    while (cur !== null && byId.has(cur)) {
      if (seen.has(cur)) {
        // Flag only real cycle members: a tail leading into a cycle terminates the walk
        // without being flagged itself (mirrors structure-rules.ts checkBomAcyclicity).
        if (cur === w.id) out.push(issue("error", "mfg-bom-cycle", "nodes", ref));
        break;
      }
      seen.add(cur);
      cur = byId.get(cur)!.parentWorkCentreId;
    }
  });
  return sortDiagnostics(out);
}
