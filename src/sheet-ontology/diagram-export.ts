// S6: diagram-tab export (§1.1–§1.7, §3.1 export half, §3.3 order, §3.4). Zero `node:*`.
// Gate order: marker shape → bundle guards → row/key pass → primary resolution → view shape →
// occ.presentation relocation → summaryLabels marker → sheetColumns → hook → emit. Readings: level
// then bucketRank ordering; the view half reads and relocates `view.presentation.diagram`; a promoted
// cell needs an eligible scalar; a hook error emits no tab.
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import { checkSemanticShape } from "../ontology-guardian/diagram-document-shape.js";
import { checkViewShapeV2 } from "../ontology-guardian/diagram-view-shape.js";
import { isRecord } from "./metamodel-rows.js";
import type { ExportStats, MetamodelResolver, PortableDiagramBundle, SheetColumn, SheetCryptoPort, SheetDiagnostic, SheetDiagnosticCode, ValuePolicyHook } from "./types.js";
import { splitCellParts } from "./yaml-cell.js";
import { stringifyYamlCell } from "./yaml-emit.js";

export interface ExportDiagramOptions { readonly crypto?: SheetCryptoPort; readonly valuePolicyHook?: ValuePolicyHook; readonly tabName?: string; readonly selfContained?: boolean; }
export type ExportDiagramResult =
  | { readonly ok: true; readonly rows: string[][]; readonly stats: ExportStats; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };
interface Row { readonly type: "meta" | "entity" | "relation" | "constraint" | "view"; readonly key: string; readonly level: number; readonly rank: number; readonly value: Record<string, unknown>; readonly seq: number; }
const DOC_ID = /^document:[A-Za-z0-9._:/-]+$/, KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/, SCALAR = new Set(["text", "enum", "reference", "date", "boolean"]);
const RANK: Readonly<Record<string, number>> = { typedef: 2, port: 3, resource: 4, extension: 5, entity: 6, relation: 7, constraint: 8, view: 9, group: 10, occ: 11, pocc: 12, rocc: 13, summary: 14 };

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const esc = (s: string): string => s.replace(/~/g, "~0").replace(/\//g, "~1");
const unesc = (s: string): string => s.replace(/~1/g, "/").replace(/~0/g, "~");
function err(code: SheetDiagnosticCode, subjectRef: string, message: string, path: string, row: number, tab?: string): SheetDiagnostic {
  return { origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2, ...(tab === undefined ? {} : { tab }) };
}
/** §3.3: `id` (or `name` for an attribute schema) first, remaining keys UTF-16 ascending. */
function order(v: unknown, first: string): unknown {
  if (Array.isArray(v)) return v.map((x) => order(x, first));
  if (!isRecord(v)) return v;
  const keys = Object.keys(v).sort(cmp), head = typeof v[first] === "string" ? [first, ...keys.filter((k) => k !== first)] : keys;
  return Object.fromEntries(head.map((k) => [k, order(v[k], "name")]));
}
/** §3.3 number exactness at emit: `-0` renders as `0` in every cell value, not only in a quantity map (fx-06). */
function exact(v: unknown): unknown {
  if (typeof v === "number") return Object.is(v, -0) ? 0 : v;
  if (Array.isArray(v)) return v.map(exact);
  return isRecord(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, exact(x)])) : v;
}
function lookup(v: unknown, pointer: string): unknown {
  let cur: unknown = v;
  for (const s of pointer.split("/").slice(1)) {
    if (s === "") continue;
    const next = isRecord(cur) ? cur[unesc(s)] : Array.isArray(cur) ? cur[Number(s)] : undefined;
    if (next == null) return null;
    cur = next;
  }
  return cur;
}
/** §1.1 derived-cell rendering; a missing or non-scalar path never matches a non-blank cell. */
function render(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number" && Number.isFinite(v)) return Object.is(v, -0) ? "0" : String(v);
  return isRecord(v) && typeof v["kind"] === "string" && SCALAR.has(v["kind"]) && "value" in v ? render(v["value"]) : "";
}
const sortDiags = (ds: readonly SheetDiagnostic[]): SheetDiagnostic[] => [...ds].sort((a, b) => cmp(a.tab ?? "", b.tab ?? "") || (a.row ?? 0) - (b.row ?? 0) || (a.column ?? 0) - (b.column ?? 0) || cmp(a.code, b.code) || cmp(a.path, b.path));

