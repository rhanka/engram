// S7a stages 6–7 (SPEC_EVOL r3.2.1 §1.3, §3.1, §3.4 #5/#12/#23/#25): document and view
// reassembly, the `occ.presentation` bijection and the shape gates. The exact inverse of the
// merged S6 `collectCandidateRows` + `viewHeader`; never imports the export entry.
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import { checkSemanticShape, checkSemanticShape0xy } from "../ontology-guardian/diagram-document-shape.js";
import { checkGovernedViewShape } from "../ontology-guardian/diagram-view-shape.js";
import { isRecord } from "./metamodel-rows.js";
import { toPointer } from "./diagram-export-guards.js";
import { decodeTyped, orderTree, ptr } from "./diagram-import-values.js";
import { bucketOfRow } from "./diagram-import-rows.js";
import type { DecodedRow, Mk, StageResult } from "./diagram-import-rows.js";
import type { DiagramTabMeta, MetamodelResolver, ProfileMap, ResolvedMetamodel, SheetDiagnostic } from "./types.js";

const TYPED = new Set(["entity", "relation", "port"]);
/** §1.3: `view` bucket -> the governed view map it fills. */
const MAPS: Readonly<Record<string, string>> = { group: "groups", occ: "entityOccurrences", pocc: "portOccurrences", rocc: "relationOccurrences", summary: "summaryLabels" };
/** §3.1 `viewHeader`: the header key order the merged export emits, `summaryLabels` last. */
const VIEW_ORDER = ["semanticDocumentId", "revision", "viewSchemaVersion", "filters", "presentation", "summaryLabels"];
/** §3.1: the maps the governed shape guard always requires, in header order (`summaryLabels` optional). */
export const REQUIRED_MAPS: readonly string[] = ["groups", "entityOccurrences", "portOccurrences", "relationOccurrences"];

/** M-12: own-property-safe map store — a `__proto__` remainder must not hit the prototype setter. */
const setOwn = (o: Record<string, unknown>, k: string, v: unknown): void => { Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true }); };

/** §1.3/B-10: every `typedef:*` meta row's mapping keyed by its id, as `document.typeDefinitions` (bucket-scoped, never key-prefix alone). */
export function definitionsOf(rows: readonly DecodedRow[]): Record<string, unknown> {
  const defs: Record<string, unknown> = {};
  for (const row of rows) { const t = bucketOfRow(row.type, row.key); if (t?.bucket === "typedef") setOwn(defs, t.mapKey, { ...row.value, id: t.mapKey }); }
  return defs;
}

/** §1.3: the extension table in `0000..n-1` order; a gap, a duplicate or a non-pad4 index refuses `sheet-invalid-key`. */
function extensionsOf(rows: readonly DecodedRow[]): StageResult<unknown[]> {
  const listed = rows.flatMap((r) => { const t = bucketOfRow(r.type, r.key); return t?.bucket === "extension" ? [{ index: t.mapKey, row: r }] : []; });
  const bad = listed.find((x) => !/^[0-9]{4}$/.test(x.index)), sorted = [...listed].sort((a, b) => Number(a.index) - Number(b.index));
  const gap = sorted.findIndex((x, i) => Number(x.index) !== i);
  const offender = bad ?? (gap < 0 ? undefined : sorted[gap]);
  if (offender === undefined) return { ok: true, value: sorted.map((x) => x.row.value) };
  const msg = `extension index ${offender.index} is not the contiguous pad4 index §1.3 requires`;
  return { ok: false, diagnostics: [{ origin: "engram", severity: "error", code: "sheet-invalid-key", nativeCode: "sheet-invalid-key", path: "", subjectRef: "extension", message: msg, row: offender.row.row, column: 2 }] };
}

