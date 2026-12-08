// S6: diagram-tab export (§1.1–§1.7, §3.1 export half, §3.2 codec reuse, §3.3(a) key order, §3.4).
// Gate order: marker shape → bundle guards → governed view shape → row/key pass → primary
// resolution → occ.presentation relocation → summaryLabels rows → sheetColumns → hook → emit.
// One §1.3 comparator (bucketRank, key, part); no `level` tier. Counted lines ≤ 150 (§6).
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import { checkSemanticShape } from "../ontology-guardian/diagram-document-shape.js";
import { checkGovernedViewShape, checkSummaryShapeV2 } from "../ontology-guardian/diagram-view-shape.js";
import { isRecord } from "./metamodel-rows.js";
import { assembleSheetRows } from "./diagram-export-rows.js";
import type { SeqRow } from "./diagram-export-rows.js";
import type { ExportStats, MetamodelResolver, PortableDiagramBundle, ResolvedMetamodel, SheetColumn, SheetCryptoPort, SheetDiagnostic, SheetDiagnosticCode, ValuePolicyHook } from "./types.js";
import { attributeSchemasOf, encodeAttributes, encodeEndpoints, roleSchemasOf } from "./value-codec.js";

export interface ExportDiagramOptions { readonly crypto?: SheetCryptoPort; readonly valuePolicyHook?: ValuePolicyHook; readonly tabName?: string; readonly selfContained?: boolean; }
export type ExportDiagramResult =
  | { readonly ok: true; readonly rows: string[][]; readonly stats: ExportStats; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };
