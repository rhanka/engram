// archi@2 view admission + V1 (ENGRAM r3 D1, r4 §3.7 V1–V6, PLAN §3 D-b). Reads only rule-sheet data.
import { sortDiagnostics, type EngramDiagnostic } from "./diagnostics.js";
import type { NativeSemanticDocument, NativeSemanticDocument0xy, NativeViewDocument } from "./diagram-native-types.js";
import type { Archi2DiagnosticCode } from "./archi2-codes.js";
import type { ARCHI2_DOSSIER_DESCRIPTOR, ARCHI_DOSSIER_DESCRIPTOR_0_1_0 } from "./archi2-rules.js";
import { archi2ProfileRef } from "./archi2-ownership.js";
type Document = NativeSemanticDocument | NativeSemanticDocument0xy;
type Entity = Document["entities"][string];
type Relation = NativeSemanticDocument["relations"][string];
/** proposed: closed viewKind enum incl. `component` (ENGRAM D1; D-b: authority is `options.viewKind`). */
export type Archi2ViewKind = "component" | "logical" | "deployment";
/** proposed: the S1 dossier rule sheet read structurally (its descriptor is the only producer; silently narrows, never re-declares). */
export type Archi2ViewRules = Pick<typeof ARCHI2_DOSSIER_DESCRIPTOR | typeof ARCHI_DOSSIER_DESCRIPTOR_0_1_0, "viewAdmissions" | "edgeClass">;
/** proposed: the two gate fields S1 emits on the `component` row only (REVIEW-s1 note 4: no `allowedArrowEdgeClasses` means the whole 30-map is admitted). */
interface Archi2ViewAdmission { readonly requiredProfile: string; readonly allowedEntityTypes: readonly string[]; readonly allowedArrowEdgeClasses?: readonly string[] }
/** proposed: `checkArchi2View` options — D-b makes `viewKind` the admission authority. */
export interface Archi2ViewOptions { readonly viewKind: Archi2ViewKind; readonly rules: Archi2ViewRules }
const esc = (t: string): string => t.replace(/~/g, "~0").replace(/\//g, "~1");
/** r4 §3.4 `E` column, non-arrow rows only; every unlisted archi@2 relation is arrow-encoded (D1: the gate reads arrows alone). */
const NON_ARROW = Object.freeze(["partOf", "managedIn", "ownedBy", "executes", "loads", "exposesApi", "hostedOn", "operates", "governedBy", "performedBy", "representsEntity"]);
/** `entity` + its RFC 6901 path: drawn occurrences when a view is passed, the whole document otherwise (ENGRAM D1 scope rule). */
function drawn(document: Document, view?: NativeViewDocument): readonly { readonly entity: Entity; readonly path: string }[] {
  const entities = document?.entities ?? {};
  if (!view) return Object.values(entities).map((entity) => ({ entity, path: `/entities/${esc(entity.id)}` }));
  return Object.values(view.entityOccurrences ?? {}).filter((o) => entities[o.entity] !== undefined).map((o) => ({ entity: entities[o.entity] as Entity, path: `/entityOccurrences/${esc(o.id)}` }));
}
/** proposed: drawn set, exported for C2/G1 reuse (ENGRAM D1 scope rule). */
export function drawnEntityIds(document: Document, view?: NativeViewDocument): ReadonlySet<string> {
  return new Set(drawn(document, view).map((d) => d.entity.id));
}
const refId = (a: unknown): readonly string[] => {
  const r = (a as { readonly dataEntityRef?: unknown } | undefined)?.dataEntityRef, v = typeof r === "string" ? r : (r as { readonly value?: unknown } | null)?.value;
  return typeof v === "string" ? [v] : [];
};
/** D1: closed non-drawn supporting set — cycle-safe transitive `partOf`/`managedIn` ancestors of drawn entities, in-scope `dataEntityRef` targets of kind `archi@2:dataEntity`. */
function supporting(document: Document, drawnIds: ReadonlySet<string>, requiredProfile: string): ReadonlySet<string> {
  const entities = document.entities, rels = Object.values(document.relations).filter((r) => r?.profile === requiredProfile && Array.isArray(r.endpoints));
  const ancestors = new Set(drawnIds);
  for (const id of ancestors) for (const r of rels) { const p = r.endpoints[1]?.target; if ((r.type === "partOf" || r.type === "managedIn") && r.endpoints[0]?.target === id && p !== undefined && entities[p]?.profile === requiredProfile) ancestors.add(p); }
  const refs = [...rels.filter((r) => r.endpoints.some((e) => ancestors.has(e.target))), ...[...ancestors].map((id) => entities[id])].flatMap((r) => refId(r?.attributes)).filter((id) => entities[id]?.profile === requiredProfile && entities[id]?.type === "dataEntity");
  return new Set([...ancestors, ...refs]);
}
/** D1: arrow-class gate on archi@2 relations (S1 note 4: no `allowedArrowEdgeClasses` row means the whole 30-map is admitted). */
function gatedRelations(document: Document, options: Archi2ViewOptions, admission: Archi2ViewAdmission, drawnIds: ReadonlySet<string>): readonly Relation[] {
  const allowed = admission.allowedArrowEdgeClasses ?? [], classOf = new Map(Object.entries(options.rules.edgeClass).flatMap(([c, ids]) => ids.map((id) => [id, c] as const)));
  return Object.values(document.relations).filter((r) => { const cls = classOf.get(r?.type); return r?.profile === admission.requiredProfile && !NON_ARROW.includes(r.type) && (r.endpoints ?? []).some((e) => drawnIds.has(e.target)) && cls !== undefined && !allowed.includes(cls); });
}
/** proposed: archi@2 view rules — V1 duplicate occurrence, V6-ext drawn/supporting admission, arrow edgeClass gate (ENGRAM D1, W1a+W1b). */
export function checkArchi2View(document: Document, view: NativeViewDocument | undefined, options: Archi2ViewOptions): readonly EngramDiagnostic[] {
  const diagnostic = (code: Archi2DiagnosticCode, path: string, message: string, id: string): EngramDiagnostic => ({ origin: "engram", severity: "error", code, nativeCode: code, message, path, nodeId: id, subjectRef: id });
  const viewKind = options?.viewKind, admission = (viewKind === undefined ? undefined : options?.rules?.viewAdmissions?.[viewKind]) as Archi2ViewAdmission | undefined;
  if (!admission || !document?.entities || !document?.relations || !options?.rules?.edgeClass || (view !== undefined && !view?.entityOccurrences)) return [diagnostic("archi-input-invalid", "", "Invalid archi@2 view check input.", document?.documentId ?? "")];
  const profile = archi2ProfileRef(document);
  if (admission.requiredProfile !== profile) return [diagnostic("archi-input-invalid", "", `Use the dossier rules for ${profile}.`, document.documentId)];
  const declared = (view as { readonly viewKind?: unknown } | undefined)?.viewKind;
  const mismatch = declared === undefined || declared === viewKind ? [] : [diagnostic("archi2-view-kind-mixed", "/viewKind", `View declares viewKind ${String(declared)} but options.viewKind is ${viewKind}.`, view?.viewId ?? "")];
  /** D1: only the `component` row declares `allowedForeignProfiles` (ENGRAM r3 D1), so it is read optionally. */
  const foreign = (admission as unknown as { readonly allowedForeignProfiles?: Readonly<Record<string, { readonly entityTypes?: readonly string[] }>> }).allowedForeignProfiles;
  const has = (xs: readonly string[] | undefined, x: string): boolean => xs !== undefined && xs.includes(x), allowed: readonly string[] = admission.allowedEntityTypes;
  const admitted = (e: Entity): boolean => e.profile === admission.requiredProfile ? has(allowed, e.type) : has(foreign?.[e.profile]?.entityTypes, e.type);
  const seen = new Map<string, string>();
  const duplicates = Object.values(view?.entityOccurrences ?? {}).flatMap((o) => {
    const first = seen.get(o.entity);
    if (first === undefined) seen.set(o.entity, o.id);
    return first === undefined ? [] : [diagnostic("archi-occurrence-duplicate", `/entityOccurrences/${esc(o.id)}`, `Entity ${o.entity} has duplicate occurrence ${o.id} (already drawn as ${first}).`, o.id)];
  });
  const drawnBad = drawn(document, view).filter((d) => !admitted(d.entity)).map((d) => diagnostic(d.entity.profile === admission.requiredProfile ? "archi2-view-kind-mixed" : "archi2-foreign-record-disallowed", d.path, `Drawn ${d.entity.profile}:${d.entity.type} is not admitted in viewKind ${viewKind}.`, d.entity.id));
  /** D1: when a view is passed, an undrawn entity is kept iff in the closed supporting set or admitted legend content (strict). */
  const drawnIds = drawnEntityIds(document, view), keep = view ? supporting(document, drawnIds, admission.requiredProfile) : drawnIds;
  const legendProfile = document.schemaVersion === "0.2.0" ? "generic@0.3.0" : "generic@2";
  const supportingKinds = `managedIn/partOf ancestors, dataEntityRef targets, ${legendProfile} legend content`;
  const stray = view ? Object.values(document.entities).filter((e) => !drawnIds.has(e.id) && !keep.has(e.id) && !(e.profile !== admission.requiredProfile && admitted(e))).map((e) => diagnostic(e.profile === admission.requiredProfile ? "archi2-view-kind-mixed" : "archi2-foreign-record-disallowed", `/entities/${esc(e.id)}`, `Non-drawn ${e.profile}:${e.type} is outside the closed supporting set (${supportingKinds}).`, e.id)) : [];
  const edges = admission.allowedArrowEdgeClasses ? gatedRelations(document, options, admission, drawnIds).map((r) => diagnostic("archi2-edge-class-disallowed", `/relations/${esc(r.id)}`, `Arrow ${r.type} is not admitted in viewKind ${viewKind}.`, r.id)) : [];
  return sortDiagnostics([...mismatch, ...duplicates, ...drawnBad, ...stray, ...edges]);
}
