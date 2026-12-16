// engram.sparx-bridge/0.1 — XMI synthetic gate and admitted-subset claim
// (lot M6, plan §0, §3.2, §3.3). Runs G1-G3 through the shared gate engine
// (runGate) on both profiles over two corpora — the stateless read and the
// bound read that plants all three TAMPER_FAULTS — executes all 40
// individual per-construct import and export discriminators (no aggregate
// shortcut and no production overrides), derives advertised ontology rows
// strictly from passing witness verification, and gates the admitted-subset
// claim on the frozen inventory pins, a valid externally-verified
// schema-byte record, and every construct's own passing proof — never on the
// descriptor digest alone. A green synthetic gate makes the codec eligible
// for promotion and promotes nothing: the registered descriptor keeps pivot
// none until the M7 tool-written gate. Pure, no I/O.
import { deepFreeze, invalid } from "../check-internal.js";
import { runGate, type GateCaseResult, type GateCorpus, type GateSubject, type GateVerdict } from "../gate.js";
import { sortDiagnostics } from "../order.js";
import type { CodecDiagnostic } from "../port.js";
import { XMI_DESCRIPTOR } from "../sparx-descriptors.js";
import { XMI_ARCHI_COVERAGE_ENTRIES, XMI_ERD_COVERAGE_ENTRIES, verifyXmiCoverage } from "./coverage-xmi.js";
import { buildXmiBoundCorpus, buildXmiSyntheticCorpus, createXmiSyntheticCorpus, xmiGateSection, type XmiCorpusResult } from "./xmi-gate-corpus.js";
import { XMI_CONSTRUCT_DISCRIMINATORS, measureXmiPerConstruct, xmiInventoryFaults } from "./xmi-gate-discriminators.js";
import { createXmiGateCodec, type XmiGateFaults } from "./xmi-gate-port.js";
import { XMI_ADMITTED_CONSTRUCTS, XMI_INVENTORY_PINS, verifyXmiInventoryPins, type XmiInventoryPins } from "./xmi-inventory.js";
import { checkSchemaByteEvidence } from "./xmi-schema-pin.js";
import { XMI_GATE_PROFILES, type XmiGateProfile } from "./xmi-gate-types.js";
import { defaultXmiWitnesses } from "./xmi-gate-coverage-witnesses.js";

export { buildXmiBoundCorpus, buildXmiSyntheticCorpus, createXmiSyntheticCorpus, xmiGateSection };
export type { XmiGateFaults, XmiGateProfile };
export type { XmiGateEnvelope } from "./xmi-gate-corpus.js";

export type XmiInventoryStanding = { readonly status: "confirmed" } | { readonly status: "draft"; readonly faults: readonly string[] };
export interface XmiSyntheticGateOptions {
  readonly pins?: XmiInventoryPins; readonly schemaByteEvidence?: unknown;
  readonly witnesses?: Readonly<Record<string, Uint8Array | undefined>>;
  readonly faults?: XmiGateFaults;
  readonly scriptByProfile?: Readonly<Partial<Record<XmiGateProfile, GateCorpus["script"]>>>;
  readonly tamperByProfile?: Readonly<Partial<Record<XmiGateProfile, GateCorpus["tamper"]>>>;
  /** The bound-corpus builder: a seam so its refusal path stays reachable. */
  readonly boundCorpus?: (profile: XmiGateProfile, overrides: Partial<GateCorpus>) => XmiCorpusResult;
}
export type XmiFormatCoverageClaim =
  | { readonly status: "asserted"; readonly inventoryCount: number; readonly importCaseCount: number; readonly exportCaseCount: number }
  | { readonly status: "unasserted"; readonly reasons: readonly string[]; readonly inventoryCount: number; readonly importCaseCount: number; readonly exportCaseCount: number };
export interface XmiProfileGateResult {
  readonly profile: XmiGateProfile; readonly gate: GateVerdict; readonly inventoryStanding: XmiInventoryStanding;
  readonly coverageStatus: "ok" | "failed";
  readonly perConstruct: { readonly inventoryCount: number; readonly importCaseCount: number; readonly exportCaseCount: number; readonly importFaults: readonly string[]; readonly exportFaults: readonly string[] };
  readonly formatCoverage: XmiFormatCoverageClaim; readonly claimedOntologyRows: readonly string[];
}
export interface XmiSyntheticGateResult {
  readonly archimate: XmiProfileGateResult; readonly erd: XmiProfileGateResult;
  readonly eligibleForPromotion: boolean; readonly descriptorPivot: typeof XMI_DESCRIPTOR.pivot;
}

const entriesOf = (profile: XmiGateProfile) => profile === "archimate" ? XMI_ARCHI_COVERAGE_ENTRIES : XMI_ERD_COVERAGE_ENTRIES;
const witnessesOf = (profile: XmiGateProfile, all: Readonly<Record<string, Uint8Array | undefined>>): Record<string, Uint8Array | undefined> => {
  const prefix = `tests/diagram-pivot/fixtures/xmi/${profile}/`, out: Record<string, Uint8Array | undefined> = {};
  for (const [k, v] of Object.entries(all)) if (k.startsWith(prefix)) out[k] = v;
  return out;
};

