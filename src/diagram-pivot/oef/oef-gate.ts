// engram.sparx-bridge/0.1 — OEF synthetic gate and format-coverage claim
// (lot O5, plan §0, §3.1, §3.3). Runs G1-G3 through the shared gate engine
// (runGate), verifies per-construct import and export counts against the closed
// OEF inventory, and gates the format-coverage claim on BOTH external proofs:
// the O2 reconciliation record (and frozen pins) and the O4 actual-schema-
// validation record. A green synthetic gate without either record asserts no
// completeness claim. Pure, no I/O, never fetches or commits external schemas.
import { deepFreeze, isRecord } from "../check-internal.js";
import { runGate, type GateCorpus, type GateSubject, type GateVerdict } from "../gate.js";
import { OEF_DESCRIPTOR } from "../sparx-descriptors.js";
import { resolveSparxIds } from "../sparx-ids.js";
import { OEF_CLAIMED_ROWS } from "./coverage-oef.js";
import { admitOef } from "./oef-admit.js";
import { OEF_NAMESPACE } from "./oef-detect.js";
import { buildOefSyntheticCorpus, createOefGateCodec, type OefGateFaults } from "./oef-gate-port.js";
import { OEF_INVENTORY, OEF_INVENTORY_PINS, coverageFaults, inventoryStanding, type InventoryStanding, type OefInventoryPins } from "./oef-inventory.js";
import { projectOef } from "./oef-map.js";
import { OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES } from "./oef-types.js";
import { writeOefProjection } from "./oef-write.js";

export { buildOefSyntheticCorpus };
export type { OefGateFaults };
export const OEF_VALIDATION_RECORD_FORMAT = "engram.oef-schema-validation/0.1" as const;

