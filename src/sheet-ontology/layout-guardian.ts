// B8 (NOTE §6 row B8, amendment §2): the two guards over one /2 layout. The native guard receives the rejoined legacy
// fields, the resolved boxes and the exact pins; the layout is validated independently of it; the digest covers only the
// graph; and the live r2 lowering demands exact integer geometry, exact route counts and thousandth offsets.
import { canonicalBytes } from "../ontology-guardian/canonical.js"; import { checkSemanticShape } from "../ontology-guardian/diagram-document-shape.js"; import type { NativeSemanticDocument, NativeViewDocument, NativeViewFilter } from "../ontology-guardian/diagram-native-types.js"; import { checkGovernedViewShape } from "../ontology-guardian/diagram-view-shape.js";
import type { LayoutEdgeAssembly } from "./layout-edge.js"; import type { LayoutKeyAssembly } from "./layout-key.js"; import type { LayoutNestingAssembly } from "./layout-nesting.js"; import type { LayoutView } from "./layout-view.js"; import { isRecord } from "./metamodel-rows.js"; import { resolveNativeExactPin, type NativePinBytes, type NativePinClaim } from "./native-exact-pins.js"; import { resolveSheetSelector } from "./sheet-schema-aliases.js"; import type { SheetCryptoPort } from "./types.js";
/** Closed refusals: an unreadable request or view, no exact pin (profile or native view schema), an inline Sheet entity map, a /2 field the governed view has no inverse for, the governed shape, and a value the live lowering loses. */
export type LayoutGuardianRefusal = "invalid-layout-guardian" | "missing-native-pin" | "inline-sheet-entity" | "unrepresentable-native-field" | "native-shape-refused" | "inexact-live-range";
export interface LayoutGuardianFailure { readonly code: LayoutGuardianRefusal; readonly subjectRef: string; readonly row: number } export interface NativePinRequest { readonly claim: NativePinClaim; readonly bytes?: NativePinBytes }
export interface LayoutGuardianRequest { readonly keys: LayoutKeyAssembly; readonly edges: LayoutEdgeAssembly; readonly nesting: LayoutNestingAssembly; readonly view: LayoutView; readonly document: NativeSemanticDocument; readonly version: string; readonly pins: readonly NativePinRequest[]; readonly crypto: SheetCryptoPort; readonly revision?: number; readonly filters?: readonly NativeViewFilter[] }
export type GuardianViewInput = Pick<LayoutGuardianRequest, "keys" | "edges" | "nesting" | "view" | "document" | "revision" | "filters">; export interface LayoutGuardianEvidence { readonly schema: { readonly spelling: string; readonly coordinate: string; readonly digest: string; readonly original: string }; readonly pins: readonly string[] }
export type LayoutGuardianView = { readonly ok: true; readonly view: NativeViewDocument } | { readonly ok: false; readonly code: LayoutGuardianRefusal; readonly subjectRef: string; readonly row: number };
export type LayoutGuardianRun = { readonly ok: true; readonly view: NativeViewDocument; readonly digest: string; readonly evidence: LayoutGuardianEvidence } | { readonly ok: false; readonly failures: readonly LayoutGuardianFailure[]; readonly digest?: string; readonly evidence?: LayoutGuardianEvidence };
const GRAPH_FIELDS = ["documentId", "schemaVersion", "revision", "profileRefs", "typeDefinitions", "entities", "relations", "ports", "resources", "extensions"] as const, HEX64 = /^[0-9a-f]{64}$/;
const whole = (value: unknown): boolean => typeof value === "number" && Number.isSafeInteger(value), own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined);
/** The digest preimage is the semantic graph and nothing else: a layout, a camera or a fold never reaches it, so two layouts of one document agree. */
export function graphDigest(document: unknown, crypto: SheetCryptoPort): string | undefined {
  try { if (!isRecord(document) || typeof crypto?.sha256Hex !== "function") return undefined; const digest = crypto.sha256Hex(canonicalBytes(Object.fromEntries(GRAPH_FIELDS.map((field) => [field, own(document, field)])))); return typeof digest === "string" && HEX64.test(digest) ? digest : undefined;
  } catch { return undefined; } }
