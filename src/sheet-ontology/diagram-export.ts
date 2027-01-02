// S6 export entry (note §1 worked example, §3.1/§3.3(a) value shape & key order,
// §4 stage order, §6): document gates, metamodel resolution, candidate keys,
// per-bucket value encoding, then the row half in ./diagram-export-rows.js.
// Zero `node:*` imports. `value-codec.js` keeps its untouched Lot S5 state.
import { checkSemanticShape0xy } from "../ontology-guardian/diagram-document-shape.js";
import type { NativeSemanticDocument, NativeSemanticDocument0xy, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import { attributeSchemasOf, encodeAttributes, encodeEndpoints, roleSchemasOf } from "./value-codec.js";
import { isRecord } from "./metamodel-rows.js";
import { checkDocumentGates, collectCandidateRows, diagramBijection, sortDiagnostics, TYPED, toPointer } from "./diagram-export-guards.js";
import { resolveBundleMetamodels } from "./diagram-export-resolve.js";
import { assembleSheetRows } from "./diagram-export-rows.js";
import { rewriteBaselineMarker } from "./baseline-rewrite.js";
import type { BaselineRewriteOptions, BaselineRewriteResult } from "./baseline-rewrite.js";
import type { EncodedRowOutcome, Mk, PreparedRow } from "./diagram-export-rows.js";
import type { DiagramTabMeta, ExportStats, MetamodelResolver, PortableDiagramBundle, ResolvedMetamodel, SheetCryptoPort, SheetDiagnostic, SheetDiagnosticCode, SheetTab, ValuePolicyHook } from "./types.js";

export { sortDiagnostics };
export type { PreparedRow } from "./diagram-export-rows.js";

export interface ExportDiagramOptions { readonly crypto?: SheetCryptoPort; readonly valuePolicyHook?: ValuePolicyHook; readonly tabName?: string; readonly selfContained?: boolean }
export type ExportDiagramResult =
  | { readonly ok: true; readonly rows: string[][]; readonly stats: ExportStats; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };

const MARKER_ORDER = ["format", "documentId", "schemaVersion", "revision", "metamodel", "ref", "contentDigest", "profileRefs", "extraMetamodels", "viewKind", "subjectRepos", "language", "ruleSheetPin", "semanticSourceTab", "title", "shortTitle", "description"];
const PIN_ORDER = ["metamodel", "ref", "contentDigest"], ENTITY_ORDER = ["profile", "type", "attributes"], PORT_ORDER = ["attributes", "direction", "name", "owner", "profile", "type"];
const VIEW_ORDER = ["semanticDocumentId", "revision", "viewSchemaVersion", "filters", "presentation", "summaryLabels"];
const OWN_FIELDS = new Set([...MARKER_ORDER.slice(0, 8), "viewSchemaVersion"]), VIEW_EXTRA = new Set(["viewId", "entityOccurrences", "relationOccurrences", "portOccurrences", "groups", "summaryLabels"]);

/** §3.1: recursive UTF-16 key order; quantity flow maps and `extraMetamodels` pins keep their §3.2/§3.3(a) order. */
export function ordered(value: unknown, first: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((x) => ordered(x));
  if (!isRecord(value)) return value;
  const live = Object.fromEntries(Object.entries(value).filter(([, x]) => x !== undefined)), keys = Object.keys(live);
  const quantity = keys.length === 2 ? ["value", "unit"].every((k) => keys.includes(k)) : keys.length === 3 && ["$kind", "value", "unit"].every((k) => keys.includes(k));
  if (quantity) return Object.fromEntries([...["$kind", "value", "unit"].filter((k) => keys.includes(k))].map((k) => [k, ordered(live[k])]));
  return Object.fromEntries([...first.filter((k) => keys.includes(k)), ...keys.filter((k) => !first.includes(k)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))].map((k) => [k, ordered(live[k])]));
}

/** §3.1: resolve a profile projection whether the resolved row arrives eager or referenced. */
function projectionOf(value: unknown): DiagramProfileProjection | null {
  const own = value as { readonly projection?: DiagramProfileProjection | null; readonly load?: () => unknown }, lazy = typeof own?.load === "function" ? (own.load() as { readonly projection?: DiagramProfileProjection | null } | null) : null;
  return own?.projection ?? lazy?.projection ?? null;
}

