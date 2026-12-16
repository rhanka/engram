// engram.sparx-bridge/0.1 — OEF synthetic gate and format-coverage claim
// (lot O5, plan §0, §3.1, §3.3). Runs G1-G3 through the shared gate engine
// (runGate), executes all 134 individual per-construct import and export
// discriminators (no mega-fixture shortcut, no production overrides), derives
// advertised ontology rows strictly from passing witness verification, and
// gates the format-coverage claim on BOTH external proofs: O2 reconciliation
// (with frozen pins) and O4 actual-schema-validation. Pure, no I/O.
import { deepFreeze, isRecord } from "../check-internal.js";
import { runGate, type GateCorpus, type GateSubject, type GateVerdict } from "../gate.js";
import { OEF_DESCRIPTOR } from "../sparx-descriptors.js";
import { OEF_COVERAGE_ENTRIES, verifyOefCoverage } from "./coverage-oef.js";
import { OEF_CONSTRUCT_DISCRIMINATORS, measureOefPerConstruct } from "./oef-gate-discriminators.js";
import { buildOefBoundCorpus, buildOefSyntheticCorpus, createOefGateCodec, createOefSyntheticCorpus, type OefGateFaults } from "./oef-gate-port.js";
import { defaultOefWitnesses } from "./oef-gate-witnesses.js";
import { OEF_INVENTORY, OEF_INVENTORY_PINS, coverageFaults, inventoryStanding, type InventoryStanding, type OefInventoryPins } from "./oef-inventory.js";

export { buildOefBoundCorpus, buildOefSyntheticCorpus, createOefSyntheticCorpus };
export type { OefGateFaults };
export const OEF_VALIDATION_RECORD_FORMAT = "engram.oef-schema-validation/0.1" as const;

export interface OefSchemaValidationRecord {
  readonly format: typeof OEF_VALIDATION_RECORD_FORMAT;
  readonly pins: { readonly namespace: string; readonly schemaVersion: string; readonly schemaDigest: { readonly algorithm: "sha256"; readonly value: string | null }; readonly inventoryDigest: string };
  readonly validatedExports: number; readonly passedExports: number; readonly schemaFiles: number; readonly outcome: "pass" | "fail";
}
export interface OefSyntheticGateOptions {
  readonly pins?: OefInventoryPins; readonly reconciliation?: unknown; readonly schemaValidation?: unknown;
  readonly witnesses?: Readonly<Record<string, Uint8Array | undefined>>;
  readonly faults?: OefGateFaults; readonly script?: GateCorpus["script"]; readonly tamper?: GateCorpus["tamper"];
}
export type OefFormatCoverageClaim =
  | { readonly status: "asserted"; readonly inventoryCount: number; readonly importCaseCount: number; readonly exportCaseCount: number }
  | { readonly status: "unasserted"; readonly reasons: readonly string[]; readonly inventoryCount: number; readonly importCaseCount: number; readonly exportCaseCount: number };
export interface OefSyntheticGateResult {
  readonly gate: GateVerdict; readonly inventoryStanding: InventoryStanding;
  readonly perConstruct: { readonly inventoryCount: number; readonly importCaseCount: number; readonly exportCaseCount: number; readonly importFaults: readonly string[]; readonly exportFaults: readonly string[] };
  readonly formatCoverage: OefFormatCoverageClaim; readonly claimedOntologyRows: readonly string[];
}

const posInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/** Validates an off-repository O4 actual-schema-validation record. Absence,
 * draft status, failed outcome, mismatched counts, or mismatched pins each
 * prevent any completeness claim. */