/** Inventory standing: frozen pins plus externally verified schema-byte
 * evidence. Absence, a draft record, or reusing the descriptor digest as
 * schema authentication each keep the standing draft, and M6 asserts no
 * admitted-subset claim on a draft (§3.2, xmi-schema-pin). */
export function xmiInventoryStanding(pins: XmiInventoryPins, evidence: unknown): XmiInventoryStanding {
  const faults: string[] = [];
  const pinCheck = verifyXmiInventoryPins(pins);
  if (pinCheck.status !== "ok") for (const d of pinCheck.diagnostics) faults.push(`pins:${d.path ?? ""}`);
  if (evidence === undefined || evidence === null) faults.push("missing-schema-byte-evidence");
  else {
    const checked = checkSchemaByteEvidence(pins.descriptorDigest, evidence);
    if (checked !== undefined) faults.push("schema-byte-evidence-invalid");
    else if ((evidence as { status?: unknown }).status !== "externally-verified") faults.push("missing-schema-byte-evidence");
  }
  return faults.length === 0 ? Object.freeze({ status: "confirmed" as const }) : Object.freeze({ status: "draft" as const, faults: Object.freeze(faults) });
}

/** Builds the trial GateSubject for one profile, deriving advertised
 * ontology rows strictly from successful witness verification. The trial
 * descriptor alone carries pivot partial — the class M7 may promote to;
 * the registered XMI_DESCRIPTOR is never touched here. */
export function createXmiGateSubject(
  profile: XmiGateProfile,
  faults: XmiGateFaults = {},
  witnesses: Readonly<Record<string, Uint8Array | undefined>> = defaultXmiWitnesses(profile),
): GateSubject {
  const verified = verifyXmiCoverage(profile, entriesOf(profile), witnessesOf(profile, witnesses)).verified;
  return Object.freeze({ descriptor: Object.freeze({ ...XMI_DESCRIPTOR, pivot: "partial" as const }), ontology: verified, codec: createXmiGateCodec(profile, faults) });
}

const RANK = { passed: 0, absent: 1, failed: 2 } as const;

/** Union of two gate runs on one subject: the worse status per case wins, so
 * the stateless corpus and the bound corpus each contribute their evidence. */
function mergedGate(one: GateVerdict, two: GateVerdict): GateVerdict {
  const cases = one.cases.map((first, i) => {
    const second = two.cases[i];
    if (second === undefined) return first;
    const worse = RANK[second.status] > RANK[first.status] ? second : first;
    const diagnostics = new Map<string, CodecDiagnostic>();
    for (const d of [...first.diagnostics, ...second.diagnostics]) diagnostics.set(`${d.kind}\u0000${d.code}\u0000${d.path ?? ""}\u0000${d.message}`, d);
    const changes = worse.changes ?? first.changes ?? second.changes;
    return Object.freeze({ case: first.case, status: worse.status, diagnostics: sortDiagnostics([...diagnostics.values()]), ...(changes === undefined ? {} : { changes }) });
  });
  const ok = one.status === "ok" && two.status === "ok";
  const base = !ok && one.status === "ok" ? two : one;
  return Object.freeze({
    status: ok ? "ok" as const : "refused" as const, pivot: base.pivot, directions: base.directions,
    cases: Object.freeze(cases), diagnostics: sortDiagnostics([...one.diagnostics, ...two.diagnostics]),
  });
}

/** A bound corpus that cannot be built refuses the gate: `binding-removed` was
 * never exercised, so there is no second read to merge and no verdict to make.
 * The stateless cases stay as read and G3 alone fails, named. */
function boundRefused(stateless: GateVerdict, profile: XmiGateProfile, failures: Extract<XmiCorpusResult, { status: "refused" }>): GateVerdict {
  const named = failures.diagnostics.map((d) => `${d.code}@${d.path ?? ""}`).join(", ");
  const diagnostic = invalid(`bound-corpus.${profile}`, `the bound corpus could not be built: ${named === "" ? "no diagnostic" : named}`);
  const g3: GateCaseResult = Object.freeze({ case: "G3", status: "failed" as const, diagnostics: Object.freeze([diagnostic]) });
  const cases = stateless.cases.some((one) => one.case === "G3") ? stateless.cases.map((one) => (one.case === "G3" ? g3 : one)) : [...stateless.cases, g3];
  return deepFreeze({
    status: "refused", pivot: "none", directions: Object.freeze(["export"] as const),
    cases: Object.freeze(cases), diagnostics: sortDiagnostics([...stateless.diagnostics, diagnostic]),
  }) as GateVerdict;
}

/** Both corpora: the stateless read and the bound read that plants all three
 * TAMPER_FAULTS (binding-removed needs a bound foreign identifier). */
