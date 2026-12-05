import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { assertionIdentityOf, assertSupportedGraphFormat, createGraph, edgeKey, GRAPH_FORMAT_VERSION, legacyObservationFromRawLink, mergeEdgeEvidenceAll, type SerializedGraphData } from "./graph.js";
import { compareCodeUnits } from "./graph-json-serialization.js";
import { enforceMemoryFreshnessForSurface } from "./graph-memory-projection.js";
import { assertGraphJsonFileSize } from "./graph-size-guard.js";
import { toJsonValue, type JsonValue } from "./json-value.js";
import { canonicalBytes } from "./ontology-guardian/canonical.js";

export const SHEETS_PROJECTION_SCHEMA = "engram.sheets-projection/v1" as const;
export type SheetCellMap = { text: string; number: number; boolean: boolean; json: string; datetime: string; null: null };
export type SheetColumnType = Exclude<keyof SheetCellMap, "null">;
export type SheetCell<K extends keyof SheetCellMap = keyof SheetCellMap> = { [P in K]: { readonly type: P; readonly value: SheetCellMap[P] } }[K];
export interface SheetColumnSpec { readonly name: string; readonly type: SheetColumnType; readonly nullable: boolean; }

const col = (name: string, type: SheetColumnType, nullable = true): SheetColumnSpec => ({ name, type, nullable });
export const ENTITIES_COLUMNS: readonly SheetColumnSpec[] = Object.freeze([col("id", "text", false), col("label", "text", false), col("file_type", "text"), col("source_file", "text"), col("node_type", "text"), col("registry_id", "text"), col("record_id", "text"), col("props_json", "json", false)]);
export const RELATIONS_COLUMNS: readonly SheetColumnSpec[] = Object.freeze([col("relation_key", "text", false), col("source", "text", false), col("target", "text", false), col("type", "text", false), col("confidence", "text"), col("confidence_score", "number"), col("weight", "number"), col("observation_count", "number", false), col("source_file", "text"), col("provenance_handle", "text"), col("props_json", "json", false)]);
export const ENTITY_PROPS_ALLOWLIST: readonly string[] = Object.freeze(["source_location", "aliases", "status", "previous_status", "review_status", "community", "community_name", "confidence", "registry_partition", "registry_refs", "citation_count", "confidence_handle", "provenance_handle"]);
export const RELATION_PROPS_ALLOWLIST: readonly string[] = Object.freeze(["source_location", "status", "review_status", "assertion_basis", "derivation_method", "derivation_methods", "confidence_handle", "t", "t_end"]);

export interface EntityRow {
  readonly key: string;
  readonly cells: { readonly id: SheetCell<"text">; readonly label: SheetCell<"text">; readonly file_type: SheetCell<"text" | "null">; readonly source_file: SheetCell<"text" | "null">; readonly node_type: SheetCell<"text" | "null">; readonly registry_id: SheetCell<"text" | "null">; readonly record_id: SheetCell<"text" | "null">; readonly props_json: SheetCell<"json">; };
}
export interface RelationRow {
  readonly key: string;
  readonly cells: { readonly relation_key: SheetCell<"text">; readonly source: SheetCell<"text">; readonly target: SheetCell<"text">; readonly type: SheetCell<"text">; readonly confidence: SheetCell<"text" | "null">; readonly confidence_score: SheetCell<"number" | "null">; readonly weight: SheetCell<"number" | "null">; readonly observation_count: SheetCell<"number">; readonly source_file: SheetCell<"text" | "null">; readonly provenance_handle: SheetCell<"text" | "null">; readonly props_json: SheetCell<"json">; };
}
export interface SheetsProjectionV1 {
  readonly schema: typeof SHEETS_PROJECTION_SCHEMA;
  readonly graph_format: string;
  readonly directed: boolean;
  readonly multigraph: boolean;
  readonly topology_signature: string | null;
  readonly counts: { readonly entities: number; readonly relations: number; readonly dropped_links: number };
  readonly tables: {
    readonly Entities: { readonly primary_key: readonly ["id"]; readonly columns: readonly SheetColumnSpec[]; readonly rows: readonly EntityRow[] };
    readonly Relations: { readonly primary_key: readonly ["source", "target", "type"]; readonly columns: readonly SheetColumnSpec[]; readonly rows: readonly RelationRow[] };
  };
}