export function schemaValidationFaults(pins: OefInventoryPins, record: unknown): readonly string[] {
  if (record === undefined || record === null) return ["missing-actual-schema-validation-record"];
  if (!isRecord(record)) return ["shape:schema-validation"];
  if (record.status === "draft") return ["missing-actual-schema-validation-record"];
  if (record.status === "failed") return ["outcome:schema-validation"];
  const recPins = record.pins, { format, validatedExports, passedExports, schemaFiles, outcome } = record;
  if (format !== OEF_VALIDATION_RECORD_FORMAT || !isRecord(recPins) || !posInt(validatedExports) || !posInt(passedExports) || !posInt(schemaFiles) || (outcome !== "pass" && outcome !== "fail")) return ["shape:schema-validation"];
  const digest = recPins.schemaDigest, faults: string[] = [];
  if (outcome !== "pass") faults.push("outcome:schema-validation");
  if (passedExports !== validatedExports) faults.push("count:schema-validation");
  if (!isRecord(digest) || digest.algorithm !== "sha256" || typeof digest.value !== "string" || digest.value !== pins.schemaDigest.value || recPins.namespace !== pins.namespace || recPins.schemaVersion !== pins.schemaVersion || recPins.inventoryDigest !== pins.inventoryDigest) faults.push("pins:schema-validation");
  return faults;
}

/** Builds the GateSubject that plugs OEF into runGate / qualifyCodec, deriving
 * advertised ontology rows strictly from successful witness verification. */
export function createOefGateSubject(
  faults: OefGateFaults = {},
  witnesses: Readonly<Record<string, Uint8Array | undefined>> = defaultOefWitnesses(),
): GateSubject {
  const verified = verifyOefCoverage(OEF_COVERAGE_ENTRIES, witnesses).verified;
  return Object.freeze({ descriptor: OEF_DESCRIPTOR, ontology: verified, codec: createOefGateCodec(faults) });
}

/** Runs the O5 synthetic gate (G1-G3, 134 individual per-construct proofs,
 * verified ontology claims, and format-coverage claim). */
export function runOefSyntheticGate(options: OefSyntheticGateOptions = {}): OefSyntheticGateResult {
  const pins = options.pins ?? OEF_INVENTORY_PINS;
  const witnesses = options.witnesses ?? defaultOefWitnesses();
  const coverage = verifyOefCoverage(OEF_COVERAGE_ENTRIES, witnesses);
  const overrides: Partial<GateCorpus> = {
    rows: coverage.verified,
    ...(options.script === undefined ? {} : { script: options.script }),
    ...(options.tamper === undefined ? {} : { tamper: options.tamper }),
  };
  const gate = runGate(createOefGateSubject(options.faults, witnesses), buildOefSyntheticCorpus(overrides));
  const standing = inventoryStanding(pins, options.reconciliation), valFaults = schemaValidationFaults(pins, options.schemaValidation);
  const importList = options.faults?.dropImportDiscriminator ? OEF_CONSTRUCT_DISCRIMINATORS.filter((d) => d.id !== options.faults!.dropImportDiscriminator) : OEF_CONSTRUCT_DISCRIMINATORS;
  const exportList = options.faults?.dropExportDiscriminator ? OEF_CONSTRUCT_DISCRIMINATORS.filter((d) => d.id !== options.faults!.dropExportDiscriminator) : OEF_CONSTRUCT_DISCRIMINATORS;
  const measured = measureOefPerConstruct(importList, exportList);
  const importFaults = coverageFaults(OEF_INVENTORY, measured.importCases), exportFaults = coverageFaults(OEF_INVENTORY, measured.exportCases);
  const reasons: string[] = [];
  if (gate.status !== "ok") reasons.push("gate-failed");
  if (standing.status === "draft") for (const f of standing.faults) reasons.push(f === "absent:reconciliation" ? "missing-reconciliation-record" : f);
  reasons.push(...valFaults);
  if (coverage.status !== "ok") reasons.push(...coverage.faults);
  if (importFaults.length > 0 || measured.importCases.length !== OEF_INVENTORY.length) reasons.push("per-construct-import-gap");
  if (exportFaults.length > 0 || measured.exportCases.length !== OEF_INVENTORY.length) reasons.push("per-construct-export-gap");
  const counts = { inventoryCount: OEF_INVENTORY.length, importCaseCount: measured.importCases.length, exportCaseCount: measured.exportCases.length };
  const formatCoverage: OefFormatCoverageClaim = reasons.length === 0 ? { status: "asserted", ...counts } : { status: "unasserted", reasons, ...counts };
  return deepFreeze({ gate, inventoryStanding: standing, perConstruct: { ...counts, importFaults, exportFaults }, formatCoverage, claimedOntologyRows: coverage.verified }) as OefSyntheticGateResult;
}
