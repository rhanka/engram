// engram.sparx-carrier/0.1 — the reference-model carrier inside a Sparx export: its shape (D1, D2).
// One carrier per file, sealed at the model root under the reserved name plus a header marker.
// The projection and its one-to-one (B4) live here; sealing is sparx-carrier-seal.ts, reading
// sparx-carrier-read.ts. Design: NOTE-sparx-carrier.md r3 §D1/§D2, D7 lot L1.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import { isRecord } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { DIGEST_PATTERN, OCCURRENCE_KEY_PATTERN, occurrenceKey } from "./keys.js";
import type { KeyedTuple } from "./keys.js";
import type { PivotCarrier } from "./carrier.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "./carrier-projection.js";
import { mismatch } from "./carrier-types.js";
import type { PivotViewEdge } from "./contract-fields.js";

export const SPARX_CARRIER_NAME = "engram-carrier";
/** The first whitespace-separated token of the notes or documentation text (D1). */
export const SPARX_CARRIER_MARKER = "engram-carrier/0.1";
export const SPARX_ENVELOPE_FORMAT = "engram.sparx-carrier/0.1";
export const SPARX_VIEW_PREIMAGE = "engram.sparx-view/0.1";
export const SPARX_CODEC_ID = "sparx";
export const SPARX_FRAME = "sparx-model";
export const SPARX_FRAME_COLUMNS = 76;
/** D3: what the carrier does not cover, sealed in the envelope and printed by every report. */
export const SPARX_NOT_COVERED = Object.freeze(["metadata.provenance", "metadata.promotedKeys", "metadata.descriptionSync", "geometry", "placements", "view.membership"] as const);
export const ROW_FIELDS = Object.freeze(["engram_id", "kind", "engram_hash"] as const);
export const SPARX_ENVELOPE_FIELDS = Object.freeze(["format", "carrier", "rows", "notCovered", "envelopeDigest"] as const);

export type SparxRecordKind = "element" | "connector";
export interface SparxCarrierRow { readonly engram_id: string; readonly kind: SparxRecordKind; readonly engram_hash: string }
export interface SparxRowInput { readonly recordRef: string; readonly kind: SparxRecordKind; readonly engram_hash: string }
export interface SparxSealInput { readonly semanticSubgraph: CarrierSemanticSubgraph; readonly rows: readonly SparxRowInput[] }
export interface SparxCarrierEnvelope { readonly format: typeof SPARX_ENVELOPE_FORMAT; readonly carrier: PivotCarrier; readonly rows: readonly SparxCarrierRow[]; readonly notCovered: readonly string[]; readonly envelopeDigest: string }
export type SparxSeal = { readonly status: "ok"; readonly envelope: SparxCarrierEnvelope } | Refused;
export type SparxRead = { readonly status: "ok"; readonly envelope: SparxCarrierEnvelope } | { readonly status: "unverified"; readonly diagnostics: readonly CodecDiagnostic[] } | { readonly status: "missing" };
export type SparxVerification = Exclude<SparxRead, { readonly status: "missing" }>;

interface RecordRef { readonly id: string; readonly kind: SparxRecordKind }
export interface Projection { readonly records: readonly RecordRef[]; readonly keys: ReadonlyMap<string, string>; readonly view: CarrierViewDocument; readonly tuples: readonly KeyedTuple[] }

/** B1: `sparx-model/` over the preimage marker and the record ids in code-point order. */
export function sparxViewId(ids: readonly string[]): string {
  return `${SPARX_FRAME}/${digestOfPreimage([SPARX_VIEW_PREIMAGE, ...[...ids].sort(compareCodePoints)]).slice(0, 32)}`;
}

/** D3: `role` is the mappers' positional `source` then `target`, or the model carries no claim. */
export function rolesAgree(semantic: CarrierSemanticSubgraph): boolean {
  return semantic.relations.every((relation) => relation.ends[0]?.role === "source" && relation.ends[1]?.role === "target");
}

/** B4: one key per record, one node or edge per key, one tuple per key; undefined when two records share an id. */
export function projectOf(semantic: CarrierSemanticSubgraph): Projection | undefined {
  const records: RecordRef[] = [
    ...semantic.entities.map((entity) => ({ id: entity.id, kind: "element" as const })),
    ...semantic.relations.map((relation) => ({ id: relation.id, kind: "connector" as const })),
  ];
  const viewId = sparxViewId(records.map((record) => record.id));
  const keys = new Map<string, string>();
  for (const record of records) {
    const derived = occurrenceKey({ viewId, recordRef: record.id, n: 0 });
    if (derived.status !== "ok" || keys.has(record.id)) return undefined;
    keys.set(record.id, derived.key);
  }
  const edges: PivotViewEdge[] = [];
  for (const relation of semantic.relations) {
    const occurrence = keys.get(relation.id);
    const ends = relation.ends.map((end) => ({ role: end.role, occurrence: keys.get(end.entity) ?? "" }));
    if (occurrence === undefined || ends.some((end) => end.occurrence === "")) return undefined;
    edges.push({ occurrence, relation: relation.id, ends: [ends[0]!, ends[1]!] });
  }
  edges.sort((left, right) => compareCodePoints(left.occurrence, right.occurrence));
  const nodes = semantic.entities.map((entity) => keys.get(entity.id)!);
  const view: CarrierViewDocument = { viewId, nodes: [...nodes].sort(compareCodePoints), edges };
  const tuples = [...keys.entries()].map(([recordRef, key]) => ({ key, viewId, recordRef, n: 0 }))
    .sort((left, right) => compareCodePoints(left.key, right.key));
  return { records, keys, view, tuples };
}

/** B4: one row per record, one record per row, kinds agreeing — a gap or a surplus is refused here. */
export function checkRows(rows: readonly unknown[], projection: Projection): CodecDiagnostic[] {
  const expected = new Map<string, SparxRecordKind>();
  for (const record of projection.records) {
    const key = projection.keys.get(record.id);
    if (key !== undefined) expected.set(key, record.kind);
  }
  const diags: CodecDiagnostic[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const path = `rows[${index}]`;
    if (!isRecord(row) || Object.keys(row).length !== ROW_FIELDS.length || !ROW_FIELDS.every((field) => Object.hasOwn(row, field))) {
      diags.push(mismatch(path, "a row is exactly engram_id, kind and engram_hash")); return;
    }
    const id = row.engram_id;
    if (typeof id !== "string" || !OCCURRENCE_KEY_PATTERN.test(id)) { diags.push(mismatch(`${path}.engram_id`, "engram_id is a minted occurrence key")); return; }
    if (seen.has(id)) { diags.push(mismatch(`${path}.engram_id`, "one key names two records")); return; }
    seen.add(id);
    if (typeof row.engram_hash !== "string" || !DIGEST_PATTERN.test(row.engram_hash)) {
      diags.push(mismatch(`${path}.engram_hash`, "engram_hash is 64 lower-case hex")); return;
    }
    const wanted = expected.get(id);
    if (wanted === undefined) { diags.push(mismatch(`${path}.engram_id`, "the row names no semantic record")); return; }
    if (row.kind !== wanted) diags.push(mismatch(`${path}.kind`, `the row claims ${String(row.kind)} where the semantic entry is ${wanted}`));
  });
  if (seen.size !== expected.size || rows.length !== expected.size) {
    diags.push(mismatch("rows", "rows, semantic records, tuples and view occurrences are one-to-one"));
  }
  return diags;
}