const textCell = (value: string): SheetCell<"text"> => ({ type: "text", value });
const numCell = (value: number): SheetCell<"number"> => ({ type: "number", value: Object.is(value, -0) ? 0 : value });
const nullCell = (): SheetCell<"null"> => ({ type: "null", value: null });
const optText = (v: unknown): SheetCell<"text" | "null"> => (typeof v === "string" && v.length > 0 ? textCell(v) : nullCell());
const optNum = (v: unknown): SheetCell<"number" | "null"> => (typeof v === "number" && Number.isFinite(v) ? numCell(v) : nullCell());

function pickProps(attrs: Record<string, unknown>, allowlist: readonly string[]): SheetCell<"json"> {
  const out: Record<string, JsonValue> = {};
  for (const key of allowlist) {
    if (!Object.prototype.hasOwnProperty.call(attrs, key) || attrs[key] === undefined) continue;
    const projected = toJsonValue(attrs[key]);
    if (projected.ok) out[key] = projected.value;
  }
  return { type: "json", value: canonicalBytes(out) };
}

export interface SheetsProjectionOptions { readonly memoryHighWaterCursor?: string; }

export function projectGraphToSheets(raw: SerializedGraphData, options?: SheetsProjectionOptions): SheetsProjectionV1 {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("projectGraphToSheets: graph payload must be an object");
  if ("schema" in raw && (raw as { schema?: unknown }).schema !== undefined) {
    throw new Error(`projectGraphToSheets: expected graph payload, got schema ${String((raw as { schema?: unknown }).schema)}`);
  }
  assertSupportedGraphFormat(raw as Record<string, unknown>, "projectGraphToSheets");
  if (!Array.isArray(raw.nodes)) throw new Error("projectGraphToSheets: graph.nodes must be an array");
  if (raw.links !== undefined && !Array.isArray(raw.links)) throw new Error("projectGraphToSheets: graph.links must be an array");
  if (raw.edges !== undefined && !Array.isArray(raw.edges)) throw new Error("projectGraphToSheets: graph.edges must be an array");
  const rawLinks = raw.links ?? raw.edges;
  if (!Array.isArray(rawLinks)) throw new Error("projectGraphToSheets: graph.links or graph.edges must be an array");
  if (raw.graph !== undefined && raw.graph !== null && (typeof raw.graph !== "object" || Array.isArray(raw.graph))) {
    throw new Error("projectGraphToSheets: graph.graph metadata must be an object");
  }
  const entityMap = new Map<string, Record<string, unknown>>();
  for (const node of raw.nodes) {
    if (!node || typeof node !== "object" || Array.isArray(node) || node.id === undefined || node.id === null) continue;
    const id = String(node.id);
    if (!id) throw new Error("projectGraphToSheets: empty entity id");
    entityMap.set(id, { ...(entityMap.get(id) ?? {}), ...node });
  }
  const G = createGraph(raw.directed === true);
  if (raw.graph) for (const [k, v] of Object.entries(raw.graph)) G.setAttribute(k, v);
  for (const [id, attrs] of entityMap) G.mergeNode(id, attrs);
  enforceMemoryFreshnessForSurface(G, options?.memoryHighWaterCursor);
  const entities: EntityRow[] = [...entityMap.entries()].sort(([a], [b]) => compareCodeUnits(a, b)).map(([id, attrs]) => ({
    key: id,
    cells: { id: textCell(id), label: textCell(typeof attrs.label === "string" ? attrs.label : id), file_type: optText(attrs.file_type), source_file: optText(attrs.source_file), node_type: optText(attrs.node_type), registry_id: optText(attrs.registry_id), record_id: optText(attrs.registry_record_id), props_json: pickProps(attrs, ENTITY_PROPS_ALLOWLIST) },
  }));
  let droppedLinks = 0;
  const buckets = new Map<string, { src: string; tgt: string; relation: string; items: Record<string, unknown>[] }>();
  for (const link of rawLinks) {
    if (!link || typeof link !== "object" || Array.isArray(link)) { droppedLinks += 1; continue; }
    const { src, tgt, relation } = assertionIdentityOf(link.source, link.target, link);
    if (!entityMap.has(src) || !entityMap.has(tgt)) { droppedLinks += 1; continue; }
    const key = edgeKey(src, tgt, relation);
    const bucket = buckets.get(key) ?? { src, tgt, relation, items: [] };
    bucket.items.push({ ...link, evidence_observations: legacyObservationFromRawLink(link) });
    buckets.set(key, bucket);
  }
  const relations: RelationRow[] = [...buckets.entries()].sort(([a], [b]) => compareCodeUnits(a, b)).map(([key, { src, tgt, relation, items }]) => {
    const merged = mergeEdgeEvidenceAll(null, items);
    const observations = Array.isArray(merged.evidence_observations) ? merged.evidence_observations : [];
    return {
      key,
      cells: Object.fromEntries([["relation_key", textCell(key)], ["source", textCell(src)], ["target", textCell(tgt)], ["type", textCell(relation)], ["confidence", optText(merged.confidence)], ["confidence_score", optNum(merged.confidence_score)], ["weight", optNum(merged.weight)], ["observation_count", numCell(observations.length)], ["source_file", optText(merged.source_file)], ["provenance_handle", optText(merged.provenance_handle)], ["props_json", pickProps(merged, RELATION_PROPS_ALLOWLIST)]]) as RelationRow["cells"],
    };
  });
  return {
    schema: SHEETS_PROJECTION_SCHEMA, graph_format: typeof raw.graph_format === "string" ? raw.graph_format : GRAPH_FORMAT_VERSION,
    directed: raw.directed === true, multigraph: typeof raw.multigraph === "boolean" ? raw.multigraph : true,
    topology_signature: typeof raw.topology_signature === "string" ? raw.topology_signature : null,
    counts: { entities: entities.length, relations: relations.length, dropped_links: droppedLinks },
    tables: {
      Entities: { primary_key: ["id"], columns: ENTITIES_COLUMNS, rows: entities },
      Relations: { primary_key: ["source", "target", "type"], columns: RELATIONS_COLUMNS, rows: relations },
    },
  };
}

