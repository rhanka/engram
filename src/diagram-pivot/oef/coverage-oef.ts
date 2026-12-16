// engram.sparx-bridge/0.1 — OEF ontology coverage R01-R28 (lot O5, plan §3.3).
// Reuses the closed ONTOLOGY_ROWS table and SH1 validateSparxCoverage without
// paraphrasing rows. Claimed rows carry a named witness under
// tests/diagram-pivot/fixtures/oef/coverage/rNN/ and pass round-trip semantic
// verification; every other row stays unclaimed. Pure: callers supply witness
// bytes; this module performs no I/O.
import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import { invalid, refuse } from "../check-internal.js";
import { ONTOLOGY_ROWS } from "../codec-registry.js";
import type { PivotDocument } from "../contract-fields.js";
import type { CodecDiagnostic } from "../port.js";
import { validateSparxCoverage, type SparxCoverageEntry } from "../sparx-coverage.js";
import { projectOef } from "./oef-map.js";
import { writeOefProjection } from "./oef-write.js";

const CLAIMED = new Set<string>(["R05", "R06", "R11", "R14", "R27"]);
const WITNESS_PREFIX = "tests/diagram-pivot/fixtures/oef/coverage/";

export const OEF_COVERAGE_ENTRIES: readonly SparxCoverageEntry[] = Object.freeze(
  ONTOLOGY_ROWS.map((row) => Object.freeze(CLAIMED.has(row) ? { row, claimed: true, witness: `${WITNESS_PREFIX}${row.toLowerCase()}/model.oef` } : { row, claimed: false })),
);
export const OEF_CLAIMED_ROWS: readonly string[] = Object.freeze(OEF_COVERAGE_ENTRIES.filter((e) => e.claimed).map((e) => e.row));

export type OefCoverageValidation = { readonly status: "ok"; readonly claimed: readonly string[]; readonly unclaimed: readonly string[] } | { readonly status: "refused"; readonly diagnostics: readonly CodecDiagnostic[] };
export type OefWitnessOutcome = { readonly status: "ok"; readonly row: string } | { readonly status: "failed"; readonly row: string; readonly reason: string };
export type OefCoverageGateResult = { readonly status: "ok"; readonly claimed: readonly string[]; readonly unclaimed: readonly string[] } | { readonly status: "failed"; readonly faults: readonly string[] };

const eqBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

function hasNonGroupingNesting(pivot: PivotDocument): boolean {
  const byEntity = new Map(pivot.elements.map((e) => [e.entity, e.type] as const));
  if (!pivot.elements.some((e) => e.type === "grouping")) return false;
  return pivot.views.some((v) => {
    const byOcc = new Map(v.nodes.map((n) => [n.occurrence, n] as const));
    return v.nodes.some((n) => n.parent !== undefined && n.nestedBy !== undefined && byEntity.get(byOcc.get(n.parent)?.entity ?? "") !== "grouping");
  });
}

function hasLabelsAndRelationLabels(pivot: PivotDocument): boolean {
  return pivot.elements.some((e) => e.name.trim().length > 0)
    && pivot.relations.some((r) => typeof r.name === "string" && r.name.trim().length > 0)
    && (pivot.metadata ?? []).some((m) => (m.fields.description?.length ?? 0) > 0);
}

function hasMultipleViews(pivot: PivotDocument): boolean {
  if (pivot.views.length < 2 || new Set(pivot.views.map((v) => v.kind)).size < 2) return false;
  const counts = new Map<string, number>();
  for (const v of pivot.views) for (const e of new Set(v.nodes.map((n) => n.entity))) counts.set(e, (counts.get(e) ?? 0) + 1);
  return [...counts.values()].some((c) => c >= 2);
}

/** Validates an OEF coverage catalogue: SH1 rules, all 28 rows present, and
 * every claimed witness scoped to fixtures/oef/coverage/rNN/. */