function gateOf(profile: XmiGateProfile, options: XmiSyntheticGateOptions, witnesses: Readonly<Record<string, Uint8Array | undefined>>, rows: readonly string[]): GateVerdict {
  const script = options.scriptByProfile?.[profile], tamper = options.tamperByProfile?.[profile];
  const overrides = { rows, ...(script === undefined ? {} : { script }), ...(tamper === undefined ? {} : { tamper }) };
  const subject = createXmiGateSubject(profile, options.faults, witnesses);
  const stateless = runGate(subject, buildXmiSyntheticCorpus(profile, overrides));
  const bound = (options.boundCorpus ?? buildXmiBoundCorpus)(profile, overrides);
  return bound.status === "ok" ? mergedGate(stateless, runGate(subject, bound.corpus)) : boundRefused(stateless, profile, bound);
}

function runProfile(profile: XmiGateProfile, options: XmiSyntheticGateOptions, allWitnesses: Readonly<Record<string, Uint8Array | undefined>>): XmiProfileGateResult {
  const pins = options.pins ?? XMI_INVENTORY_PINS;
  const witnesses = witnessesOf(profile, allWitnesses);
  const coverage = verifyXmiCoverage(profile, entriesOf(profile), witnesses);
  const gate = gateOf(profile, options, witnesses, coverage.verified);
  const standing = xmiInventoryStanding(pins, options.schemaByteEvidence);
  const importList = options.faults?.dropImportDiscriminator
    ? XMI_CONSTRUCT_DISCRIMINATORS.filter((d) => d.id !== options.faults!.dropImportDiscriminator) : XMI_CONSTRUCT_DISCRIMINATORS;
  const exportList = options.faults?.dropExportDiscriminator
    ? XMI_CONSTRUCT_DISCRIMINATORS.filter((d) => d.id !== options.faults!.dropExportDiscriminator) : XMI_CONSTRUCT_DISCRIMINATORS;
  const measured = measureXmiPerConstruct(importList, exportList);
  const importFaults = xmiInventoryFaults(measured.importCases), exportFaults = xmiInventoryFaults(measured.exportCases);
  const reasons: string[] = [];
  if (gate.status !== "ok") reasons.push("gate-failed");
  if (standing.status === "draft") reasons.push(...standing.faults);
  if (coverage.status !== "ok") reasons.push(...coverage.faults);
  if (importFaults.length > 0 || measured.importCases.length !== XMI_ADMITTED_CONSTRUCTS.length) reasons.push("per-construct-import-gap");
  // The admitted-subset claim stays unasserted while any admitted construct
  // lacks its own passing export proof (M6: the open uml.gen/uml.lit writer gaps).
  if (exportFaults.length > 0 || measured.exportCases.length !== XMI_ADMITTED_CONSTRUCTS.length) reasons.push("per-construct-export-gap");
  const counts = { inventoryCount: XMI_ADMITTED_CONSTRUCTS.length, importCaseCount: measured.importCases.length, exportCaseCount: measured.exportCases.length };
  const formatCoverage: XmiFormatCoverageClaim = reasons.length === 0 ? { status: "asserted", ...counts } : { status: "unasserted", reasons, ...counts };
  return Object.freeze({ profile, gate, inventoryStanding: standing, coverageStatus: coverage.status, perConstruct: { ...counts, importFaults, exportFaults }, formatCoverage, claimedOntologyRows: coverage.verified });
}

/** Promotion eligibility for one profile: every clause is required on its own,
 * so no clause can shadow another (NOTE-M6-export-proof §5). */
export function xmiEligibleForPromotion(side: XmiProfileGateResult): boolean {
  const claimed = entriesOf(side.profile).filter((e) => e.claimed).length;
  return side.gate.status === "ok" && side.coverageStatus === "ok" &&
    side.perConstruct.importFaults.length === 0 && side.perConstruct.exportFaults.length === 0 &&
    side.perConstruct.importCaseCount === XMI_ADMITTED_CONSTRUCTS.length && side.perConstruct.exportCaseCount === XMI_ADMITTED_CONSTRUCTS.length &&
    side.claimedOntologyRows.length === claimed;
}

/** Runs the M6 synthetic gate for both profiles (G1-G3 per profile, 40
 * individual per-construct proofs, verified ontology claims, and the
 * admitted-subset claim). Eligibility is synthetic only: nothing promotes. */
export function runXmiSyntheticGate(options: XmiSyntheticGateOptions = {}): XmiSyntheticGateResult {
  const allWitnesses = options.witnesses ?? { ...defaultXmiWitnesses("archimate"), ...defaultXmiWitnesses("erd") };
  const archimate = runProfile("archimate", options, allWitnesses), erd = runProfile("erd", options, allWitnesses);
  const eligibleForPromotion = xmiEligibleForPromotion(archimate) && xmiEligibleForPromotion(erd);
  return deepFreeze({ archimate, erd, eligibleForPromotion, descriptorPivot: XMI_DESCRIPTOR.pivot }) as XmiSyntheticGateResult;
}
