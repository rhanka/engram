// engram.sparx-bridge/0.1 — XMI ontology coverage R01-R28 per profile (lot
// M6, plan §3.3). Reuses the closed ONTOLOGY_ROWS table and SH1
// validateSparxCoverage without paraphrasing rows. Claimed rows carry a
// named witness under tests/diagram-pivot/fixtures/xmi/<profile>/coverage/
// rNN/ and pass exact before/after round-trip verification with
// independently pinned facts; every other row stays unclaimed. Pure, no I/O.
import { invalid, refuse } from "../check-internal.js";
import { ONTOLOGY_ROWS } from "../codec-registry.js";
import type { CodecDiagnostic } from "../port.js";
import { resolveSparxIds } from "../sparx-ids.js";
import { validateSparxCoverage, type SparxCoverageEntry } from "../sparx-coverage.js";
import { admitXmi } from "./xmi-admit.js";
import { checkXmiWitnessPair, extractXmiRowFacts, type XmiProjection, type XmiWitnessOutcome, type XmiWitnessPairInput } from "./coverage-xmi-predicates.js";
import { headerOf, xmiWriteInputOf } from "./xmi-gate-snapshots.js";
import type { XmiGateProfile } from "./xmi-gate-types.js";
import { projectXmiArchi } from "./xmi-map-archi.js";
import { projectXmiErd } from "./xmi-map-erd.js";
import { writeXmi, type XmiWriteInput } from "./xmi-write.js";

export { checkXmiWitnessPair, extractXmiRowFacts };
export type { XmiProjection, XmiWitnessOutcome, XmiWitnessPairInput };

const CLAIMED: Readonly<Record<XmiGateProfile, ReadonlySet<string>>> = {
  archimate: new Set(["R05", "R06", "R11", "R14", "R27"]),
  erd: new Set(["R06", "R11", "R14", "R27"]),
};
const entriesFor = (profile: XmiGateProfile): readonly SparxCoverageEntry[] => Object.freeze(
  ONTOLOGY_ROWS.map((row) => Object.freeze(CLAIMED[profile].has(row)
    ? { row, claimed: true, witness: `tests/diagram-pivot/fixtures/xmi/${profile}/coverage/${row.toLowerCase()}/model.xmi` }
    : { row, claimed: false })));
export const XMI_ARCHI_COVERAGE_ENTRIES: readonly SparxCoverageEntry[] = entriesFor("archimate");
export const XMI_ERD_COVERAGE_ENTRIES: readonly SparxCoverageEntry[] = entriesFor("erd");
export const XMI_ARCHI_CLAIMED_ROWS: readonly string[] = Object.freeze(XMI_ARCHI_COVERAGE_ENTRIES.filter((e) => e.claimed).map((e) => e.row));
export const XMI_ERD_CLAIMED_ROWS: readonly string[] = Object.freeze(XMI_ERD_COVERAGE_ENTRIES.filter((e) => e.claimed).map((e) => e.row));

export type XmiCoverageValidation = { readonly status: "ok"; readonly claimed: readonly string[]; readonly unclaimed: readonly string[] } | { readonly status: "refused"; readonly diagnostics: readonly CodecDiagnostic[] };
export type XmiCoverageVerification = { readonly status: "ok" | "failed"; readonly verified: readonly string[]; readonly unclaimed: readonly string[]; readonly faults: readonly string[] };
export type XmiCoverageGateResult = { readonly status: "ok"; readonly claimed: readonly string[]; readonly unclaimed: readonly string[] } | { readonly status: "failed"; readonly faults: readonly string[] };

const eqBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const project = (profile: XmiGateProfile, adm: Extract<ReturnType<typeof admitXmi>, { status: "ok" }>) =>
  profile === "archimate" ? projectXmiArchi(adm) : projectXmiErd(adm);
const inputOf = (p: XmiProjection): XmiWriteInput => xmiWriteInputOf(p);

/** Validates an XMI coverage catalogue: SH1 rules, all 28 rows present, and
 * every claimed witness scoped to fixtures/xmi/<profile>/coverage/rNN/. */