export function validateOefCoverage(entries: unknown): OefCoverageValidation {
  const base = validateSparxCoverage(entries);
  if (base.status !== "ok") return base;
  const diags: CodecDiagnostic[] = [], present = new Set(base.entries.map((e) => e.row));
  for (const row of ONTOLOGY_ROWS) if (!present.has(row)) diags.push(invalid("coverage", `missing ontology row: ${row}`));
  base.entries.forEach((entry, i) => {
    if (!entry.claimed) {
      if (entry.witness !== undefined) diags.push(invalid(`coverage[${i}].witness`, "unclaimed row carries no witness"));
      return;
    }
    const dir = `${WITNESS_PREFIX}${entry.row.toLowerCase()}/`;
    if (entry.witness === undefined || !entry.witness.startsWith(dir) || !entry.witness.endsWith(".oef") || entry.witness.slice(dir.length).includes("/")) {
      diags.push(invalid(`coverage[${i}].witness`, `witness must live under ${dir}`));
    }
  });
  if (diags.length > 0) return refuse(diags);
  return Object.freeze({
    status: "ok" as const,
    claimed: Object.freeze(base.entries.filter((e) => e.claimed).map((e) => e.row)),
    unclaimed: Object.freeze(base.entries.filter((e) => !e.claimed).map((e) => e.row)),
  });
}

/** Verifies one OEF witness fixture by full round-trip and row predicate. */
export function verifyOefWitness(row: string, bytes: Uint8Array): OefWitnessOutcome {
  const ok = (): OefWitnessOutcome => Object.freeze({ status: "ok" as const, row });
  const fail = (reason: string): OefWitnessOutcome => Object.freeze({ status: "failed" as const, row, reason });
  const first = projectOef(bytes);
  if (first.status !== "ok") return fail("projection refused");
  const w1 = writeOefProjection(first);
  if (w1.status !== "ok") return fail("export refused");
  const again = projectOef(w1.bytes);
  if (again.status !== "ok") return fail("round-trip projection refused");
  if (row === "R05") return hasNonGroupingNesting(first.pivot) && hasNonGroupingNesting(again.pivot) ? ok() : fail("missing grouping or non-grouping nesting");
  if (row === "R06") return hasLabelsAndRelationLabels(first.pivot) && hasLabelsAndRelationLabels(again.pivot) ? ok() : fail("missing element/relation labels or documentation");
  if (row === "R11") {
    const idsOf = (p: PivotDocument) => canonicalBytes([p.elements.map((e) => e.entity), p.relations.map((r) => r.relation), p.views.map((v) => v.view).sort()]);
    return first.bindings.derived > 0 && again.bindings.derived === first.bindings.derived && idsOf(first.pivot) === idsOf(again.pivot) ? ok() : fail("identifiers did not remain stable across round trip");
  }
  if (row === "R14") return hasMultipleViews(first.pivot) && hasMultipleViews(again.pivot) ? ok() : fail("missing multiple distinct views over shared model");
  if (row === "R27") {
    const w2 = writeOefProjection(first), w3 = writeOefProjection(again);
    return w2.status === "ok" && w3.status === "ok" && eqBytes(w1.bytes, w2.bytes) && eqBytes(w1.bytes, w3.bytes) && canonicalBytes(first.pivot.elements) === canonicalBytes(again.pivot.elements) ? ok() : fail("exported bytes are not canonical/deterministic");
  }
  return fail("no OEF witness predicate for row");
}

/** Asserts claimed equals proven: every claimed row has a passing witness and
 * no unclaimed row carries a witness. */
export function verifyOefCoverageGate(entries: unknown, witnesses: Readonly<Record<string, Uint8Array | undefined>>): OefCoverageGateResult {
  const checked = validateOefCoverage(entries);
  if (checked.status !== "ok") return Object.freeze({ status: "failed" as const, faults: Object.freeze(checked.diagnostics.map((d) => `${d.path ?? ""}:${d.message}`)) });
  const faults: string[] = [], claimedPaths = new Set<string>();
  for (const entry of entries as readonly SparxCoverageEntry[]) {
    if (!entry.claimed || entry.witness === undefined) continue;
    claimedPaths.add(entry.witness);
    const bytes = witnesses[entry.witness];
    if (!(bytes instanceof Uint8Array)) { faults.push(`missing-witness:${entry.row}`); continue; }
    const out = verifyOefWitness(entry.row, bytes);
    if (out.status !== "ok") faults.push(`failed-witness:${entry.row}:${out.reason}`);
  }
  for (const key of Object.keys(witnesses)) if (!claimedPaths.has(key) && witnesses[key] !== undefined) faults.push(`unclaimed-witness:${key}`);
  return faults.length === 0 ? Object.freeze({ status: "ok" as const, claimed: checked.claimed, unclaimed: checked.unclaimed }) : Object.freeze({ status: "failed" as const, faults: Object.freeze(faults) });
}
