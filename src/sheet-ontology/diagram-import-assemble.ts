// S7a stages 6–7 (SPEC_EVOL r3.2.1 §1.3, §3.1, §3.4 #5/#12/#23/#25): document and view
// reassembly, the `occ.presentation` bijection and the shape gates. The exact inverse of the
// merged S6 `collectCandidateRows` + `viewHeader`; never imports the export entry.
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import { checkSemanticShape } from "../ontology-guardian/diagram-document-shape.js";
import { checkGovernedViewShape } from "../ontology-guardian/diagram-view-shape.js";
import { isRecord } from "./metamodel-rows.js";
import { toPointer } from "./diagram-export-guards.js";
import { decodeTyped, orderTree } from "./diagram-import-values.js";
import type { DecodedRow, Mk, StageResult } from "./diagram-import-rows.js";
import type { DiagramTabMeta, MetamodelResolver, ResolvedMetamodel, SheetColumn, SheetDiagnostic } from "./types.js";

const TYPED = new Set(["entity", "relation", "port"]), BARE = new Set(["entity", "relation", "constraint"]);
/** §1.3: `view` bucket -> the governed view map it fills. */
const MAPS: Readonly<Record<string, string>> = { group: "groups", occ: "entityOccurrences", pocc: "portOccurrences", rocc: "relationOccurrences", summary: "summaryLabels" };
/** §3.1 `viewHeader`: the header key order the merged export emits, `summaryLabels` last. */
const VIEW_ORDER = ["semanticDocumentId", "revision", "viewSchemaVersion", "filters", "presentation", "summaryLabels"];
/** §1.3: the bucket a key names, and the record type a bare (`entity`/`relation`/`constraint`) key belongs to. */
const rawBucket = (key: string): string => { const cut = key.indexOf(":"); return cut < 1 ? "" : key.slice(0, cut); };
const bucketOf = (row: DecodedRow): string => rawBucket(row.key) === "" ? row.type : rawBucket(row.key);
/** §1.3 `collectCandidateRows`: `entity`, `relation` and `constraint` keep their whole key, others strip `${bucket}:`. */
const mapKeyOf = (key: string): string => (BARE.has(rawBucket(key)) || key.startsWith("layout.") ? key : key.slice(rawBucket(key).length + 1));

/** §2.2: a `derived` column is read-only, so its cell never re-enters `value` (the export author's claim). */
const withoutDerived = (columns: readonly SheetColumn[]): readonly SheetColumn[] => columns.filter((c) => c.mode !== "derived");

/** §1.3: every `typedef:*` row's mapping keyed by its id, as `document.typeDefinitions`. */
export function definitionsOf(rows: readonly DecodedRow[]): Record<string, unknown> {
  const defs: Record<string, unknown> = {};
  for (const row of rows) if (row.key.startsWith("typedef:")) defs[row.key.slice(8)] = { ...row.value, id: row.key.slice(8) };
  return defs;
}