/** §1.2/§3.1: the `meta | engram.diagram` mapping, table order, sorted pin list, `viewSchemaVersion` stripped. */
function markerFor(D: NativeSemanticDocument, meta: DiagramTabMeta | undefined, primary: ResolvedMetamodel, extra: readonly { metamodel: string; ref: string; contentDigest?: string }[], selfContained: boolean, current: boolean): Record<string, unknown> {
  const rest = Object.entries(meta ?? {}).filter(([k]) => !OWN_FIELDS.has(k) && !(k === "semanticSourceTab" && selfContained));
  const raw: Record<string, unknown> = { format: current ? "engram.sheet-diagram/0.2.0" : "engram.sheet-diagram/1", documentId: D.documentId, schemaVersion: D.schemaVersion, revision: D.revision,
    metamodel: primary.metamodel, ref: primary.ref, contentDigest: meta?.contentDigest ?? primary.contentDigest,
    profileRefs: D.profileRefs.length > 0 ? [...D.profileRefs] : [primary.profileId], ...(meta?.semanticSourceTab !== undefined && !selfContained ? { semanticSourceTab: meta.semanticSourceTab } : {}),
    ...Object.fromEntries(rest), ...(extra.length > 0 ? { extraMetamodels: extra } : {}) };
  const out = ordered(raw, MARKER_ORDER) as Record<string, unknown>;
  if (Array.isArray(out["extraMetamodels"])) out["extraMetamodels"] = (out["extraMetamodels"] as Record<string, unknown>[]).map((p) => Object.fromEntries(PIN_ORDER.filter((k) => k in p).map((k) => [k, p[k]])));
  return out;
}

/** §3.1 custom top-level 4: the view header mapping without its extracted occurrence maps. */
function viewHeader(source: NativeViewDocument, version: string, presentation: Record<string, unknown> | undefined, keepEmpty: boolean): Record<string, unknown> {
  const body = Object.fromEntries(Object.entries(source as unknown as Record<string, unknown>).filter(([k]) => !VIEW_EXTRA.has(k)));
  return ordered({ ...body, viewSchemaVersion: version, presentation, ...(keepEmpty ? { summaryLabels: {} } : {}) }, VIEW_ORDER) as Record<string, unknown>;
}

export function exportDiagramToSheetRows(bundle: PortableDiagramBundle, resolver: MetamodelResolver, options?: ExportDiagramOptions): ExportDiagramResult {
  return exportDiagramRows(bundle, resolver, options, false);
}

/** Writer for current self-contained semantic rows. View rows are assembled by the C4 writer. */
export function exportSemanticRows0xy(document: NativeSemanticDocument0xy, resolver: MetamodelResolver, options?: ExportDiagramOptions): ExportDiagramResult {
  return exportDiagramRows({ document } as unknown as PortableDiagramBundle, resolver, options, true);
}