interface Row extends SeqRow { readonly type: "meta" | "entity" | "relation" | "constraint" | "view"; }
const VALUE = ["profile", "type", "attributes"];
const DOC_ID = /^document:[A-Za-z0-9._:/-]+$/, KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/, MM = /^[a-z][a-z0-9-]{0,39}$/, HEX = /^[0-9a-f]{64}$/;
const RANK: Readonly<Record<string, number>> = { typedef: 2, port: 3, resource: 4, extension: 5, entity: 6, relation: 7, constraint: 8, view: 9, group: 10, occ: 11, pocc: 12, rocc: 13, summary: 14 };
const VIEW = ["semanticDocumentId", "revision", "viewSchemaVersion", "filters", "presentation", "summaryLabels"];
const ORDER: Readonly<Record<string, readonly string[]>> = { occ: ["entity", "geometry", "group", "z"], rocc: ["relation", "endpoints", "waypoints", "strokeStyle"], pocc: ["port", "ownerOccurrence", "side", "order", "anchor"], group: ["label", "collapsed", "occurrence"], summary: ["sourceOccurrence", "targetOccurrence", "label", "relationIds", "strokeStyle", "relationOccurrences"], typedef: ["profile", "baseType", "label", "attributes"], entity: VALUE, relation: VALUE, port: ["profile", "type", "owner", "name", "direction", "attributes"] };
const TYPED = new Set(["entity", "relation", "port", "meta"]);

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const has = (v: object, k: string): boolean => Object.prototype.hasOwnProperty.call(v, k);
/** §3.4: RFC 6901 pointer from a dot path (`foo.0.bar` → `/foo/0/bar`). */
const ptr = (p: string): string => p.split(".").filter((s) => s !== "").map((s) => `/${s.replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
/** §3.3(a): known keys in spec order, then every other key UTF-16 ascending (nested maps included). */
function ordered(v: unknown, first: readonly string[]): unknown {
  if (Array.isArray(v)) return v.map((x) => ordered(x, []));
  if (!isRecord(v)) return v;
  const keys = Object.keys(v).sort(cmp), head = [...first.filter((k) => has(v, k)), ...keys.filter((k) => !first.includes(k))];
  return Object.fromEntries(head.map((k) => [k, ordered(v[k], [])]));
}
const sortDiags = (ds: readonly SheetDiagnostic[]): SheetDiagnostic[] => [...ds].sort((a, b) => cmp(a.tab ?? "", b.tab ?? "") || (a.row ?? 0) - (b.row ?? 0) || (a.column ?? 0) - (b.column ?? 0) || cmp(a.code, b.code) || cmp(a.path, b.path));
/** §3.4: engram sheet diagnostics first, adapter `valuePolicyHook` diagnostics after them. */
const sortHook = (ds: readonly SheetDiagnostic[]): SheetDiagnostic[] => sortDiags(ds);

export function exportDiagramToSheetRows(bundle: PortableDiagramBundle, resolver: MetamodelResolver, options?: ExportDiagramOptions): ExportDiagramResult {
  const hook = options?.valuePolicyHook, tab = options?.tabName, doc: unknown = bundle.document, V = bundle.view;
  const err = (code: SheetDiagnosticCode, subjectRef: string, message: string, path = "", row = 2): SheetDiagnostic => ({ origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2, ...(tab === undefined ? {} : { tab }) });
  const fail = (d: SheetDiagnostic): ExportDiagramResult => ({ ok: false, diagnostics: [d] });
  const shape = checkSemanticShape(doc);
  if (shape !== null) return fail(err("sheet-semantic-shape-invalid", "", `document fails checkSemanticShape at ${shape}`, ptr(shape)));
  const D = doc as NativeSemanticDocument;
  if (!DOC_ID.test(D.documentId) || D.documentId.length > 200) return fail(err("sheet-semantic-shape-invalid", D.documentId, "documentId must match ^document:[A-Za-z0-9._:/-]+$ and hold at most 200 chars", "/documentId"));
  if (V !== undefined && V.semanticDocumentId !== D.documentId) return fail(err("sheet-semantic-shape-invalid", D.documentId, `view ${V.viewId} binds ${V.semanticDocumentId}, not ${D.documentId}`, "/semanticDocumentId"));
  // §3.1/§1.3: the governed @1/@2 view shape gates the whole view half before any dereference.
  const shaped = V === undefined || V === null ? null : (V.summaryLabels === undefined ? { ...V } : V), version = bundle.viewSchemaVersion ?? bundle.meta?.viewSchemaVersion ?? "2", bad = shaped === null ? null : checkGovernedViewShape(version, shaped);
  if (bad != null) return fail(err("sheet-semantic-shape-invalid", V!.viewId, `view fails checkGovernedViewShape(${version}): ${bad}`, ptr(bad)));
  const diagnostics: SheetDiagnostic[] = [], rows: Row[] = [];
  let seq = 2;
  const push = (type: Row["type"], key: string, bucket: string, raw: unknown): void => {
    const inner = isRecord(raw) && typeof raw["id"] === "string" ? raw["id"] : null, tag = bucket === "" ? "" : `${bucket}:`, mapKey = tag !== "" && key.startsWith(tag) ? key.slice(tag.length) : key, sheetKey = `${tag}${mapKey}`;
    if (mapKey === "") diagnostics.push(err("sheet-invalid-key", sheetKey, `${type} row needs a non-empty map key (§1.3)`, "", seq));
    else if (!KEY.test(mapKey) || !KEY.test(sheetKey)) diagnostics.push(err("sheet-invalid-key", sheetKey, `${type} row key ${sheetKey} does not match the §1.1 key grammar (≤ 200 chars with bucket prefix)`, "", seq));
    else if (inner !== null && inner !== key) diagnostics.push(err("sheet-invalid-key", inner, `inner id ${inner} differs from the map key ${key} (§1.3 key identity)`, "", seq));
    else { const held = isRecord(raw) ? { ...raw } : {}; delete held["id"]; rows.push({ type, key: sheetKey, rank: RANK[bucket === "" ? type : bucket] ?? RANK[type] ?? 0, value: ordered(held, ORDER[bucket] ?? []) as Record<string, unknown>, seq }); }
    seq += 1;
  };
  for (const [bucket, map] of [["typedef", D.typeDefinitions], ["port", D.ports], ["resource", D.resources]] as const) for (const id of Object.keys(map)) push("meta", id, bucket, map[id]);
  D.extensions.forEach((ext, i) => push("meta", String(i).padStart(4, "0"), "extension", ext));
  for (const id of Object.keys(D.entities)) push("entity", id, "", D.entities[id]);
  for (const id of Object.keys(D.relations)) push("relation", id, "", D.relations[id]);
  if (bundle.layoutHints !== undefined) push("constraint", "layout.hints", "", bundle.layoutHints);
  if (bundle.folds !== undefined) push("constraint", "layout.folds", "", bundle.folds);
  if (V !== undefined) {
    push("view", V.viewId, "view", { ...V });
    for (const [bucket, map] of [["group", V.groups], ["occ", V.entityOccurrences], ["pocc", V.portOccurrences], ["rocc", V.relationOccurrences]] as const) for (const id of Object.keys(map)) push("view", id, bucket, map[id]);
    for (const [id, slot] of Object.entries(V.summaryLabels ?? {})) {
      const slotShape = checkSummaryShapeV2(slot, id);
      if (!isRecord(slot) || typeof slot["id"] !== "string" || slot["id"] !== id || slotShape !== null) diagnostics.push(err("sheet-invalid-key", id, `summary ${id} needs an inner id equal to its map key (§1.3)${slotShape === null ? "" : ` (${slotShape})`}`, "/summaryLabels", seq));
      else push("view", id, "summary", slot);
    }
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics: sortDiags(diagnostics) };
  const meta = bundle.meta;
  const resolvePair = (metamodel: string, ref: string): ResolvedMetamodel | null => {
    const hit = resolver.resolve(metamodel, ref);
    if (hit !== null) return hit;
    const id = `${metamodel}@${/^(0|[1-9][0-9]*)(?:[.-]|$)/.exec(ref)?.[1] ?? ""}`, cands = resolver.resolveByProfileId(id);
    return cands.length === 1 ? cands[0]! : null;
  };
  // §1.2: the caller marker must be well formed before it is used to resolve the primary (#3/#18).
  if (meta !== undefined && meta.format !== "engram.sheet-diagram/1") return fail(err("sheet-format-unsupported", String(meta.format), `unknown diagram format ${String(meta.format)} (#3)`, "/format"));
  if (meta !== undefined && (!MM.test(meta.metamodel) || typeof meta.ref !== "string" || meta.ref === "" || meta.documentId !== D.documentId || !Number.isInteger(meta.revision) || meta.revision !== D.revision || !isRecord(meta.schemaVersion) || meta.schemaVersion["major"] !== D.schemaVersion.major || meta.schemaVersion["minor"] !== D.schemaVersion.minor)) return fail(err("sheet-meta-field-invalid", `${meta.metamodel}|${meta.ref}`, "marker fields are malformed or mismatch the bundle (§1.2)", "/metamodel"));
  // §3.1: primary = the declared marker pair, else the documents first profileRef `<metamodel>@<major>`.
  const head = D.profileRefs[0] ?? "", at = head.lastIndexOf("@"), primary = meta !== undefined ? resolvePair(meta.metamodel, meta.ref) : at > 0 ? resolvePair(head.slice(0, at), head.slice(at + 1)) : null;
  if (primary === null) return fail(err("sheet-metamodel-unresolved", meta === undefined ? head : `${meta.metamodel}|${meta.ref}`, "the diagram primary metamodel does not resolve in the metamodel tab (#19)", "/metamodel"));
  if (primary.projection === null || primary.nativeStatus === "invalid") return fail(err("sheet-metamodel-invalid", `${primary.metamodel}|${primary.ref}`, `diagram references an invalid metamodel row ${primary.metamodel} | ${primary.ref}`, "/metamodel"));
  // §1.2: a caller-supplied marker is validated against the bundle, and its digest verified when present (#3/#18/#21).
  if (meta !== undefined) {
    if (meta.metamodel !== primary.metamodel || meta.ref !== primary.ref) return fail(err("sheet-meta-field-invalid", `${meta.metamodel}|${meta.ref}`, "marker metamodel and ref must name the resolved primary (§1.2)", "/metamodel"));
    if (meta.contentDigest !== undefined && meta.contentDigest !== primary.contentDigest) return fail(err("sheet-metamodel-digest-mismatch", `${meta.metamodel}|${meta.ref}`, "declared contentDigest differs from the resolved digest (§2.2)", "/contentDigest"));
  }
  // §1.2/§3.1: secondary `<id>@<major>` refs resolve uniquely, else they need an explicit pin.
  const extra: { metamodel: string; ref: string; contentDigest?: string }[] = [];
  for (const ref of D.profileRefs.slice(1)) {
    const cut = ref.lastIndexOf("@"), major = cut > 0 ? ref.slice(cut + 1) : "", pin = (meta?.extraMetamodels ?? []).find((x) => `${x.metamodel}@${major}` === ref);
    if (pin !== undefined) { extra.push(pin); continue; }
    const found = cut > 0 ? resolver.resolveByProfileId(ref).length : 0;
    if (found !== 1) return fail(err("sheet-metamodel-unresolved", ref, `secondary profile ${ref} is ${found === 0 ? "absent" : "ambiguous"} and carries no extraMetamodels pin (#19)`, "/extraMetamodels"));
  }
  const marker: Record<string, unknown> = meta === undefined
    ? { format: "engram.sheet-diagram/1", documentId: D.documentId, schemaVersion: D.schemaVersion, revision: D.revision, metamodel: primary.metamodel, ref: primary.ref, contentDigest: primary.contentDigest, profileRefs: [...D.profileRefs] }
    : { ...meta, ...(meta.contentDigest === undefined ? { contentDigest: primary.contentDigest } : {}), profileRefs: [...D.profileRefs] };
  if (extra.length > 0) marker["extraMetamodels"] = extra;
  if (options?.selfContained === true) delete marker["semanticSourceTab"];
  // §1.3: presentation.diagram keeps every key but `entities`; each entity relocates onto occ:<id>.presentation.
  const diagram = V === undefined || !isRecord(V.presentation.diagram) ? null : (V.presentation.diagram as unknown as Record<string, unknown>);
  const entities = isRecord(diagram?.["entities"]) ? (diagram!["entities"] as Record<string, unknown>) : {};
  for (const id of Object.keys(entities)) if (V === undefined || !has(V.entityOccurrences, id)) return fail(err("sheet-dangling-reference", id, `presentation.diagram.entities[${id}] has no entityOccurrences[${id}] entry (§1.3 export relocation)`, "/presentation/diagram/entities"));
  /** §3.2: entity/relation/port values go through the S5 codec; inner `id` and primary-equal `profile` drop. */
  const encode = (row: Row): Record<string, unknown> => {
    const list = row.type === "entity" ? primary.projection?.entityTypes : row.type === "relation" ? primary.projection?.relationTypes : primary.projection?.portTypes;
    const item = (list ?? []).find((x) => isRecord(x) && x["id"] === row.value["type"]), type = row.value["type"];
    const roles = row.type === "relation" ? encodeEndpoints((row.value["endpoints"] ?? []) as never, roleSchemasOf(item)) : null;
    const attrs = encodeAttributes((row.value["attributes"] ?? {}) as never, attributeSchemasOf(item));
    if (roles !== null && !roles.ok) return roles;
    if (!attrs.ok) return attrs;
    // §3.2: the inner `<bucket>:` id is the §1.3 key, so it never repeats inside `value`.
    const { id: _inner, ...rest } = row.value;
    return ordered({ ...(rest["profile"] === primary.profileId ? {} : { profile: rest["profile"] }), type, ...(roles !== null && roles.ok ? roles.value : {}), attributes: attrs.value }, VALUE) as Record<string, unknown>;
  };
  const valueOf = (row: Row): Record<string, unknown> => {
    const typed = row.rank >= 6 && TYPED.has(row.type), authored = typed ? encode(row) : row.value;
    // §3.2: a value the S5 codec refuses never reaches the sheet — zero guessing.
    if (typed && "ok" in authored && authored.ok === false) {
      const codec = authored as { readonly code: SheetDiagnosticCode; readonly message: string; readonly path: string };
      diagnostics.push(err(codec.code, `${row.type}|${row.key}`, codec.message, codec.path, row.seq));
      return {};
    }
    if (row.rank === 1) return marker;
    if (row.key === `view:${V?.viewId}` && V !== undefined) return { semanticDocumentId: V.semanticDocumentId, revision: V.revision, viewSchemaVersion: version, filters: V.filters,
      presentation: ordered({ ...V.presentation, ...(diagram === null ? {} : { diagram: Object.fromEntries(Object.entries(diagram).filter(([k]) => k !== "entities")) }) }, ["camera", "grid", "theme", "diagram"]) as typeof V.presentation,
      ...(V.summaryLabels !== undefined && Object.keys(V.summaryLabels).length === 0 ? { summaryLabels: {} } : {}) };
    return row.key.startsWith("occ:") && entities[row.key] !== undefined ? { ...authored, presentation: entities[row.key] } : authored;
  };
  // §1.7: a linked tab keeps view and constraint rows; only semantic buckets 2..7 are dropped.
  const linkedTab = marker["semanticSourceTab"] !== undefined && options?.selfContained !== true;
  const ordered_ = [{ type: "meta" as const, key: "engram.diagram", rank: 1, value: marker, seq: 1 }, ...rows.filter((r) => !(linkedTab && r.rank >= 2 && r.rank <= 7))]
    .sort((a, b) => a.rank - b.rank || cmp(a.key, b.key) || a.seq - b.seq);
  if (diagnostics.length > 0) return { ok: false, diagnostics: sortDiags(diagnostics) };
  const out = assembleSheetRows({ rows: ordered_, columns: primary.sheetColumns, projection: primary.projection, valueOf, hook, tab, err, sort: sortHook });
  // §3.2: `valueOf` runs inside the assembly pass, so a codec refusal only surfaces afterwards.
  return diagnostics.length > 0 ? { ok: false, diagnostics: sortDiags(diagnostics) } : out;
}
