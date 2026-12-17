import { CHANGE_LIST_FORMAT } from "../codes.js";
import { diff } from "../diff.js";
import { localKey } from "../diff-repeats.js";
import { compareCodePoints, sortDiagnostics } from "../order.js";
import type { Change } from "../port-change.js";
import type { Pptx } from "./contracts.js";
import { checkPrior } from "./prior.js";

export function touchesQuarantine(change: Change, blocked: ReadonlySet<string>): boolean {
  if (blocked.has(change.key)) return true;
  const touches = (key: string | null) => key !== null && blocked.has(key);
  switch (change.kind) {
    case "duplicate": return blocked.has(change.of) || blocked.has(localKey(change.foreignId));
    case "added": return touches(change.parent);
    case "detached": return blocked.has(change.before);
    case "reconnected":
    case "reparented": return touches(change.before) || touches(change.after);
    case "renamed":
    case "moved":
    case "restyled":
    case "deleted":
    case "unsupported": return false;
  }
}

export const changes: Pptx["changes"] = (read, prior) => {
  const failure = prior === undefined ? undefined : checkPrior(read, prior);
  if (read.status !== "ok" || failure) {
    const diagnostics = read.status === "ok" ? [] : read.diagnostics;
    return {
      status: read.status === "refused" || failure?.status === "refused" ? "refused" : "unverified",
      diagnostics: sortDiagnostics([...diagnostics, ...failure?.diagnostics ?? []]), changeList: null,
    };
  }

  const sections = [...read.sections].sort((a, b) => compareCodePoints(a.section.sectionId, b.section.sectionId));
  const blocked = new Set(sections.flatMap(s => s.quarantined));
  const diagnostics = sections.flatMap(s => s.diagnostics);
  const accepted: Change[] = [];
  let status: "refused" | "unverified" | undefined;
  for (const { section, observation } of sections) {
    const result = diff({ codec: "pptx", observation, sections: [section] });
    for (const diagnostic of result.diagnostics) diagnostics.push(diagnostic);
    if (!result.changeList) {
      if (status !== "refused") status = result.status;
      continue;
    }
    // Even excluded objects can produce P5 deletions against the complete compact ledger.
    for (const change of result.changeList.changes) {
      if (!touchesQuarantine(change, blocked)) accepted.push(change);
    }
  }
  if (status) return { status, changeList: null, diagnostics: sortDiagnostics(diagnostics) };
  const conflict = diagnostics.some(d => d.code === "codec-carrier-conflict");
  return {
    status: accepted.length || conflict ? "changed" : "clean",
    changeList: {
      format: CHANGE_LIST_FORMAT, codec: "pptx", baselines: sections.map(s => s.original), changes: accepted,
    },
    diagnostics: sortDiagnostics(diagnostics),
  };
};