/** §2 native guard: legacy fields rejoined, boxes resolved by B5, every /2 field stripped, `diagram.entities` rebuilt from `occ.presentation`. Closed codes, no throw. */
export function guardianNativeView(input: GuardianViewInput): LayoutGuardianView {
  const { keys, edges, nesting, view, document, revision = 0, filters = [] } = input ?? ({} as GuardianViewInput), bad = (code: LayoutGuardianRefusal, subjectRef = "", row = 0): LayoutGuardianView => Object.freeze({ ok: false, code, subjectRef, row });
  if (keys?.ok !== true || edges?.ok !== true || nesting?.ok !== true || !isRecord(view) || !isRecord(document) || keys.viewId !== view.viewId || edges.viewId !== view.viewId || !whole(revision) || revision < 0 || !Array.isArray(filters)) return bad("invalid-layout-guardian");
  const presentation = view.presentation, camera = own(presentation, "camera"), diagram = own(presentation, "diagram");
  if (!isRecord(presentation) || !isRecord(camera) || (diagram !== undefined && !isRecord(diagram))) return bad("invalid-layout-guardian", view.viewId);
  if (isRecord(diagram) && Object.hasOwn(diagram, "entities")) return bad("inline-sheet-entity", "presentation.diagram.entities");
  const entityOccurrences: Record<string, unknown> = {}, shown: Record<string, unknown> = {}, relationOccurrences: Record<string, unknown> = {}, portOccurrences: Record<string, unknown> = {};
  for (const held of nesting.entities) { const source = keys.byKey.get(held.key), group = own(source?.slice.row.value, "group"), z = held.value.z;
    if (source === undefined || source.kind !== "entity" || (held.value.presentation !== undefined && diagram === undefined)) return bad("invalid-layout-guardian", held.id);
    entityOccurrences[held.id] = Object.freeze({ id: held.id, entity: source.recordRef, geometry: Object.freeze({ ...held.value.resolvedBox }), ...(z === undefined ? {} : { z }), ...(group === undefined ? {} : { group }) }); if (held.value.presentation !== undefined) shown[held.id] = held.value.presentation; }
  for (const source of keys.relations) { const edge = edges.edges.get(source.key), ends = own(source.slice.row.value, "endpoints");
    if (edge === undefined || !Array.isArray(ends)) return bad("invalid-layout-guardian", source.id);
    relationOccurrences[source.id] = Object.freeze({ id: source.id, relation: source.recordRef, endpoints: Object.freeze(ends.map((end) => Object.freeze(Object.fromEntries(Object.entries(isRecord(end) ? end : {}).filter(([field]) => field !== "anchor"))))), ...(edge.waypoints === undefined ? {} : { waypoints: edge.waypoints }), ...(edge.strokeStyle === undefined ? {} : { strokeStyle: edge.strokeStyle }) }); }
  for (const [id, port] of Object.entries(view.ports)) { const binding = view.portBindings[id]; if (!isRecord(binding)) return bad("invalid-layout-guardian", id); portOccurrences[id] = Object.freeze({ id, ...binding, ...port }); }
  const groups = Object.fromEntries(Object.entries(view.groups).map(([id, group]) => [id, Object.freeze({ id, label: group.label })])), summaries = Object.keys(view.summaries);
  const state = { camera: Object.freeze({ ...camera }), ...(own(presentation, "grid") === undefined ? {} : { grid: own(presentation, "grid") }), ...(typeof own(presentation, "theme") === "string" ? { theme: own(presentation, "theme") } : {}), ...(diagram === undefined ? {} : { diagram: Object.freeze({ ...diagram, entities: Object.freeze(shown) }) }) };
  if (summaries.length > 0) return bad("unrepresentable-native-field", summaries[0]);
  return Object.freeze({ ok: true, view: Object.freeze({ viewId: view.viewId, semanticDocumentId: document.documentId, revision, entityOccurrences: Object.freeze(entityOccurrences), relationOccurrences: Object.freeze(relationOccurrences), portOccurrences: Object.freeze(portOccurrences), groups: Object.freeze(groups), filters: Object.freeze([...filters]), presentation: Object.freeze(state), ...(view.summaryMarker ? { summaryLabels: Object.freeze({}) } : {}) }) as unknown as NativeViewDocument });
}
/** §3 live r2 lowering: integer geometry, an exact route (two points at least, no repeated consecutive point) and a label offset in exact thousandths. Independent of the governed shape. */
export function liveRanges(keys: LayoutKeyAssembly, nesting: LayoutNestingAssembly, edges: LayoutEdgeAssembly): readonly LayoutGuardianFailure[] {
  const failures: LayoutGuardianFailure[] = [], push = (key: string): void => { const source = keys?.ok === true ? keys.byKey.get(key) : undefined; failures.push(Object.freeze({ code: "inexact-live-range" as const, subjectRef: source?.id ?? key, row: source?.slice.row.row ?? 0 })); };
  if (nesting?.ok === true) for (const held of nesting.entities) { const box = held.value?.resolvedBox; if (![box?.x, box?.y, box?.width, box?.height].every(whole)) push(held.key); }
  if (edges?.ok === true) for (const [key, edge] of edges.edges) { const route = edge.waypoints, exact = route === undefined || (route.length >= 2 && route.every((point, index) => whole(point.x) && whole(point.y) && (index === 0 || point.x !== route[index - 1]?.x || point.y !== route[index - 1]?.y)));
    if (!exact || (edge.labels ?? []).some((label) => !whole(label.t * 1000))) push(key); }
  return Object.freeze(failures);
}
/** §2: the exact pins and the native view selector come first (never the Sheet marker), the two guards then run independently, and a graph that cannot be digested admits nothing. */
export function runLayoutGuardian(request: LayoutGuardianRequest): LayoutGuardianRun {
  const failures: LayoutGuardianFailure[] = [], push = (code: LayoutGuardianRefusal, subjectRef = "", row = 0): void => { failures.push(Object.freeze({ code, subjectRef, row })); };
  const digest = graphDigest(request?.document, request?.crypto); if (digest === undefined) return Object.freeze({ ok: false, failures: Object.freeze([Object.freeze({ code: "invalid-layout-guardian" as const, subjectRef: "", row: 0 })]) });
  const pins = Array.isArray(request.pins) ? request.pins : [], refs: string[] = [], selector = resolveSheetSelector({ family: "view", spelling: String(request.version) }), native = selector.ok ? (selector.sourceTuple ?? []).join(".") : "";
  if (pins.length === 0) push("missing-native-pin"); if (!selector.ok) push("missing-native-pin", String(request.version));
  for (const held of pins) { const resolved = resolveNativeExactPin(held?.claim, request.crypto, held?.bytes); if (resolved.ok) refs.push(resolved.pin.qualifiedRef); else push("missing-native-pin", `${held?.claim?.metamodel}|${held?.claim?.ref}`); }
  const evidence = selector.ok ? Object.freeze({ schema: Object.freeze({ spelling: native, coordinate: selector.coordinate, digest: selector.digest ?? "", original: selector.original ?? "" }), pins: Object.freeze(refs) }) : undefined;
  const rebuilt = guardianNativeView(request);
  if (!rebuilt.ok) push(rebuilt.code, rebuilt.subjectRef, rebuilt.row);
  else { const document = checkSemanticShape(request.document), shape = selector.ok ? checkGovernedViewShape(native, rebuilt.view) : null; if (document !== null) push("native-shape-refused", document); if (shape !== null) push("native-shape-refused", shape); }
  for (const failure of liveRanges(request.keys, request.nesting, request.edges)) failures.push(failure);
  return failures.length === 0 && rebuilt.ok && evidence !== undefined ? Object.freeze({ ok: true, view: rebuilt.view, digest, evidence: evidence as LayoutGuardianEvidence }) : Object.freeze({ ok: false, failures: Object.freeze(failures), digest, ...(evidence === undefined ? {} : { evidence }) });
}
