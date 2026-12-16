// engram.sparx-bridge/0.1 — OEF ontology coverage R01-R28 (lot O5, plan §3.3).
// Reuses the closed ONTOLOGY_ROWS table and SH1 validateSparxCoverage without
// paraphrasing rows. Claimed rows carry a named witness under
// tests/diagram-pivot/fixtures/oef/coverage/rNN/ and pass exact before/after
// round-trip verification; every other row stays unclaimed. Pure, no I/O.
import { invalid, refuse } from "../check-internal.js";
import { ONTOLOGY_ROWS } from "../codec-registry.js";
import type { CodecDiagnostic } from "../port.js";
import { validateSparxCoverage, type SparxCoverageEntry } from "../sparx-coverage.js";
import { checkOefWitnessPair, type OefProjectionOk, type OefWitnessOutcome } from "./coverage-oef-predicates.js";
import { projectOef } from "./oef-map.js";
import { writeOefProjection } from "./oef-write.js";

export { checkOefWitnessPair };
export type { OefProjectionOk, OefWitnessOutcome };

const CLAIMED = new Set<string>(["R05", "R06", "R11", "R14", "R27"]);
const WITNESS_PREFIX = "tests/diagram-pivot/fixtures/oef/coverage/";

export const OEF_COVERAGE_ENTRIES: readonly SparxCoverageEntry[] = Object.freeze(
  ONTOLOGY_ROWS.map((row) => Object.freeze(CLAIMED.has(row) ? { row, claimed: true, witness: `${WITNESS_PREFIX}${row.toLowerCase()}/model.oef` } : { row, claimed: false })),
);
export const OEF_CLAIMED_ROWS: readonly string[] = Object.freeze(OEF_COVERAGE_ENTRIES.filter((e) => e.claimed).map((e) => e.row));

export type OefCoverageValidation = { readonly status: "ok"; readonly claimed: readonly string[]; readonly unclaimed: readonly string[] } | { readonly status: "refused"; readonly diagnostics: readonly CodecDiagnostic[] };
export type OefCoverageVerification = { readonly status: "ok" | "failed"; readonly verified: readonly string[]; readonly unclaimed: readonly string[]; readonly faults: readonly string[] };
export type OefCoverageGateResult = { readonly status: "ok"; readonly claimed: readonly string[]; readonly unclaimed: readonly string[] } | { readonly status: "failed"; readonly faults: readonly string[] };

const eqBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** Validates an OEF coverage catalogue: SH1 rules, all 28 rows present, and
 * every claimed witness scoped to fixtures/oef/coverage/rNN/. */
export function validateOefCoverage(entries: unknown): OefCoverageValidation {
  const base = validateSparxCoverage(entries);
  if (base.status !== "ok") return base;
  const diags: CodecDiagnostic[] = [], present = new Set(base.entries.map((e) => e.row));
  for (const row of ONTOLOGY_ROWS) if (!present.has(row)) diags.push(invalid("coverage", `missing ontology row: ${row}`));
  base.entries.forEach((entry, i) => {
    if (!entry.claimed) { if (entry.witness !== undefined) diags.push(invalid(`coverage[${i}].witness`, "unclaimed row carries no witness")); return; }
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

/** Verifies one OEF witness fixture by full round-trip and exact row predicate. */
export function verifyOefWitness(row: string, bytes: Uint8Array): OefWitnessOutcome {
  const fail = (reason: string): OefWitnessOutcome => Object.freeze({ status: "failed" as const, row, reason });
  const first = projectOef(bytes);
  if (first.status !== "ok") return fail("projection refused");
  const w1 = writeOefProjection(first);
  if (w1.status !== "ok") return fail("export refused");
  const again = projectOef(w1.bytes);
  if (again.status !== "ok") return fail("round-trip projection refused");
  if (row === "R27") {
    const w2 = writeOefProjection(first), w3 = writeOefProjection(again);
    if (w2.status !== "ok" || w3.status !== "ok" || !eqBytes(w1.bytes, w2.bytes) || !eqBytes(w1.bytes, w3.bytes)) return fail("exported bytes are not canonical/deterministic");
  }
  return checkOefWitnessPair(row, first, again);
}

/** Verifies every claimed witness and returns ONLY the rows whose witnesses passed. */
export function verifyOefCoverage(entries: unknown, witnesses: Readonly<Record<string, Uint8Array | undefined>>): OefCoverageVerification {
  const checked = validateOefCoverage(entries);
  if (checked.status !== "ok") return Object.freeze({ status: "failed" as const, verified: Object.freeze([]), unclaimed: Object.freeze([]), faults: Object.freeze(checked.diagnostics.map((d) => `${d.path ?? ""}:${d.message}`)) });
  const verified: string[] = [], faults: string[] = [], claimedPaths = new Set<string>();
  for (const entry of entries as readonly SparxCoverageEntry[]) {
    if (!entry.claimed || entry.witness === undefined) continue;
    claimedPaths.add(entry.witness);
    const bytes = witnesses[entry.witness];
    if (!(bytes instanceof Uint8Array)) { faults.push(`missing-witness:${entry.row}`); continue; }
    const out = verifyOefWitness(entry.row, bytes);
    if (out.status === "ok") verified.push(entry.row); else faults.push(`failed-witness:${entry.row}:${out.reason}`);
  }
  for (const key of Object.keys(witnesses)) if (!claimedPaths.has(key) && witnesses[key] !== undefined) faults.push(`unclaimed-witness:${key}`);
  return Object.freeze({ status: faults.length === 0 ? "ok" as const : "failed" as const, verified: Object.freeze(verified), unclaimed: checked.unclaimed, faults: Object.freeze(faults) });
}

/** Asserts claimed equals proven: every claimed row has a passing witness and no unclaimed row carries a witness. */
export function verifyOefCoverageGate(entries: unknown, witnesses: Readonly<Record<string, Uint8Array | undefined>>): OefCoverageGateResult {
  const res = verifyOefCoverage(entries, witnesses);
  return res.status === "ok" ? Object.freeze({ status: "ok" as const, claimed: res.verified, unclaimed: res.unclaimed }) : Object.freeze({ status: "failed" as const, faults: res.faults });
}