export interface EntityRemap { readonly from: string; readonly to: string; readonly provenance: string; }
export type EntityRefResolution = { readonly status: "exact"; readonly entity_id: string } | { readonly status: "remapped"; readonly entity_id: string; readonly from: string; readonly provenance: string } | { readonly status: "unresolved"; readonly original_key: string; readonly reason: "missing" | "ambiguous_remap" };

export function resolveEntityReference(projection: SheetsProjectionV1, originalKey: string, confirmedRemaps: readonly EntityRemap[] = []): EntityRefResolution {
  for (const remap of confirmedRemaps) {
    if (typeof remap.provenance !== "string" || remap.provenance.trim().length === 0) {
      throw new Error("resolveEntityReference: remap provenance must be a non-empty string");
    }
  }
  const ids = new Set(projection.tables.Entities.rows.map((row) => row.key));
  if (ids.has(originalKey)) return { status: "exact", entity_id: originalKey };
  const matches = new Map<string, EntityRemap>();
  for (const remap of confirmedRemaps) if (remap.from === originalKey && ids.has(remap.to)) matches.set(remap.to, remap);
  if (matches.size > 1) return { status: "unresolved", original_key: originalKey, reason: "ambiguous_remap" };
  const [only] = matches.values();
  return only ? { status: "remapped", entity_id: only.to, from: originalKey, provenance: only.provenance } : { status: "unresolved", original_key: originalKey, reason: "missing" };
}
export function toSheetsProjection(graphPath: string, outPath?: string, options?: SheetsProjectionOptions): SheetsProjectionV1 {
  if (!existsSync(graphPath)) throw new Error(`graph file not found: ${graphPath}`);
  if (outPath && (resolve(outPath) === resolve(graphPath) || (existsSync(outPath) && realpathSync(outPath) === realpathSync(graphPath)))) {
    throw new Error(`toSheetsProjection: refusing to overwrite source graph ${graphPath}`);
  }
  assertGraphJsonFileSize(graphPath, "read");
  const projection = projectGraphToSheets(JSON.parse(readFileSync(graphPath, "utf-8")) as SerializedGraphData, options);
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true }); const payload = projection as unknown as Record<string, unknown>;
    assertSupportedGraphFormat(payload, "toSheetsProjection"); writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf-8");
  }
  return projection;
}