/** §4 stage 6: `document`, its `typeDefinitions` and the two layout payloads, from the non-view rows. */
export function buildDocument(rows: readonly DecodedRow[], primary: ResolvedMetamodel, resolver: MetamodelResolver, meta: DiagramTabMeta, columns: readonly SheetColumn[], mk: Mk): StageResult<{ readonly document: NativeSemanticDocument; readonly readable: readonly DecodedRow[]; readonly layout: Record<string, unknown> }> {
  const defs = definitionsOf(rows), parts: Record<string, Record<string, unknown>> = { entity: {}, relation: {}, port: {}, resource: {} }, extensions: unknown[] = [], layout: Record<string, unknown> = {}, readable: DecodedRow[] = [];
  const sources = new Map(rows.map((r) => [r.key, r.value])), derived = withoutDerived(columns).length !== columns.length;
  for (const row of rows) {
    const bucket = bucketOf(row), mapKey = mapKeyOf(row.key);
    if (row.type === "view" || row.key === "engram.diagram" || bucket === "typedef") continue;
    // §3.2: a relation is decoded from its whole mapping, since the shorthand roles live beside `type`.
    const source = row.type === "relation" ? sources.get(row.key) ?? row.value : {};
    const decoded = TYPED.has(bucket) ? decodeTyped(row, bucket, primary, resolver, defs, source, mk) : { ok: true as const, value: row };
    if (!decoded.ok) return decoded;
    // §1.3 key identity: canonical export strips the inner `id`, so import restores `id := <mapKey>` where the
    // codec does not already write it (`resource` carries an opaque payload); `typedef` is built above.
    if (parts[bucket] !== undefined) parts[bucket]![mapKey] = bucket === "resource" ? { id: mapKey, ...decoded.value.value } : decoded.value.value;
    else if (bucket === "extension") extensions.push(row.value);
    else if (row.type === "constraint") {
      // §1.3: only `layout.hints` / `layout.folds` are declared sections, carried bare by the export.
      if (row.key !== "layout.hints" && row.key !== "layout.folds") return { ok: false, diagnostics: [mk("sheet-invalid-key", row.key, `${row.key} is not a declared constraint section (§1.3)`, "", row.row)] };
      layout[row.key.slice(7)] = row.value;
    } else return { ok: false, diagnostics: [mk("sheet-invalid-key", row.key, `unknown ${row.type} bucket ${bucket} (§1.3)`, "", row.row)] };
    readable.push(decoded.value);
  }
  const document = { documentId: meta.documentId, schemaVersion: meta.schemaVersion, revision: meta.revision, profileRefs: meta.profileRefs ?? [primary.profileId],
    typeDefinitions: defs, entities: parts["entity"]!, relations: parts["relation"]!, ports: parts["port"]!, resources: parts["resource"]!, extensions } as unknown as NativeSemanticDocument;
  // The `derived` claim is checked against the pre-pruning reading, so the padded quantity spelling
  // the merged export emits (RULING-s6-r3 §1) reads as agreement; without one, the rows are that reading.
  const rebuilt = !derived ? readable : rows.filter((r) => TYPED.has(bucketOf(r))).flatMap((row) => {
    const again = decodeTyped(row, bucketOf(row), primary, resolver, defs, sources.get(row.key) ?? row.value, mk);
    return again.ok ? [again.value] : [];
  });
  return { ok: true, value: { document, readable: rebuilt, layout } };
}

/** §1.3 stage 6: `view:<viewId>` plus every `view:*` row into one governed view. */
export function buildView(rows: readonly DecodedRow[], mk: Mk): StageResult<{ readonly view: NativeViewDocument | undefined; readonly version: "1" | "2" }> {
  const views = rows.filter((r) => r.type === "view"), header = views.find((r) => r.key.startsWith("view:")), rowsOf = views.filter((r) => r !== header);
  if (header === undefined) {
    const orphan = rowsOf[0];
    return orphan === undefined ? { ok: true, value: { view: undefined, version: "2" } } : { ok: false, diagnostics: [mk("sheet-dangling-reference", orphan.key, `view row ${orphan.key} has no view:<viewId> header (§1.3)`, "", orphan.row)] };
  }
  // §3.1 `viewHeader`: the export writes `viewSchemaVersion` into the header, but the governed view
  // shape has no such field, so import lifts it onto the bundle (as the export reads `bundle.viewSchemaVersion`).
  const declared = header.value["viewSchemaVersion"];
  if (declared !== undefined && declared !== "1" && declared !== "2") return { ok: false, diagnostics: [mk("sheet-meta-field-invalid", `view:${header.key.slice(5)}`, "viewSchemaVersion must be \"1\" or \"2\" (#18)", "/viewSchemaVersion", header.row)] };
  const version = declared === "1" || declared === "2" ? declared : "2", body = Object.fromEntries(Object.entries(header.value).filter(([k]) => k !== "viewSchemaVersion"));
  const viewId = header.key.slice(5), shape = (subjectRef: string, message: string, path: string, at: number): SheetDiagnostic => mk("sheet-semantic-shape-invalid", subjectRef, message, path, at);
  const presentation = body["presentation"], marker = body["summaryLabels"];
  if (!isRecord(presentation) || !isRecord(presentation["diagram"])) return { ok: false, diagnostics: [shape(viewId, "view header needs presentation.diagram (§1.3)", "/presentation/diagram", header.row)] };
  const diagram = presentation["diagram"] as Record<string, unknown>, entities: Record<string, unknown> = {};
  // §1.3: occurrence presentations live on `occ:*` rows, never inline on the header.
  if (isRecord(diagram["entities"]) && Object.keys(diagram["entities"]).length > 0) return { ok: false, diagnostics: [shape(viewId, "an inline presentation.diagram.entities is refused (§1.3)", "/presentation/diagram/entities", header.row)] };
  const filled: Record<string, [string, unknown][]> = { groups: [], entityOccurrences: [], portOccurrences: [], relationOccurrences: [], summaryLabels: [] };
  for (const row of rowsOf) {
    const bucket = rawBucket(row.key), id = mapKeyOf(row.key), slot = MAPS[bucket], inner = row.value["id"];
    if (slot === undefined) return { ok: false, diagnostics: [mk("sheet-invalid-key", row.key, `unknown view bucket ${bucket} (§1.3)`, "", row.row)] };
    // §1.3: identity is `id := mapKey` for every bucket; the merged export strips the inner `id`, so an
    // absent one reads the map key and only a *different* one refuses.
    if (inner !== undefined && inner !== id) return { ok: false, diagnostics: [mk("sheet-invalid-key", String(inner), "inner id differs from the map key (§1.3)", bucket === "summary" ? "/summaryLabels" : "", row.row)] };
    if (bucket === "summary" && marker !== undefined) return { ok: false, diagnostics: [shape(id, "summaryLabels: {} marker alongside a summary row (§1.3)", "/summaryLabels", row.row)] };
    const { id: _inner, presentation: view, ...rest } = row.value as Record<string, unknown>;
    void _inner;
    if (bucket === "occ" && view !== undefined) entities[id] = view;
    filled[slot]!.push([id, orderTree({ ...rest, id })]);
  }
  // §3.1: the header keeps its own fields, then every rebuilt map; the governed shape guard requires
  // `entityOccurrences`/`relationOccurrences`/`portOccurrences`/`groups` to be present, and a view with
  // zero occurrences of a kind is an empty map, never a missing one.
  const maps = Object.fromEntries(REQUIRED_MAPS.map((k) => [k, Object.fromEntries(filled[k]!)]));
  const empty = marker !== undefined || Object.keys(maps["summaryLabels"] as object).length > 0;
  const view = { ...body, viewId, ...maps, presentation: { ...presentation, diagram: { ...diagram, entities } } };
  const order = [...VIEW_ORDER.filter((k) => k !== "summaryLabels"), ...(empty ? ["summaryLabels"] : [])];
  return { ok: true, value: { view: orderTree(view, order) as unknown as NativeViewDocument, version } };
}

