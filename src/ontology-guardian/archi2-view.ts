// archi@2 view admission + V1 (ENGRAM r3 D1, r4 §3.7 V1–V6, PLAN §3 D-b). Reads only rule-sheet data.
import { sortDiagnostics, type EngramDiagnostic } from "./diagnostics.js";
import type { NativeSemanticDocument, NativeViewDocument } from "./diagram-native-types.js";
import type { Archi2DiagnosticCode } from "./archi2-codes.js";
import type { ARCHI2_DOSSIER_DESCRIPTOR } from "./archi2-rules.js";
type Entity = NativeSemanticDocument["entities"][string];
/** proposed: closed viewKind enum incl. `component` (ENGRAM D1; D-b: authority is `options.viewKind`). */
export type Archi2ViewKind = "component" | "logical" | "deployment";
/** proposed: the S1 dossier rule sheet read structurally (its descriptor is the only producer; silently narrows, never re-declares). */
export type Archi2ViewRules = Pick<typeof ARCHI2_DOSSIER_DESCRIPTOR, "viewAdmissions" | "edgeClass">;
/** proposed: `checkArchi2View` options — D-b makes `viewKind` the admission authority. */
export interface Archi2ViewOptions { readonly viewKind: Archi2ViewKind; readonly rules: Archi2ViewRules }
const esc = (t: string): string => t.replace(/~/g, "~0").replace(/\//g, "~1");
/** `entity` + its RFC 6901 path: drawn occurrences when a view is passed, the whole document otherwise (ENGRAM D1 scope rule). */
function drawn(document: NativeSemanticDocument, view?: NativeViewDocument): readonly { readonly entity: Entity; readonly path: string }[] {
  const entities = document?.entities ?? {};
  if (!view) return Object.values(entities).map((entity) => ({ entity, path: `/entities/${esc(entity.id)}` }));
  return Object.values(view.entityOccurrences ?? {}).filter((o) => entities[o.entity] !== undefined).map((o) => ({ entity: entities[o.entity] as Entity, path: `/entityOccurrences/${esc(o.id)}` }));
}
/** proposed: drawn set, exported for C2/G1 reuse (ENGRAM D1 scope rule). */
export function drawnEntityIds(document: NativeSemanticDocument, view?: NativeViewDocument): ReadonlySet<string> {
  return new Set(drawn(document, view).map((d) => d.entity.id));
}
/** proposed: archi@2 view rules — V1 duplicate occurrence, V6-ext drawn admission (ENGRAM D1, lot W1a). */
export function checkArchi2View(document: NativeSemanticDocument, view: NativeViewDocument | undefined, options: Archi2ViewOptions): readonly EngramDiagnostic[] {
  const diagnostic = (code: Archi2DiagnosticCode, path: string, message: string, id: string): EngramDiagnostic => ({ origin: "engram", severity: "error", code, nativeCode: code, message, path, nodeId: id, subjectRef: id });
  const viewKind = options?.viewKind, admission = viewKind === undefined ? undefined : options?.rules?.viewAdmissions?.[viewKind];
  if (!admission || !document?.entities || (view !== undefined && !view?.entityOccurrences)) return [diagnostic("archi-input-invalid", "", "Invalid archi@2 view check input.", document?.documentId ?? "")];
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
  return sortDiagnostics([...mismatch, ...duplicates, ...drawnBad]);
}