/** §4 stage 6: `document`, its `typeDefinitions` and the two layout payloads, from the non-view rows. */
export function buildDocument(rows: readonly DecodedRow[], primary: ResolvedMetamodel, resolver: MetamodelResolver, profiles: ProfileMap, meta: DiagramTabMeta, mk: Mk): StageResult<{ readonly document: NativeSemanticDocument; readonly layout: Record<string, unknown> }> {
  const defs = definitionsOf(rows), parts: Record<string, Record<string, unknown>> = { entity: {}, relation: {}, port: {}, resource: {} }, layout: Record<string, unknown> = {};
  const sources = new Map(rows.map((r) => [`${r.type}\u0000${r.key}`, r.value]));
  const ext = extensionsOf(rows);
  if (!ext.ok) return ext;
  for (const row of rows) {
    const target = bucketOfRow(row.type, row.key);
    if (target === null) return { ok: false, diagnostics: [mk("sheet-invalid-key", row.key, `unknown ${row.type} bucket for ${row.key} (§1.3)`, "", row.row)] };
    const bucket = target.bucket;
    if (row.type === "view" || bucket === "marker" || bucket === "typedef" || bucket === "extension") continue;
    // §3.2: a relation is decoded from its whole mapping, since the shorthand roles live beside `type`.
    const source = row.type === "relation" ? sources.get(`${row.type}\u0000${row.key}`) ?? row.value : {};
    const decoded = TYPED.has(bucket) ? decodeTyped(row, bucket, primary, resolver, profiles, defs, source, mk) : { ok: true as const, value: row };
    if (!decoded.ok) return decoded;
    // §1.3 key identity: canonical export strips the inner `id`, so import restores `id := <mapKey>` where the
    // codec does not already write it (`resource` carries an opaque payload); `typedef` is built above.
    if (parts[bucket] !== undefined) setOwn(parts[bucket]!, target.mapKey, bucket === "resource" ? { id: target.mapKey, ...decoded.value.value } : decoded.value.value);
    else if (row.type === "constraint") layout[row.key.slice(7)] = row.value;
  }
  const document = { documentId: meta.documentId, schemaVersion: meta.schemaVersion, revision: meta.revision, profileRefs: meta.profileRefs ?? [primary.profileId],
    typeDefinitions: defs, entities: parts["entity"]!, relations: parts["relation"]!, ports: parts["port"]!, resources: parts["resource"]!, extensions: ext.value } as unknown as NativeSemanticDocument;
  return { ok: true, value: { document, layout } };
}

/**
 * §1.3 stage 6: `view:<viewId>` plus every `view:*` row into one governed view. `summaryLabels` stays
 * absent unless the header carries the `{}` marker or a `summary:*` row exists; `presentation.diagram`
 * stays absent when the header omits it, and `diagram.entities` is filled only from `occ:*.presentation`.
 */
export function buildView(rows: readonly DecodedRow[], mk: Mk): StageResult<{ readonly view: NativeViewDocument | undefined; readonly version: "1" | "2" }> {
  const views = rows.filter((r) => r.type === "view"), header = views.find((r) => r.key.startsWith("view:")), rowsOf = views.filter((r) => r !== header);
  if (header === undefined) {
    const orphan = rowsOf[0];
    return orphan === undefined ? { ok: true, value: { view: undefined, version: "2" } } : { ok: false, diagnostics: [mk("sheet-dangling-reference", orphan.key, `view row ${orphan.key} has no view:<viewId> header (§1.3)`, "", orphan.row)] };
  }
  const viewId = header.key.slice(5);
  if (viewId === "") return { ok: false, diagnostics: [mk("sheet-invalid-key", header.key, "empty viewId after view: (§1.3)", "", header.row)] };
  // M-10/B-1: `viewId` and `id` are checked independently — a matching one never masks a differing other.
  for (const field of ["viewId", "id"]) {
    const inner = header.value[field];
    if (inner !== undefined && inner !== viewId) return { ok: false, diagnostics: [mk("sheet-invalid-key", String(inner), `inner ${field} differs from view:<viewId> (§1.3)`, `/${field}`, header.row)] };
  }
  // §3.1 `viewHeader`: the export writes `viewSchemaVersion` into the header, but the governed view
  // shape has no such field, so import lifts it onto the bundle (as the export reads `bundle.viewSchemaVersion`).
  const declared = header.value["viewSchemaVersion"];
  if (declared !== undefined && declared !== "1" && declared !== "2") return { ok: false, diagnostics: [mk("sheet-meta-field-invalid", `view:${viewId}`, "viewSchemaVersion must be \"1\" or \"2\" (#18)", "/viewSchemaVersion", header.row)] };
  const version = declared === "1" || declared === "2" ? declared : "2";
  const body = Object.fromEntries(Object.entries(header.value).filter(([k]) => !["viewSchemaVersion", "id", "viewId", "summaryLabels"].includes(k)));
  const shape = (subjectRef: string, message: string, path: string, at: number): SheetDiagnostic => mk("sheet-semantic-shape-invalid", subjectRef, message, path, at);
  const presentation = body["presentation"], marker = header.value["summaryLabels"];
  // §1.3: the marker is `{}` or absent; a non-empty (or non-mapping) inline map refuses.
  if (marker !== undefined && (!isRecord(marker) || Object.keys(marker).length > 0)) return { ok: false, diagnostics: [shape(viewId, "inline summaryLabels must be omitted or empty {} (§1.3)", "/summaryLabels", header.row)] };
  if (!isRecord(presentation)) return { ok: false, diagnostics: [shape(viewId, "view header needs presentation (§1.3)", "/presentation", header.row)] };
  const rawDiagram = presentation["diagram"];
  if (rawDiagram !== undefined && !isRecord(rawDiagram)) return { ok: false, diagnostics: [shape(viewId, "presentation.diagram must be a mapping (§1.3)", "/presentation/diagram", header.row)] };
  const diagram = isRecord(rawDiagram) ? rawDiagram : undefined, entities: Record<string, unknown> = {};
  if (diagram !== undefined && Object.hasOwn(diagram, "entities")) return { ok: false, diagnostics: [shape(viewId, "an inline presentation.diagram.entities is refused (§1.3)", "/presentation/diagram/entities", header.row)] };
  const filled: Record<string, [string, unknown][]> = { groups: [], entityOccurrences: [], portOccurrences: [], relationOccurrences: [], summaryLabels: [] };
  for (const row of rowsOf) {
    const target = bucketOfRow(row.type, row.key), bucket = target?.bucket ?? "", id = target?.mapKey ?? "", slot = MAPS[bucket], inner = row.value["id"];
    if (target === null || slot === undefined) return { ok: false, diagnostics: [mk("sheet-invalid-key", row.key, `invalid view key ${row.key} (§1.3)`, "", row.row)] };
    if (inner !== undefined && inner !== id) return { ok: false, diagnostics: [mk("sheet-invalid-key", String(inner), "inner id differs from the map key (§1.3)", bucket === "summary" ? "/summaryLabels" : "", row.row)] };
    if (bucket === "summary" && marker !== undefined) return { ok: false, diagnostics: [shape(id, "summaryLabels: {} marker alongside a summary row (§1.3)", "/summaryLabels", row.row)] };
    const { id: _inner, presentation: occPres, ...rest } = row.value as Record<string, unknown>;
    void _inner;
    if (bucket === "occ" && occPres !== undefined) {
      if (diagram === undefined) return { ok: false, diagnostics: [shape(id, "occ presentation requires view presentation.diagram (§1.3)", "/presentation/diagram", row.row)] };
      setOwn(entities, id, occPres);
    }
    filled[slot]!.push([id, orderTree({ ...rest, id })]);
  }
  const maps = Object.fromEntries(REQUIRED_MAPS.map((k) => [k, Object.fromEntries(filled[k]!)]));
  const hasSummaries = marker !== undefined || filled["summaryLabels"]!.length > 0;
  const rebuiltPres = diagram === undefined ? presentation : { ...presentation, diagram: { ...diagram, entities } };
  const view = { ...body, viewId, ...maps, ...(hasSummaries ? { summaryLabels: Object.fromEntries(filled["summaryLabels"]!) } : {}), presentation: rebuiltPres };
  const order = [...VIEW_ORDER.filter((k) => k !== "summaryLabels"), ...(hasSummaries ? ["summaryLabels"] : [])];
  return { ok: true, value: { view: orderTree(view, order) as unknown as NativeViewDocument, version } };
}

