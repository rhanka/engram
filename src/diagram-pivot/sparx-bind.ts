// engram.sparx-bridge/0.1 — binding reuse across one lineage (lot SH1).
// A lineage is the codec with one baseline's section and view. A second
// request of the same lineage reuses the bindings sealed in the prior state
// and creates none for the entries it offers again; a binding naming another
// view, or offered against a prior state holding no baseline for the
// lineage, is refused as codec-binding-conflict. The merged ledger is
// rechecked by the spine ledger on every bind.
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { Baseline, CodecDiagnostic, Refused } from "./port.js";
import { invalid, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { checkLedger } from "./ledger.js";
import type { LedgerEntry } from "./ledger.js";
import type { SparxStateBody } from "./sparx-state.js";

export interface SparxLineage {
  readonly codec: string;
  readonly sectionId: string;
  readonly viewId: string;
}

export type SparxBindResult =
  | { readonly status: "ok"; readonly body: SparxStateBody; readonly created: number; readonly reused: number }
  | Refused;

// The lineage a baseline seals, under its codec.
export function sparxLineageOf(codec: string, baseline: Baseline): SparxLineage {
  return Object.freeze({ codec, sectionId: baseline.sectionId, viewId: baseline.viewId });
}

function conflict(message: string): CodecDiagnostic {
  return { kind: "unverified", code: "codec-binding-conflict", message, path: "bindings" };
}

function sameEntry(left: LedgerEntry, right: LedgerEntry): boolean {
  return left.foreignId === right.foreignId && left.key === right.key && left.viewId === right.viewId
    && left.recordRef === right.recordRef && left.n === right.n && left.retired === right.retired;
}

function carries(body: SparxStateBody, lineage: SparxLineage): boolean {
  return body.baselines.some((b) => b.sectionId === lineage.sectionId && b.viewId === lineage.viewId);
}

// Binds `offered` for `lineage` over the prior sparx body, if any. Entries
// already bound are reused only when offered byte-identical; entries of the
// lineage not yet bound are created. The result body seals through
// sealSparxState; nothing here writes a shipped artefact.
export function bindSparxBindings(
  prior: SparxStateBody | undefined,
  lineage: SparxLineage,
  offered: readonly LedgerEntry[],
  baselines: readonly Baseline[],
): SparxBindResult {
  const diagnostics: CodecDiagnostic[] = [];
  for (const field of ["codec", "sectionId", "viewId"] as const) {
    if (typeof lineage?.[field] !== "string" || lineage[field].trim().length === 0) {
      diagnostics.push(invalid(`lineage.${field}`, `${field} is a non-empty string`));
    }
  }
  if (!Array.isArray(offered)) diagnostics.push(invalid("bindings", "bindings is an array of entries"));
  if (!Array.isArray(baselines)) diagnostics.push(invalid("baselines", "baselines is an array"));
  if (diagnostics.length > 0) return refuse(diagnostics);
  if (!baselines.some((b) => b.sectionId === lineage.sectionId && b.viewId === lineage.viewId)) {
    diagnostics.push(invalid("baselines", `no baseline carries lineage ${lineage.sectionId}/${lineage.viewId}`));
  }
  if (prior !== undefined && !carries(prior, lineage)) {
    diagnostics.push(conflict(`the prior state holds no baseline for lineage ${lineage.sectionId}/${lineage.viewId}`));
  }
  for (const entry of offered) {
    if (entry.viewId !== lineage.viewId) diagnostics.push(conflict(`binding ${entry.foreignId} belongs to another lineage`));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  const priorById = new Map((prior?.bindings ?? []).map((e) => [e.foreignId, e]));
  let created = 0;
  let reused = 0;
  for (const entry of offered) {
    const previous = priorById.get(entry.foreignId);
    if (previous === undefined) created += 1;
    else if (sameEntry(previous, entry)) reused += 1;
    else diagnostics.push(conflict(`binding ${entry.foreignId} differs from the entry sealed for this lineage`));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  const merged = new Map(priorById);
  for (const entry of offered) merged.set(entry.foreignId, entry);
  const entries = [...merged.values()].sort((a, b) => compareCodePoints(a.foreignId, b.foreignId));
  const checked = checkLedger(entries, "bindings");
  if (checked.status !== "ok") return refuse(checked.diagnostics);
  const body: SparxStateBody = {
    format: CODEC_STATE_FORMAT,
    keys: [],
    recordBindings: {},
    bindings: checked.entries,
    baselines: Object.freeze(baselines.map((b) => Object.freeze({ ...b }))),
  };
  return { status: "ok", body: Object.freeze(body), created, reused };
}