export function validateXmiCoverage(profile: XmiGateProfile, entries: unknown): XmiCoverageValidation {
  const base = validateSparxCoverage(entries);
  if (base.status !== "ok") return base;
  const diags: CodecDiagnostic[] = [], present = new Set(base.entries.map((e) => e.row));
  for (const row of ONTOLOGY_ROWS) if (!present.has(row)) diags.push(invalid("coverage", `missing ontology row: ${row}`));
  base.entries.forEach((entry, i) => {
    if (!entry.claimed) { if (entry.witness !== undefined) diags.push(invalid(`coverage[${i}].witness`, "unclaimed row carries no witness")); return; }
    const dir = `tests/diagram-pivot/fixtures/xmi/${profile}/coverage/${entry.row.toLowerCase()}/`;
    if (entry.witness === undefined || !entry.witness.startsWith(dir) || !entry.witness.endsWith(".xmi") || entry.witness.slice(dir.length).includes("/")) {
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

/** Verifies one XMI witness fixture by full round-trip and exact row predicate. */
export function verifyXmiWitness(profile: XmiGateProfile, row: string, bytes: Uint8Array): XmiWitnessOutcome {
  const fail = (reason: string): XmiWitnessOutcome => Object.freeze({ status: "failed" as const, row, reason });
  try {
    const init = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
    if (init.status !== "ok") return fail("initial state refused");
    const adm1 = admitXmi(bytes, { state: init.state });
    if (adm1.status !== "ok") return fail("admission refused");
    const proj1 = project(profile, adm1);
    if (proj1.status !== "ok") return fail("projection refused");
    const opts1 = { bindings: adm1.bindings, holder: adm1.holder, tool: adm1.target.tool, exporterVersion: headerOf(adm1.root).exporterVersion };
    const w1 = writeXmi(inputOf(proj1), opts1);
    if (w1.status !== "ok") return fail("export refused");
    const adm2 = admitXmi(w1.bytes, { state: adm1.state });
    if (adm2.status !== "ok") return fail("round-trip admission refused");
    const proj2 = project(profile, adm2);
    if (proj2.status !== "ok") return fail("round-trip projection refused");
    if (row === "R27") {
      const opts2 = { bindings: adm2.bindings, holder: adm2.holder, tool: adm2.target.tool, exporterVersion: headerOf(adm2.root).exporterVersion };
      const w2 = writeXmi(inputOf(proj1), opts1), w3 = writeXmi(inputOf(proj2), opts2);
      if (w2.status !== "ok" || w3.status !== "ok" || !eqBytes(w1.bytes, w2.bytes) || !eqBytes(w1.bytes, w3.bytes)) return fail("exported bytes are not canonical/deterministic");
    }
    const pair1: XmiWitnessPairInput = { projection: proj1, holder: adm1.holder, bindings: adm1.bindings, tool: adm1.target.tool, exporterVersion: opts1.exporterVersion };
    const pair2: XmiWitnessPairInput = { projection: proj2, holder: adm2.holder, bindings: adm2.bindings, tool: adm2.target.tool, exporterVersion: headerOf(adm2.root).exporterVersion };
    return checkXmiWitnessPair(profile, row, pair1, pair2);
  } catch { return fail("witness verification failed closed"); }
}

/** Verifies every claimed witness and returns ONLY the rows whose witnesses passed. */
export function verifyXmiCoverage(profile: XmiGateProfile, entries: unknown, witnesses: Readonly<Record<string, Uint8Array | undefined>>): XmiCoverageVerification {
  const checked = validateXmiCoverage(profile, entries);
  if (checked.status !== "ok") return Object.freeze({ status: "failed" as const, verified: Object.freeze([]), unclaimed: Object.freeze([]), faults: Object.freeze(checked.diagnostics.map((d) => `${d.path ?? ""}:${d.message}`)) });
  const verified: string[] = [], faults: string[] = [], claimedPaths = new Set<string>();
  for (const entry of entries as readonly SparxCoverageEntry[]) {
    if (!entry.claimed || entry.witness === undefined) continue;
    claimedPaths.add(entry.witness);
    const bytes = witnesses[entry.witness];
    if (!(bytes instanceof Uint8Array)) { faults.push(`missing-witness:${entry.row}`); continue; }
    const out = verifyXmiWitness(profile, entry.row, bytes);
    if (out.status === "ok") verified.push(entry.row); else faults.push(`failed-witness:${entry.row}:${out.reason}`);
  }
  for (const key of Object.keys(witnesses)) if (!claimedPaths.has(key) && witnesses[key] !== undefined) faults.push(`unclaimed-witness:${key}`);
  return Object.freeze({ status: faults.length === 0 ? "ok" as const : "failed" as const, verified: Object.freeze(verified), unclaimed: checked.unclaimed, faults: Object.freeze(faults) });
}

/** Asserts claimed equals proven: every claimed row has a passing witness and no unclaimed row carries a witness. */
export function verifyXmiCoverageGate(profile: XmiGateProfile, entries: unknown, witnesses: Readonly<Record<string, Uint8Array | undefined>>): XmiCoverageGateResult {
  const res = verifyXmiCoverage(profile, entries, witnesses);
  return res.status === "ok" ? Object.freeze({ status: "ok" as const, claimed: res.verified, unclaimed: res.unclaimed }) : Object.freeze({ status: "failed" as const, faults: res.faults });
}
