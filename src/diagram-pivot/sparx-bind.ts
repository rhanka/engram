// engram.sparx-bridge/0.1 — binding reuse across one lineage (lot SH1).
// A lineage is the codec with one baseline's section and view. A second
// request of the same lineage reuses bindings from verified prior state.
// Both the offered and merged entries are checked by the spine ledger.
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { Baseline, CodecDiagnostic, CodecState, Refused } from "./port.js";
import { invalid, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { checkLedger } from "./ledger.js";
import type { LedgerEntry } from "./ledger.js";
import { SPARX_DESCRIPTORS } from "./sparx-descriptors.js";
import { openSparxState } from "./sparx-state.js";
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

function carries(baselines: readonly Baseline[], lineage: SparxLineage): boolean {
  const baseline = baselines[0];
  return baselines.length === 1 && baseline?.sectionId === lineage.sectionId && baseline.viewId === lineage.viewId;
}

function foreignId(entry: LedgerEntry): string {
  return typeof entry?.foreignId === "string" ? entry.foreignId : "";
}

// Binds `offered` for `lineage` over verified prior state, if any. Entries
// already bound are reused only when offered byte-identical; entries of the
// lineage not yet bound are created. A prior identifier map (lot SH2) is
// carried through unchanged, never dropped. The result body seals through
// sealSparxState; nothing here writes a shipped artefact.
export function bindSparxBindings(
  prior: CodecState | undefined,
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
  const descriptor = SPARX_DESCRIPTORS.find(({ id }) => id === lineage.codec);
  if (!descriptor) return refuse([invalid("lineage.codec", "lineage.codec is oef or xmi")]);
  if (!carries(baselines, lineage)) {
    return refuse([invalid("baselines", `expected one baseline for lineage ${lineage.sectionId}/${lineage.viewId}`)]);
  }
  const opened = prior === undefined ? undefined : openSparxState(prior, { codec: lineage.codec, version: descriptor.version });
  if (opened?.status === "refused") return opened;
  if (opened && !carries(opened.body.baselines, lineage)) {
    return refuse([conflict(`the prior state holds no baseline for lineage ${lineage.sectionId}/${lineage.viewId}`)]);
  }
  const incoming = checkLedger([...offered].sort((a, b) => compareCodePoints(foreignId(a), foreignId(b))), "bindings");
  if (incoming.status !== "ok") return refuse(incoming.diagnostics);
  for (const entry of incoming.entries) {
    if (entry.viewId !== lineage.viewId) diagnostics.push(conflict(`binding ${entry.foreignId} belongs to another lineage`));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  const merged = new Map((opened?.body.bindings ?? []).map((e) => [e.foreignId, e]));
  let created = 0;
  let reused = 0;
  for (const entry of incoming.entries) {
    const previous = merged.get(entry.foreignId);
    if (previous === undefined) {
      merged.set(entry.foreignId, entry);
      created += 1;
    } else if (sameEntry(previous, entry)) reused += 1;
    else diagnostics.push(conflict(`binding ${entry.foreignId} differs from the entry sealed for this lineage`));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  const entries = [...merged.values()].sort((a, b) => compareCodePoints(a.foreignId, b.foreignId));
  const checked = checkLedger(entries, "bindings");
  if (checked.status !== "ok") return refuse(checked.diagnostics);
  const body: SparxStateBody = {
    format: CODEC_STATE_FORMAT,
    keys: [],
    recordBindings: opened?.body.recordBindings ?? {},
    bindings: checked.entries,
    baselines: Object.freeze(baselines.map((b) => Object.freeze({ ...b }))),
  };
  return { status: "ok", body: Object.freeze(body), created, reused };
}