export function exportDiagramToSheetRows(bundle: PortableDiagramBundle, resolver: MetamodelResolver, options?: ExportDiagramOptions): ExportDiagramResult {
  const hook = options?.valuePolicyHook, tab = options?.tabName, doc: unknown = bundle.document, V = bundle.view;
  const fail = (code: SheetDiagnosticCode, subjectRef: string, message: string, path = "", row = 2): ExportDiagramResult => ({ ok: false, diagnostics: [err(code, subjectRef, message, path, row, tab)] });
  const shape = checkSemanticShape(doc);
  if (shape !== null) return fail("sheet-semantic-shape-invalid", "", `document fails checkSemanticShape at ${shape}`, shape === "" ? "" : `/${shape.split(".").filter((s) => s !== "").map(esc).join("/")}`);
  const D = doc as NativeSemanticDocument;
  if (!DOC_ID.test(D.documentId) || D.documentId.length > 200) return fail("sheet-semantic-shape-invalid", D.documentId, "documentId must match ^document:[A-Za-z0-9._:/-]+$ and hold at most 200 chars", "/documentId");
  if (V !== undefined && V.semanticDocumentId !== D.documentId) return fail("sheet-semantic-shape-invalid", D.documentId, `view ${V.viewId} binds ${V.semanticDocumentId}, not ${D.documentId}`, "/semanticDocumentId");
  const diagnostics: SheetDiagnostic[] = [], rows: Row[] = [];
  let seq = 2;
  const push = (type: Row["type"], key: string, value: unknown, level: number, bucket: string, semantic = false): void => {
    const inner = isRecord(value) && typeof value["id"] === "string" ? value["id"] : null, probed = semantic ? 0 : level;
    const rest = bucket === "" ? key : key.startsWith(`${bucket}:`) ? key.slice(bucket.length + 1) : null;
    if (rest === null || rest === "") diagnostics.push(err("sheet-invalid-key", key, `${type} row key ${key} must be the ${bucket || type}: tag followed by an ID (§1.3)`, "", seq, tab));
    else if (!KEY.test(rest)) diagnostics.push(err("sheet-invalid-key", key, `${type} row key ${key} does not match the §1.1 key grammar`, "", seq, tab));
    else if (inner !== null && inner !== key) diagnostics.push(err("sheet-invalid-key", inner, `inner id ${inner} differs from the map key ${key} (§1.3 key identity)`, "", seq, tab));
    else rows.push({ type, key, level: probed, rank: RANK[bucket === "" ? type : bucket]!, value: order(value, "id") as Record<string, unknown>, seq });
    seq += 1;
  };
  const bucketOf = (key: string): string => { const head = key.slice(0, key.indexOf(":")); return ["typedef", "port", "resource", "extension"].includes(head) ? head : ""; };
  for (const id of Object.keys(D.typeDefinitions)) push("meta", id, { ...D.typeDefinitions[id] }, 0, bucketOf(id));
  for (const id of Object.keys(D.ports)) push("meta", id, { ...D.ports[id] }, 0, bucketOf(id));
  for (const id of Object.keys(D.resources)) push("meta", id, { ...D.resources[id] }, 0, bucketOf(id));
  D.extensions.forEach((ext, i) => push("meta", `extension:${String(i).padStart(4, "0")}`, { ...ext }, 0, "extension"));
  for (const id of Object.keys(D.entities)) push("entity", id, { ...D.entities[id] }, 0, "");
  for (const id of Object.keys(D.relations)) push("relation", id, { ...D.relations[id] }, 0, "", true);
  if (bundle.layoutHints !== undefined) push("constraint", "layout.hints", bundle.layoutHints, 1, "");
  if (bundle.folds !== undefined) push("constraint", "layout.folds", bundle.folds, 1, "");
  if (V !== undefined) {
    push("view", V.viewId, { ...V }, 1, "view", true);
    for (const map of [V.entityOccurrences, V.portOccurrences, V.relationOccurrences, V.groups]) for (const id of Object.keys(map)) push("view", id, order((map as Record<string, unknown>)[id], "id") as Record<string, unknown>, 1, id.slice(0, id.indexOf(":")), true);
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics: sortDiags(diagnostics) };
  const meta = bundle.meta;
  // Primary = the declared marker pair, else the document's first profileRef `<metamodel>@<major>`.
  const head = D.profileRefs[0] ?? "";
  const primary = meta !== undefined ? resolver.resolve(meta.metamodel, meta.ref) : head.lastIndexOf("@") <= 0 ? null : resolver.resolveByProfileId(head).length === 1 ? resolver.resolveByProfileId(head)[0]! : null;
  if (meta !== undefined && primary === null) return fail("sheet-metamodel-unresolved", `${meta.metamodel}|${meta.ref}`, `diagram references unresolved metamodel ${meta.metamodel} | ${meta.ref}`, "/metamodel");
  if (primary !== null && (primary.nativeStatus === "invalid" || primary.projection === null)) return fail("sheet-metamodel-invalid", `${primary.metamodel}|${primary.ref}`, `diagram references an invalid metamodel row ${primary.metamodel} | ${primary.ref}`, "/metamodel");
  // §3.1 canonical meta: resolved primary digest, document profileRefs (secondary pins stay on the row value).
  const marker: Record<string, unknown> = meta === undefined
    ? { format: "engram.sheet-diagram/1", documentId: D.documentId, schemaVersion: D.schemaVersion, revision: D.revision, metamodel: primary?.metamodel ?? "", ref: primary?.ref ?? "", viewSchemaVersion: bundle.viewSchemaVersion ?? "2" }
    : { ...meta };
  if (primary !== null || marker["contentDigest"] !== undefined) marker["contentDigest"] = primary === null ? marker["contentDigest"] : primary.contentDigest;
  marker["profileRefs"] = D.profileRefs.length > 0 ? [...D.profileRefs] : primary === null ? [] : [primary.profileId];
  // §1.3 view half: presentation.diagram keeps every key but `entities`; empty summaryLabels is an explicit marker.
  const diagram: Record<string, unknown> | null = V !== undefined && isRecord(V.presentation.diagram) ? (V.presentation.diagram as unknown as Record<string, unknown>) : null;
  const diagramEntities: Record<string, unknown> = diagram === null ? {} : ((diagram["entities"] ?? {}) as Record<string, unknown>);
  if (diagram !== null) for (const id of Object.keys(diagramEntities)) if (V === undefined || !Object.prototype.hasOwnProperty.call(V.entityOccurrences, id)) return fail("sheet-dangling-reference", id, `presentation.diagram.entities[${id}] has no entityOccurrences[${id}] entry (§1.3 export relocation)`, "/presentation/diagram/entities");
  const valueOf = (row: Row): Record<string, unknown> => {
    if (row.key === "engram.diagram") return marker;
    const base = { ...row.value };
    if (row.key === V?.viewId && V !== undefined && isRecord(base["presentation"])) {
      base["presentation"] = { ...(base["presentation"] as Record<string, unknown>), diagram: Object.fromEntries(Object.entries(diagram ?? {}).filter(([k]) => k !== "entities")) };
      if (V.summaryLabels !== undefined && Object.keys(V.summaryLabels).length === 0) base["summaryLabels"] = {};
    }
    // `presentation.diagram.entities` is keyed by the entity occurrence ID itself (`occ:a`).
    if (row.key.startsWith("occ:") && diagramEntities[row.key] !== undefined) base["presentation"] = diagramEntities[row.key];
    return base;
  };
  if (V !== undefined) {
    const bad = checkViewShapeV2(V);
    if (bad !== null) { const head = bad.split(".")[0] ?? ""; return fail("sheet-semantic-shape-invalid", V.viewId, `view ${V.viewId} fails checkGovernedViewShape: ${bad}`, head === "" ? "" : `/${esc(head)}`); }
  }
  // §1.7: a linked tab writes no semantic row; self-contained inlines them and drops the link.
  const linked = marker["semanticSourceTab"] !== undefined && options?.selfContained !== true;
  const kept = rows.filter((r) => !(linked && r.level === 0));
  const ordered = [{ type: "meta" as const, key: "engram.diagram", level: 0, rank: 1, value: marker, seq: 1 }, ...kept].sort((a, b) => a.level - b.level || a.rank - b.rank || cmp(a.key, b.key) || a.seq - b.seq);
  // §1.1 declared extra columns in declaration order; a promoted cell needs an eligible scalar target.
  const columns: readonly SheetColumn[] = primary?.sheetColumns ?? [];
  const cells = new Map<Row, string[]>();
  for (const row of ordered) {
    if (row.key === "engram.diagram") continue;
    const base = valueOf(row);
    cells.set(row, columns.map((c) => {
      if (!(c.appliesTo as readonly string[]).includes(row.type)) return "";
      const hit = lookup(base, c.yamlPath);
      if (c.mode === "promoted" && !(typeof hit === "string" || typeof hit === "boolean" || (typeof hit === "number" && Number.isFinite(hit)) || (isRecord(hit) && typeof hit["kind"] === "string" && SCALAR.has(hit["kind"] as string) && "value" in hit))) diagnostics.push(err("sheet-meta-field-invalid", `${row.type}|${row.key}`, `promoted column ${c.header} must target an eligible scalar kind (§1.1)`, c.yamlPath, row.seq, tab));
      return render(hit);
    }));
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics: sortDiags(diagnostics) };
  // §3.1 hook: one call per data row on its parsed mapping, then one per non-empty declared cell.
  const hookDiags: SheetDiagnostic[] = [], out: string[][] = [["type", "key", "value", ...columns.map((c) => c.header)]];
  let maxChars = 0, maxLfs = 0, splitKeyCount = 0;
  for (const row of ordered) {
    const value = exact(valueOf(row));
    const split = splitCellParts(stringifyYamlCell(value));
    if (!split.ok) return fail(split.code, `${row.type}|${row.key}`, split.message, "", row.seq);
    if (split.parts.length > 1) splitKeyCount += 1;
    const rowCells = cells.get(row) ?? columns.map(() => "");
    for (const claim of [{ path: "", value }, ...columns.map((c, i) => ({ path: `/columns/${c.header}`, value: rowCells[i]! })).filter((x) => x.value !== "")]) {
      if (hook === undefined) break;
      let seen: readonly SheetDiagnostic[];
      try { seen = hook({ direction: "export", ...(tab === undefined ? {} : { tabName: tab }), row: row.seq, rowType: row.type, key: row.key, path: claim.path, value: claim.value }); }
      catch (e) { return { ok: false, diagnostics: sortDiags([...hookDiags, err("sheet-policy-hook-error", row.key, (e as Error).message, claim.path, row.seq, tab)]) }; }
      hookDiags.push(...seen);
      if (seen.some((d) => d.severity === "error")) return { ok: false, diagnostics: sortDiags(hookDiags) };
    }
    split.parts.forEach((part, i) => {
      maxChars = Math.max(maxChars, part.length), maxLfs = Math.max(maxLfs, part.split("\n").length - 1);
      out.push([row.type, row.key, part, ...rowCells.map((cell, k) => (columns[k]!.mode === "derived" || i === 0 ? cell : ""))]);
    });
  }
  return { ok: true, rows: out, stats: { rowCount: out.length - 1, splitKeyCount, maxCellChars: maxChars, maxCellLineFeeds: maxLfs, partColumnEmitted: splitKeyCount > 0 }, diagnostics: sortDiags(hookDiags) };
}
