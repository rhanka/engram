// S6 guards (note §4 Stage 1 and Stage 3, §6): document/governed-view shape gates,
// buckets 2..14 candidate extraction with the §2 injective `${bucket}:${mapKey}`
// key identity, and the §3.2 `presentation.diagram.entities` dangling check.
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import { checkSemanticShape } from "../ontology-guardian/diagram-document-shape.js";
import { checkGovernedViewShape } from "../ontology-guardian/diagram-view-shape.js";
import { isRecord } from "./metamodel-rows.js";
import type { Mk, PreparedRow, RowBucket } from "./diagram-export-rows.js";
export type { Mk } from "./diagram-export-rows.js";
import type { SheetDiagnostic } from "./types.js";

const DOC_ID = /^document:[A-Za-z0-9._:/-]+$/, KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
/** §2.2 bucket ranks; `marker` is rank 1 and never collected here. */
export const RANK: Readonly<Record<Exclude<RowBucket, "marker">, number>> = { typedef: 2, port: 3, resource: 4, extension: 5, entity: 6, relation: 7, constraint: 8, view: 9, group: 10, occ: 11, pocc: 12, rocc: 13, summary: 14 };
const TYPE_OF: Readonly<Record<RowBucket, PreparedRow["type"]>> = { marker: "meta", typedef: "meta", port: "meta", resource: "meta", extension: "meta", entity: "entity", relation: "relation", constraint: "constraint", view: "view", group: "view", occ: "view", pocc: "view", rocc: "view", summary: "view" };
/** §2.2: `entity`, `relation` and `constraint` carry the bare map key; every other bucket adds one `${bucket}:`. */
const BARE = new Set<RowBucket>(["entity", "relation", "constraint"]);
/** §2.3 step 3: records whose inner `id` is their key identity (and is therefore stripped). */
const ID_BEARING = new Set<RowBucket>(["typedef", "port", "resource", "entity", "relation", "group", "occ", "pocc", "rocc"]);
/** §3.1: buckets whose runtime `type` resolves against a projection and carries an effective profile. */
export const TYPED = new Set<RowBucket>(["entity", "relation", "port"]);
export const has = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);
export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** §3.4: RFC 6901 pointer from a dot path (`foo.0.bar` -> `/foo/0/bar`). */
export const toPointer = (dotPath: string): string => dotPath.split(".").filter((s) => s !== "").map((s) => `/${s.replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
export const sortDiagnostics = (ds: readonly SheetDiagnostic[]): SheetDiagnostic[] => [...ds].sort((a, b) => ((a.origin === "engram" ? 0 : 1) - (b.origin === "engram" ? 0 : 1)) || cmp(a.tab ?? "", b.tab ?? "") || (a.row ?? 0) - (b.row ?? 0) || (a.column ?? 0) - (b.column ?? 0) || cmp(a.code, b.code) || cmp(a.path, b.path));

/** §4 Stage 1: shape guards run in order and a single diagnostic aborts `row: 2`. */
export function checkDocumentGates(bundle: { readonly document: NativeSemanticDocument; readonly view?: NativeViewDocument; readonly viewSchemaVersion?: string; readonly meta?: { readonly viewSchemaVersion?: string } }, mk: Mk): readonly SheetDiagnostic[] {
  const D = bundle.document, V = bundle.view as unknown;
  const shape = checkSemanticShape(D);
  if (shape !== null) return [mk("sheet-semantic-shape-invalid", "", `document fails checkSemanticShape at ${shape}`, toPointer(shape))];
  if (!DOC_ID.test(D.documentId) || D.documentId.length > 200) return [mk("sheet-semantic-shape-invalid", D.documentId, "documentId must match ^document:[A-Za-z0-9._:/-]+$ within 200 chars", "/documentId")];
  const declared = bundle.viewSchemaVersion, marker = bundle.meta?.viewSchemaVersion;
  if ((marker !== undefined && marker !== "1" && marker !== "2") || (declared !== undefined && marker !== undefined && declared !== marker)) return [mk("sheet-meta-field-invalid", D.documentId, "viewSchemaVersion must be \"1\" or \"2\" and agree with the marker (#18)", "/viewSchemaVersion")];
  if (V === undefined) return [];
  const subject = isRecord(V) && typeof V["viewId"] === "string" ? V["viewId"] : "";
  const shaped = isRecord(V) && has(V, "summaryLabels") && V["summaryLabels"] === undefined ? Object.fromEntries(Object.entries(V).filter(([k]) => k !== "summaryLabels")) : V;
  const bad = checkGovernedViewShape(declared ?? marker ?? "2", shaped);
  if (bad !== null) return [mk("sheet-semantic-shape-invalid", subject, `view fails checkGovernedViewShape: ${bad}`, toPointer(bad))];
  return (V as { readonly semanticDocumentId?: unknown }).semanticDocumentId === D.documentId ? [] : [mk("sheet-semantic-shape-invalid", D.documentId, `view binds a foreign semanticDocumentId, not ${D.documentId}`, "/semanticDocumentId")];
}

/** §2.2/§2.3/§3.1: one bucket record into its PreparedRow, or the `#5`/`#12` refusal it earns. */
function candidate(bucket: RowBucket, mapKey: string, raw: unknown, D: NativeSemanticDocument, mk: Mk): PreparedRow | SheetDiagnostic {
  const key = BARE.has(bucket) ? mapKey : `${bucket}:${mapKey}`, owned = isRecord(raw) ? raw : {}, id = owned["id"], profile = owned["profile"];
  const refuse = (subjectRef: string, message: string, path = ""): SheetDiagnostic => mk("sheet-invalid-key", subjectRef, message, path);
  const strip = (v: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(v).filter(([k]) => k !== "id"));
  const base = { type: TYPE_OF[bucket], bucket, rank: RANK[bucket], mapKey, key, raw: strip(owned) };
  if (bucket === "entity" && mapKey === "entity:a") console.error("PROBE", JSON.stringify({ ownedId: id, mapKey, profile, type: owned["type"] }));
  if (bucket === "constraint" && !isRecord(raw)) return mk("sheet-yaml-not-mapping", key, "a constraint payload must be a mapping (§1.1)");
  if (mapKey === "") return refuse(key, "row needs a non-empty map key (§1.3)");
  if (!KEY.test(mapKey) || !KEY.test(key)) return refuse(key, "row key leaves the §1.1 grammar (the 200-char ceiling includes the bucket prefix)");
  if (bucket === "summary" && (typeof id !== "string" || id !== mapKey)) return refuse(typeof id === "string" && id !== "" ? id : mapKey, "summary row needs its own string id equal to the map key (§2.3)", "/summaryLabels");
  if (bucket !== "summary" && ID_BEARING.has(bucket) && has(owned, "id") && id !== mapKey) return refuse(typeof id === "string" && id !== "" ? id : key, "inner id differs from the map key (§1.3 key identity)");
  if (bucket === "entity") console.error("PROBE", JSON.stringify({ mapKey, key, type: owned["type"], base: Object.keys(base) }));
  if (bucket === "constraint") return { ...base, raw: owned };
  if (bucket === "typedef") return { ...base, effectiveProfile: typeof profile === "string" ? profile : D.profileRefs[0] ?? "" };
  if (!TYPED.has(bucket)) return base;
  return { ...base, effectiveProfile: typeof profile === "string" ? profile : D.profileRefs[0] ?? "", recordType: typeof owned["type"] === "string" ? owned["type"] : "" };
}

/** §4 Stage 3: buckets 2..14 in UTF-16 key order inside each bucket, in emission order. */
export function collectCandidateRows(D: NativeSemanticDocument, V: NativeViewDocument | undefined, hints: unknown, folds: unknown, mk: Mk): { readonly ok: true; readonly rows: PreparedRow[] } | { readonly ok: false; readonly diagnostics: SheetDiagnostic[] } {
  const rows: PreparedRow[] = [], diagnostics: SheetDiagnostic[] = [];
  const put = (bucket: RowBucket, mapKey: string, raw: unknown): void => {
    const made = candidate(bucket, mapKey, raw, D, mk);
    if ("rank" in made) rows.push(made); else diagnostics.push(made);
  };
  const table = (bucket: "typedef" | "port" | "resource"): Record<string, unknown> => (bucket === "typedef" ? D.typeDefinitions : bucket === "port" ? D.ports : D.resources) as unknown as Record<string, unknown>;
  for (const bucket of ["typedef", "port", "resource"] as const) {
    const source = table(bucket);
    for (const k of Object.keys(source).sort(cmp)) put(bucket, k, source[k]);
  }
  D.extensions.forEach((ext, i) => (i < 10_000 ? put("extension", String(i).padStart(4, "0"), ext) : diagnostics.push(mk("sheet-invalid-key", "extension", "extension index leaves the four-digit pad4 range (§2.2)"))));
  for (const k of Object.keys(D.entities).sort(cmp)) put("entity", k, D.entities[k]);
  for (const k of Object.keys(D.relations).sort(cmp)) put("relation", k, D.relations[k]);
  if (hints !== undefined) put("constraint", "layout.hints", hints);
  if (folds !== undefined) put("constraint", "layout.folds", folds);
  if (V !== undefined) {
    const kept = Object.entries(V as unknown as Record<string, unknown>).filter(([k]) => !["viewId", "entityOccurrences", "relationOccurrences", "portOccurrences", "groups"].includes(k)
      && !(k === "summaryLabels" && Object.keys(V.summaryLabels ?? {}).length > 0));
    put("view", String(V.viewId), Object.fromEntries(kept));
    for (const [bucket, map] of [["group", V.groups], ["occ", V.entityOccurrences], ["pocc", V.portOccurrences], ["rocc", V.relationOccurrences], ["summary", V.summaryLabels ?? {}]] as const) {
      for (const k of Object.keys(map ?? {}).sort(cmp)) put(bucket as RowBucket, k, (map as Record<string, unknown>)[k]);
    }
  }
  return diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: true, rows };
}

/** §3.2: `presentation.diagram` minus `entities`, and the orphan occurrence refusal it implies. */
export function diagramBijection(V: NativeViewDocument | undefined, mk: Mk): { readonly ok: true; readonly kept: Record<string, unknown> | null; readonly entities: Readonly<Record<string, unknown>> } | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] } {
  const diagram = isRecord(V) && isRecord(V.presentation.diagram) ? (V.presentation.diagram as unknown as Record<string, unknown>) : null;
  const entities = isRecord(diagram?.["entities"]) ? (diagram["entities"] as Record<string, unknown>) : {};
  const dangling = Object.keys(entities).filter((id) => V === undefined || !has(V.entityOccurrences, id));
  if (dangling.length > 0) return { ok: false, diagnostics: dangling.map((id) => mk("sheet-dangling-reference", id, `presentation.diagram.entities[${id}] has no entityOccurrences[${id}] entry (§1.3 relocation)`, "/presentation/diagram/entities")) };
  return { ok: true, kept: diagram === null ? null : Object.fromEntries(Object.entries(diagram).filter(([k]) => k !== "entities")), entities };
}