/** §3.1 stage 7: `checkSemanticShape`, `semanticDocumentId`, then `checkGovernedViewShape` at the declared version. */
export function shapeGuard(document: NativeSemanticDocument, view: NativeViewDocument | undefined, version: string, mk: Mk, current = false): readonly SheetDiagnostic[] {
  const bad = current ? checkSemanticShape0xy(document) : checkSemanticShape(document);
  if (bad !== null) return [mk("sheet-semantic-shape-invalid", "", `document fails checkSemanticShape at ${bad}`, toPointer(bad))];
  if (view === undefined) return [];
  const failed = checkGovernedViewShape(version, view);
  return failed !== null ? [mk("sheet-semantic-shape-invalid", String(view.viewId), `view fails checkGovernedViewShape at ${failed}`, toPointer(failed))] : [];
}

/** §3.2 stage 7: `view.semanticDocumentId === document.documentId` (#25) and no dangling endpoint. */
export function crossCheck(document: NativeSemanticDocument, view: NativeViewDocument | undefined, mk: Mk, targets: object = document.entities): readonly SheetDiagnostic[] {
  // §3.2: forward references are legal, so a relation endpoint is resolved against the finished
  // `document.entities`; a target no `entity` row declares refuses at its own RFC 6901 pointer.
  const dangling: SheetDiagnostic[] = [];
  for (const [key, relation] of Object.entries(document.relations as unknown as Readonly<Record<string, { readonly endpoints?: readonly { readonly role: string; readonly target: string }[] }>>)) {
    for (const endpoint of relation.endpoints ?? []) {
      if (!Object.hasOwn(targets, endpoint.target)) dangling.push(mk("sheet-attribute-codec-error", `relation|${key}`, `endpoint ${endpoint.role} targets ${endpoint.target}, which no entity row declares (§3.2)`, ptr("relations", key, endpoint.role)));
    }
  }
  if (dangling.length > 0) return dangling;
  if (view === undefined || view.semanticDocumentId === document.documentId) return [];
  return [mk("sheet-semantic-shape-invalid", document.documentId, `view binds a foreign semanticDocumentId, not ${document.documentId} (#25)`, "/semanticDocumentId")];
}