function exportDiagramRows(bundle: PortableDiagramBundle, resolver: MetamodelResolver, options: ExportDiagramOptions | undefined, current: boolean): ExportDiagramResult {
  const tab = options?.tabName;
  const mkErr: Mk = (code: SheetDiagnosticCode, subjectRef: string, message: string, path = "", row = 2): SheetDiagnostic => ({ origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2, ...(tab === undefined ? {} : { tab }) });
  const stop = (ds: readonly SheetDiagnostic[]): ExportDiagramResult => ({ ok: false, diagnostics: sortDiagnostics(ds) });
  const level1 = current ? [] : checkDocumentGates(bundle, mkErr);
  if (current) {
    const issue = checkSemanticShape0xy(bundle.document);
    if (issue !== null) return stop([mkErr("sheet-semantic-shape-invalid", "", issue, toPointer(issue))]);
  }
  if (level1.length > 0) return stop(level1);
  const { document: D, view: V } = bundle;
  if ("views" in bundle) return stop([mkErr("sheet-format-unsupported", D.documentId, "use the explicit multi-view writer")]);
  const version = bundle.viewSchemaVersion ?? bundle.meta?.viewSchemaVersion ?? "2";
  const found = resolveBundleMetamodels(D, bundle.meta, resolver, mkErr);
  if (!found.ok) return stop([found.diagnostic]);
  const { primary, profilesById, extra } = found.value, collected = collectCandidateRows(D, V, bundle.layoutHints, bundle.folds, mkErr);
  if (!collected.ok) return stop(collected.diagnostics);
  const bijection = diagramBijection(V, mkErr);
  if (!bijection.ok) return stop(bijection.diagnostics);
  const marker = markerFor(D, bundle.meta, primary, extra, options?.selfContained === true, current);
  // §3.4: the link only survives a self-contained export that does not set `selfContained`.
  const linked = marker["semanticSourceTab"] !== undefined && options?.selfContained !== true;
  const presentation = V === undefined ? undefined : ordered({ ...(V.presentation as unknown as Record<string, unknown>), ...(bijection.kept === null ? {} : { diagram: bijection.kept }) }) as Record<string, unknown>;
  const struct = (enclosing: string) => (typeId: string): readonly import("../ontology-guardian/diagram-native-types.js").NativeAttributeSchema[] | null => {
    const defs = D.typeDefinitions as unknown as Record<string, unknown>, order = [enclosing, ...[...profilesById.keys()].filter((x) => x !== enclosing)];
    const hit = isRecord(defs[typeId]) ? defs[typeId] : order.flatMap((id) => projectionOf(profilesById.get(id))?.entityTypes ?? []).find((x) => isRecord(x) && x["id"] === typeId);
    return isRecord(hit) ? attributeSchemasOf(hit) : null;
  };
  /** §3.1: `entity`, `relation` and `port` runtime values through the untouched S5 codec. */
  const typed = (row: PreparedRow): unknown => {
    const proj = projectionOf(profilesById.get(row.effectiveProfile ?? primary.profileId)), pool = (row.bucket === "entity" ? proj?.entityTypes : row.bucket === "relation" ? proj?.relationTypes : proj?.portTypes ?? []) ?? [], item = (pool as readonly unknown[])
      .find((x) => isRecord(x) && x["id"] === row.raw["type"]) ?? (row.bucket === "entity" ? (D.typeDefinitions as unknown as Record<string, unknown>)[String(row.raw["type"])] : undefined);
    const attrs = encodeAttributes((row.raw["attributes"] ?? {}) as never, isRecord(item) ? attributeSchemasOf(item) : [], struct(row.effectiveProfile ?? primary.profileId));
    const roles = row.bucket === "relation" ? encodeEndpoints((row.raw["endpoints"] ?? []) as never, roleSchemasOf(item)) : null;
    if (!attrs.ok) return attrs;
    if (roles !== null && !roles.ok) return roles;
    const { profile, ...rest } = row.raw, foreign = typeof profile === "string" && profile !== primary.profileId, body = ordered({ ...rest, ...(foreign ? { profile } : {}), ...(roles !== null && roles.ok ? ordered(roles.value) as Record<string, unknown> : {}) });
    const head = row.bucket === "port" ? PORT_ORDER : row.bucket === "entity" ? ENTITY_ORDER : ["profile", "type", ...Object.keys(roles !== null && roles.ok ? roles.value : {}), "attributes"];
    const record = body as Record<string, unknown>;
    return Object.fromEntries(head.filter((k) => k in record).map((k) => [k, k === "attributes" && attrs.ok ? ordered(attrs.value) : record[k]]));
  };
  /** §1.3/§3.2/§3.3(a): one PreparedRow into its canonical `value` mapping. */
  const encodePreparedRow = (row: PreparedRow): EncodedRowOutcome => {
    if (row.bucket === "marker") return { ok: true, value: marker };
    if (TYPED.has(row.bucket)) {
      const value = typed(row);
      return "code" in (value as object) ? (value as Extract<EncodedRowOutcome, { ok: false }>) : { ok: true, value: value as Record<string, unknown> };
    }
    if (row.bucket === "view") return { ok: true, value: viewHeader(V as NativeViewDocument, version, presentation, V?.summaryLabels !== undefined && Object.keys(V.summaryLabels).length === 0) };
    if (row.bucket === "occ" && bijection.entities[row.mapKey] !== undefined) return { ok: true, value: ordered({ ...row.raw, presentation: bijection.entities[row.mapKey] }) as Record<string, unknown> };
    return { ok: true, value: ordered(row.raw) as Record<string, unknown> };
  };
  const rows: PreparedRow[] = [{ type: "meta", bucket: "marker", rank: 1, mapKey: "", key: "engram.diagram", raw: {} }, ...collected.rows.filter((r) => !(linked && r.rank >= 2 && r.rank <= 7))];
  return assembleSheetRows({ rows, columns: primary.sheetColumns, profilesById, typeDefinitions: D.typeDefinitions as unknown as Readonly<Record<string, unknown>>, primaryId: primary.profileId, encodeRow: encodePreparedRow,
    ...(options?.valuePolicyHook === undefined ? {} : { hook: options.valuePolicyHook }), ...(tab === undefined ? {} : { tabName: tab }), mkErr, sortDiagnostics });
}

export { toPointer };

/**
 * §2 H1/§6 A1W: the ordinary export of an UNCHANGED `/1` tab — the tab's own rows back, with only the marker
 * value moved to the canonical `0.1.0` coordinate. The re-render path above keeps writing the historical `/1`
 * spelling while the parser admits only that one (§6 A1), so an export never becomes unreadable.
 */
export type ExportBaselineTabResult = BaselineRewriteResult;
export function exportBaselineTab(tab: SheetTab, options?: BaselineRewriteOptions): ExportBaselineTabResult {
  return rewriteBaselineMarker(tab.rows, { ...options, tabName: options?.tabName ?? tab.name });
}