export interface OefSchemaValidationRecord {
  readonly format: typeof OEF_VALIDATION_RECORD_FORMAT;
  readonly pins: { readonly namespace: string; readonly schemaVersion: string; readonly schemaDigest: { readonly algorithm: "sha256"; readonly value: string | null }; readonly inventoryDigest: string };
  readonly validatedExports: number; readonly passedExports: number; readonly schemaFiles: number; readonly outcome: "pass" | "fail";
}
export interface OefSyntheticGateOptions {
  readonly pins?: OefInventoryPins; readonly reconciliation?: unknown; readonly schemaValidation?: unknown;
  readonly importCases?: readonly string[]; readonly exportCases?: readonly string[];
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
const XSI = "http://www.w3.org/2001/XMLSchema-instance", EXT = "urn:sparx:ext:sheet", enc = new TextEncoder();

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

/** Builds the GateSubject that plugs OEF into runGate / qualifyCodec. */
export function createOefGateSubject(faults: OefGateFaults = {}): GateSubject {
  return Object.freeze({ descriptor: OEF_DESCRIPTOR, ontology: OEF_CLAIMED_ROWS, codec: createOefGateCodec(faults) });
}

function syntheticMegaXml(): Uint8Array {
  const defs = `<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name xml:lang="en">owner</name></propertyDefinition></propertyDefinitions>`;
  const props = `<properties><property key="alias" value="A"/><property key="stereotype" value="S"/><property key="status" value="active"/><property key="version" value="1"/><property key="phase" value="P"/><property key="author" value="Ada"/><property key="created" value="2024-01-02T03:04:05Z"/><property key="modified" value="2024-01-03T03:04:05Z"/><property key="keyword" value="k"/><property key="document" value="https://example.invalid/d"/><property key="constraint" value="c"/><property key="requirement" value="r"/><property key="vendor" value="v"/><property propertyDefinitionRef="p1"><value xml:lang="fr">a</value></property></properties>`;
  const els = OEF_ELEMENT_TYPES.map((t, i) => `<element identifier="mega-e${i}" xsi:type="${t}"><name>E${i}</name>${i === 0 ? `<documentation xml:lang="en">Note</documentation>${props}` : ""}</element>`);
  const rels = OEF_RELATIONSHIP_TYPES.map((t, i) => `<relationship identifier="mega-r${i}" xsi:type="${t}" source="mega-e0" target="mega-e1"${t === "Access" ? ` accessType="Read"` : ""}/>`);
  return enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="mega-m" version="1"><name xml:lang="fr">Mega</name>${defs}<elements>${els[0]}</elements>${els.slice(1).join("")}<relationships>${rels[0]}</relationships>${rels.slice(1).join("")}<ext:sheet ext:row="1"/><diagrams><diagram identifier="mega-d0" viewpoint="Application"><name>D0</name><node identifier="mega-o0" elementRef="mega-e0"><bounds x="0" y="0" width="1" height="1"/><style fillColor="#000"/></node></diagram></diagrams><diagram identifier="mega-d1" viewpoint="Technology"><name>D1</name><node identifier="mega-o1" elementRef="mega-e1"/><connection identifier="mega-c1" relationshipRef="mega-r0" source="mega-o1" target="mega-o1"><bendpoint x="1" y="2"/></connection></diagram></model>`);
}

function measurePerConstruct(): { readonly importCases: readonly string[]; readonly exportCases: readonly string[] } {
  const mega = syntheticMegaXml(), admitted = admitOef(mega), importCases = admitted.status === "ok" ? [...new Set(admitted.seen)] : [];
  const init = resolveSparxIds({ expect: { codec: "oef", version: "0.1.0" }, presented: [] });
  if (init.status !== "ok") return { importCases, exportCases: [] };
  const proj = projectOef(mega, { state: init.state });
  if (proj.status !== "ok") return { importCases, exportCases: [] };
  const written = writeOefProjection(proj);
  if (written.status !== "ok") return { importCases, exportCases: [] };
  const reAdmitted = admitOef(written.bytes);
  return { importCases, exportCases: reAdmitted.status === "ok" ? [...new Set(reAdmitted.seen)] : [] };
}

/** Runs the O5 synthetic gate (G1-G3, per-construct proof, and coverage claim). */
export function runOefSyntheticGate(options: OefSyntheticGateOptions = {}): OefSyntheticGateResult {
  const pins = options.pins ?? OEF_INVENTORY_PINS;
  const overrides: Partial<GateCorpus> = { ...(options.script === undefined ? {} : { script: options.script }), ...(options.tamper === undefined ? {} : { tamper: options.tamper }) };
  const gate = runGate(createOefGateSubject(options.faults), buildOefSyntheticCorpus(overrides));
  const standing = inventoryStanding(pins, options.reconciliation), valFaults = schemaValidationFaults(pins, options.schemaValidation);
  const measured = options.importCases !== undefined && options.exportCases !== undefined ? null : measurePerConstruct();
  const importCases = options.importCases ?? measured!.importCases, exportCases = options.exportCases ?? measured!.exportCases;
  const importFaults = coverageFaults(OEF_INVENTORY, importCases), exportFaults = coverageFaults(OEF_INVENTORY, exportCases);
  const reasons: string[] = [];
  if (gate.status !== "ok") reasons.push("gate-failed");
  if (standing.status === "draft") for (const f of standing.faults) reasons.push(f === "absent:reconciliation" ? "missing-reconciliation-record" : f);
  reasons.push(...valFaults);
  if (importFaults.length > 0 || importCases.length !== OEF_INVENTORY.length) reasons.push("per-construct-import-gap");
  if (exportFaults.length > 0 || exportCases.length !== OEF_INVENTORY.length) reasons.push("per-construct-export-gap");
  const counts = { inventoryCount: OEF_INVENTORY.length, importCaseCount: importCases.length, exportCaseCount: exportCases.length };
  const formatCoverage: OefFormatCoverageClaim = reasons.length === 0 ? { status: "asserted", ...counts } : { status: "unasserted", reasons, ...counts };
  return deepFreeze({ gate, inventoryStanding: standing, perConstruct: { ...counts, importFaults, exportFaults }, formatCoverage, claimedOntologyRows: OEF_CLAIMED_ROWS }) as OefSyntheticGateResult;
}
