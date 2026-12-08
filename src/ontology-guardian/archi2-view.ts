// archi@2 view admission + V1 (ENGRAM r3 D1, r4 §3.7 V1–V6, PLAN §3 D-b). Reads only rule-sheet data.
import { sortDiagnostics, type EngramDiagnostic } from "./diagnostics.js";
import type { NativeSemanticDocument, NativeViewDocument } from "./diagram-native-types.js";
import type { Archi2DiagnosticCode } from "./archi2-codes.js";

type Entity = NativeSemanticDocument["entities"][string];
/** proposed: closed viewKind enum incl. `component` (ENGRAM D1; D-b: authority is `options.viewKind`). */
export type Archi2ViewKind = "component" | "logical" | "deployment";
/** proposed: rule-sheet admission row (ENGRAM D1). */
export interface Archi2ViewAdmission {
  readonly requiredProfile: string;
  readonly allowedEntityTypes: readonly string[];
  readonly allowedForeignProfiles?: Readonly<Record<string, { readonly entityTypes: readonly string[]; readonly relationTypes: readonly string[] }>>;
}
/** proposed: the S1 dossier rule sheet read structurally (its descriptor is the only producer). */
export interface Archi2ViewOptions { readonly viewKind: Archi2ViewKind; readonly rules: { readonly viewAdmissions: Readonly<Record<Archi2ViewKind, Archi2ViewAdmission>> } }

const esc = (t: string): string => t.replace(/~/g, "~0").replace(/\//g, "~1");

/** `entity` + its RFC 6901 path: drawn occurrences when a view is passed, the whole document otherwise (ENGRAM D1 scope rule). */
function drawn(document: NativeSemanticDocument, view?: NativeViewDocument): readonly { readonly entity: Entity; readonly path: string }[] {
  if (!view) return Object.values(document.entities).map((entity) => ({ entity, path: `/entities/${esc(entity.id)}` }));
  return Object.values(view.entityOccurrences).filter((o) => document.entities[o.entity] !== undefined)
    .map((o) => ({ entity: document.entities[o.entity] as Entity, path: `/entityOccurrences/${esc(o.id)}` }));
}
/** proposed: drawn set, exported for C2/G1 reuse (ENGRAM D1 scope rule). */
export function drawnEntityIds(document: NativeSemanticDocument, view?: NativeViewDocument): ReadonlySet<string> {
  return new Set(drawn(document, view).map((d) => d.entity.id));
}

/** proposed: archi@2 view rules — V1 duplicate occurrence, V6-ext drawn admission (ENGRAM D1, lot W1a). */
export function checkArchi2View(document: NativeSemanticDocument, view: NativeViewDocument | undefined, options: Archi2ViewOptions): readonly EngramDiagnostic[] {
  const { viewKind } = options, admission = options.rules.viewAdmissions[viewKind];
  const diagnostic = (code: Archi2DiagnosticCode, path: string, message: string, id: string): EngramDiagnostic => ({ origin: "engram", severity: "error", code, nativeCode: code, message, path, nodeId: id, subjectRef: id });
  const declared = (view as { readonly viewKind?: unknown } | undefined)?.viewKind;
  const mismatch = declared === undefined || declared === viewKind ? [] : [diagnostic("archi2-view-kind-mixed", "/viewKind", `View declares viewKind ${String(declared)} but options.viewKind is ${viewKind}.`, document.documentId)];
  const foreign = admission.allowedForeignProfiles ?? {};
  const admitted = (e: Entity): boolean => e.profile === admission.requiredProfile ? admission.allowedEntityTypes.includes(e.type) : (foreign[e.profile]?.entityTypes ?? []).includes(e.type);
  const seen = new Map<string, string>();
  const duplicates = Object.values(view?.entityOccurrences ?? {}).flatMap((o) => {
    const first = seen.get(o.entity);
    seen.set(o.entity, o.id);
    return first === undefined ? [] : [diagnostic("archi-occurrence-duplicate", `/entityOccurrences/${esc(o.id)}`, `Entity ${o.entity} has duplicate occurrence ${o.id} (already drawn as ${first}).`, o.id)];
  });
  const drawnBad = drawn(document, view).filter((d) => !admitted(d.entity)).map((d) => diagnostic("archi2-view-kind-mixed", d.path, `Drawn ${d.entity.profile}:${d.entity.type} is not admitted in viewKind ${viewKind}.`, d.entity.id));
  return sortDiagnostics([...mismatch, ...duplicates, ...drawnBad]);
}