/** §3.1 `viewRecord`: the view maps `checkGovernedViewShape` always requires, in header order. */
const REQUIRED_MAPS: readonly string[] = ["groups", "entityOccurrences", "portOccurrences", "relationOccurrences", "summaryLabels"];


/** §3.1 stage 7: `checkSemanticShape`, `semanticDocumentId`, then `checkGovernedViewShape` at the declared version. */
export function shapeGuard(document: NativeSemanticDocument, view: NativeViewDocument | undefined, version: string, mk: Mk): readonly SheetDiagnostic[] {
  const bad = checkSemanticShape(document);
  if (bad !== null) return [mk("sheet-semantic-shape-invalid", "", `document fails checkSemanticShape at ${bad}`, toPointer(bad))];
  if (view === undefined) return [];
  const failed = checkGovernedViewShape(version, view);
  return failed !== null ? [mk("sheet-semantic-shape-invalid", String(view.viewId), `view fails checkGovernedViewShape at ${failed}`, toPointer(failed))] : [];
}

/** §3.2 stage 7: `view.semanticDocumentId === document.documentId` (#25) and no dangling endpoint. */
export function crossCheck(document: NativeSemanticDocument, view: NativeViewDocument | undefined, mk: Mk): readonly SheetDiagnostic[] {
  // §3.2: forward references are legal, so a relation endpoint is resolved against the finished
  // `document.entities`; a target no `entity:*` row declares refuses at its own RFC 6901 pointer.
  const entities = document.entities as unknown as Readonly<Record<string, unknown>>, dangling: SheetDiagnostic[] = [];
  for (const [key, relation] of Object.entries(document.relations as unknown as Readonly<Record<string, { readonly endpoints?: readonly { readonly role: string; readonly target: string }[] }>>)) {
    for (const endpoint of relation.endpoints ?? []) {
      if (!Object.hasOwn(entities, endpoint.target)) dangling.push(mk("sheet-attribute-codec-error", `relation|${key}`, `endpoint ${endpoint.role} targets ${endpoint.target}, which no entity row declares (§3.2)`, toPointer(`relations/${key}/${endpoint.role}`)));
    }
  }
  if (dangling.length > 0) return dangling;
  if (view === undefined || view.semanticDocumentId === document.documentId) return [];
  return [mk("sheet-semantic-shape-invalid", document.documentId, `view binds a foreign semanticDocumentId, not ${document.documentId} (#25)`, "/semanticDocumentId")];
}
