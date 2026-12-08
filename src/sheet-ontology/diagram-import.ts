// S7a entry (SPEC_EVOL r3.2.1 §3.1 `importSheetRowsToDiagram` + `stringifyHostRows`): the
// seven-stage pipeline as the exact inverse of the merged S6 export (DESIGN-NOTE-s6-export §4).
// Stages 1–4 live in ./diagram-import-rows.js, the column half in ./diagram-import-columns.js,
// stages 4–5 in ./diagram-import-values.js and stages 6–7 in ./diagram-import-assemble.js.
import { diffMetamodelAgainstNative } from "./metamodel-diff.js";
import type { MetamodelGapReport } from "./metamodel-diff.js";
import { sortDiagnostics } from "./diagram-export-guards.js";
import { nativeStatusOf, policyRefuses, readMarker, resolvePrimary } from "./diagram-import-values.js";
import { buildDocument, buildView, crossCheck, definitionsOf, shapeGuard } from "./diagram-import-assemble.js";
import { checkKeys, checkLimits, checkMarker, coreHeader, groupRows } from "./diagram-import-rows.js";
import { isRecord } from "./metamodel-rows.js";
import { attributeSchemasOf } from "./value-codec.js";
import type { DecodedRow, Mk, StageResult } from "./diagram-import-rows.js";
import { mergePromoted, reconcileColumns, validColumns } from "./diagram-import-columns.js";
import type { DiagramTabMeta, MetamodelNativeStatus, MetamodelPolicy, MetamodelResolver, PortableDiagramBundle, ProfileValidatorPort, ResolvedMetamodel, SheetColumn, SheetCryptoPort, SheetDiagnostic, SheetTab, ValuePolicyContext, ValuePolicyHook } from "./types.js";

export { stringifyHostRows } from "./diagram-import-columns.js";
export type { HostHeaderSpec, StringifyHostResult } from "./diagram-import-columns.js";

export interface ImportDiagramOptions {
  readonly mode?: "portable" | "sheets-only"; readonly metamodelPolicy?: MetamodelPolicy;
  readonly profileValidator?: ProfileValidatorPort; readonly crypto?: SheetCryptoPort;
  readonly valuePolicyHook?: ValuePolicyHook; readonly tabName?: string; readonly tabs?: readonly SheetTab[];
  readonly maxRows?: number; readonly maxParts?: number;
}
export type MetamodelPolicyRefusal = { readonly metamodelStatus: MetamodelNativeStatus; readonly gapReport?: MetamodelGapReport };
export type ImportDiagramResult =
  | ({ readonly ok: true; readonly validated: boolean; readonly bundle: PortableDiagramBundle; readonly meta: DiagramTabMeta; readonly metamodelStatus: MetamodelNativeStatus;
      readonly gapReport?: MetamodelGapReport; readonly diagnostics: readonly SheetDiagnostic[] })
  | ({ readonly ok: false; readonly bundle: null; readonly diagnostics: readonly SheetDiagnostic[] } & MetamodelPolicyRefusal);

const TYPED = new Set(["entity", "relation", "port"]);
/** §3.2: the kinds whose attribute value renders as one scalar cell, so a promoted column can carry it. */
const SCALAR_KINDS = new Set(["text", "enum", "reference", "date", "boolean", "quantity"]);
const UNESCAPE = (t: string): string => t.replace(/~1/g, "/").replace(/~0/g, "~");

/** §3.3.1: the declared type id of a row and the attribute name a column pointer names. */
function typeOf(row: DecodedRow): string { const v = row.value["type"]; return typeof v === "string" ? v : ""; }
function attrOf(c: SheetColumn): string | null { const m = /^\/attributes\/([^/]+)$/.exec(c.yamlPath); return m === null ? null : UNESCAPE(m[1]!); }

/** §3.3.1: the declared type of a row, whether it is a profile `*Type` or a `typedef` definition. */
function findByType(meta: ResolvedMetamodel, rowType: string, id: string, defs: Readonly<Record<string, unknown>>): Record<string, unknown> | null {
  const proj = meta.projection, pool = (rowType === "entity" ? proj?.entityTypes : rowType === "relation" ? proj?.relationTypes : proj?.portTypes) ?? [];
  const hit = (pool as readonly unknown[]).find((x) => isRecord(x) && x["id"] === id) ?? (rowType === "entity" ? defs[id] : undefined);
  return isRecord(hit) ? hit : null;
}

/** §3.3.1 stage 4: every promoted column targets `/type` or one declared scalar attribute, even with 0 rows. */
function columnTarget(c: SheetColumn, meta: ResolvedMetamodel, defs: Readonly<Record<string, unknown>>): boolean {
  if (!c.yamlPath.startsWith("/")) return false;
  if (c.mode !== "promoted" || c.yamlPath === "/type") return true;
  const attr = attrOf(c);
  if (attr === null || c.appliesTo.length === 0) return false;
  const applies = c.appliesTo as readonly string[];
  const pool = [applies.includes("entity") ? meta.projection?.entityTypes : undefined, applies.includes("relation") ? meta.projection?.relationTypes : undefined,
    applies.includes("meta") ? meta.projection?.portTypes : undefined].flatMap((list) => (list ?? []) as readonly unknown[]);
  // §3.3.1: a `typedef` definition is the entity pool the export also validates against.
  const types = [...pool, ...(applies.includes("entity") ? Object.values(defs) : [])].flatMap((i) => (isRecord(i) ? attributeSchemasOf(i) : []));
  const kinds = types.filter((s) => s.name === attr).map((s) => s.kind);
  return kinds.length > 0 && kinds.every((k) => SCALAR_KINDS.has(k));
}

/** §1.3: the bucket a row key names; `entity`/`relation` carry their bare key, so the row type is the bucket. */
function bucketOf(row: DecodedRow): string { const cut = row.key.indexOf(":"); return cut < 1 ? row.type : row.key.slice(0, cut); }

/** §3.3.2 stage 4: a row is eligible only when its own record type declares that scalar attribute. */
function eligibilityIn(metas: readonly ResolvedMetamodel[], defs: Readonly<Record<string, unknown>>): (row: DecodedRow, c: SheetColumn) => boolean {
  return (row, c) => {
    const bucket = bucketOf(row);
    if (!TYPED.has(bucket) || !(c.appliesTo as readonly string[]).includes(row.type)) return false;
    if (c.yamlPath === "/type") return true;
    const attr = attrOf(c);
    if (attr === null) return false;
    return metas.some((m) => { const item = findByType(m, bucket, typeOf(row), defs); return item !== null && attributeSchemasOf(item).some((s) => s.name === attr && SCALAR_KINDS.has(s.kind)); });
  };
}

/** §3.1 `importSheetRowsToDiagram`: stages 1–7 over a canonical `string[][]`. */
export function importSheetRowsToDiagram(rawRows: readonly (readonly unknown[])[], resolver: MetamodelResolver, options?: ImportDiagramOptions): ImportDiagramResult {
  const tab = options?.tabName, mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2, ...(tab === undefined ? {} : { tab }) });
  const stop = (ds: readonly SheetDiagnostic[], extra: MetamodelPolicyRefusal = { metamodelStatus: "native" }): ImportDiagramResult => ({ ...extra, ok: false, bundle: null, diagnostics: sortDiagnostics(ds) });
  // Stage 1: header, limits, host cells; stage 2: `part` grouping, then the strict YAML 1.2 parse.
  const head = (rawRows[0] ?? []).map((c) => (typeof c === "string" ? c.trim().toLowerCase() : ""));
  if (!coreHeader(head) || new Set(head).size !== head.length) return stop([mk("sheet-header-invalid", head.join(","), "row 1 must hold type, key, value [, part] once each, normalized", "", 1)]);
  const limits = checkLimits(rawRows.length - 1, options, mk);
  if (limits.length > 0) return stop(limits);
  const data = rawRows.slice(1).map((cells, i) => ({ cells: cells.map((c) => String(c ?? "")), row: i + 2 })), first = data.find((d) => d.cells.some((c) => c.trim() !== ""));
  const marker = checkMarker(data, first === undefined ? 0 : first.row, mk);
  if (marker.length > 0) return stop(marker);
  const grouped = groupRows(data, head, mk);
  if (!grouped.ok) return stop(grouped.diagnostics);
  const keys = checkKeys(grouped.value.rows, mk);
  if (keys.length > 0) return stop(keys);
  const rows = grouped.value.rows, read = readMarker(rows.find((r) => r.type === "meta" && r.key === "engram.diagram")!, mk);
  if (!read.ok) return stop(read.diagnostics);
  const found = resolvePrimary(read.value, resolver, mk);
  if (!found.ok) return stop(found.diagnostics);
  const primary = found.value, subject = `${primary.metamodel}|${primary.ref}`, policy = options?.metamodelPolicy ?? "refuse-modified";
  // §4 stage 5: the status is recomputed at the refusal point (§2.2 stage 5), not trusted from a cell.
  const status = nativeStatusOf(primary), gapReport = status === "modified" ? diffMetamodelAgainstNative(primary, resolver.listPins()) : undefined;
  const verdict = { metamodelStatus: status, ...(gapReport === undefined ? {} : { gapReport }) };
  if (policyRefuses(status, policy)) {
    const code = status === "invalid" ? "sheet-metamodel-invalid" : "sheet-metamodel-digest-mismatch";
    return stop([mk(code, subject, `metamodelPolicy ${policy} refuses the ${status} row ${subject} (#21)`, "/metamodel")], verdict);
  }
  const columns = primary.sheetColumns, eligible = eligibilityIn([primary], {});
  const conflicts = [...validColumns(columns, (c) => columnTarget(c, primary, definitionsOf(rows)), mk), ...reconcileColumns(rows, rows, columns, head, eligible, mk)];
  if (conflicts.length > 0) return stop(conflicts);
  const merged = rows.map((r) => mergePromoted(r, columns, head, eligible));
  const built = buildDocument(merged, primary, resolver, read.value, columns, mk);
  if (!built.ok) return stop(built.diagnostics);
  const rebuilt = buildView(merged, mk);
  if (!rebuilt.ok) return stop(rebuilt.diagnostics);
  const version = rebuilt.value.version, shapes = [...shapeGuard(built.value.document, rebuilt.value.view, version, mk), ...crossCheck(built.value.document, rebuilt.value.view, mk)];
  if (shapes.length > 0) return stop(shapes);
  const { document, layout, readable } = built.value;
  // §1.2/§3.1 + SPEC §3.1 `normalizeMeta`: `viewSchemaVersion` lives on the view row and on the bundle
  // only (`bundle.viewSchemaVersion`), so the returned marker is the sheet marker and nothing else.
  const tabMeta = read.value;
  const bundle: PortableDiagramBundle = { document, ...(rebuilt.value.view === undefined ? {} : { view: rebuilt.value.view }), viewSchemaVersion: version,
    ...(layout["hints"] === undefined ? {} : { layoutHints: layout["hints"] }), ...(layout["folds"] === undefined ? {} : { folds: layout["folds"] }), meta: tabMeta };
  // §5#5 D-11: import visits each row with its complete parsed YAML mapping *after* merging `promoted`
  // columns (before the codec decodes it), so the hook sees what the sheet claimed.
  const claims = merged.filter((r) => r.key !== "engram.diagram").map((r) => ({ row: r, value: r.value }));
  const hookRun = runHook(claims, columns, head, options, primary, mk);
  if (!hookRun.ok) return stop(hookRun.diagnostics);
  const validatedPort = options?.profileValidator;
  const seen = validatedPort === undefined ? [] : validatedPort({ document, ...(rebuilt.value.view === undefined ? {} : { view: rebuilt.value.view }), meta: tabMeta });
  if (seen.some((d) => d.severity === "error")) return stop(seen, verdict);
  return { ok: true, validated: validatedPort !== undefined, bundle, meta: tabMeta, ...verdict, diagnostics: sortDiagnostics([...hookRun.value, ...seen]) };
}

/** §5#5 D-11: sheet row order on import, one whole-record claim then each non-empty declared cell. */
function runHook(claims: readonly { readonly row: DecodedRow; readonly value: Record<string, unknown> }[], columns: readonly SheetColumn[], head: readonly string[], options: ImportDiagramOptions | undefined, primary: ResolvedMetamodel, mk: Mk): StageResult<readonly SheetDiagnostic[]> {
  const hook = options?.valuePolicyHook, tab = options?.tabName;
  if (hook === undefined) return { ok: true, value: [] };
  const diagnostics: SheetDiagnostic[] = [];
  for (const { row, value } of claims) {
    const bucket = bucketOf(row);
    const profile = typeof value["profile"] === "string" ? (value["profile"] as string) : TYPED.has(bucket) ? primary.profileId : undefined;
    const cells = columns.map((c) => ({ path: `/columns/${c.header}`, value: row.cells[head.indexOf(c.header)] ?? "" })).filter((x) => x.value !== "");
    for (const claim of [{ path: "", value }, ...cells]) {
      const ctx = { direction: "import", ...(tab === undefined ? {} : { tabName: tab }), row: row.row, rowType: row.type, key: row.key, ...(profile === undefined ? {} : { profile }),
        ...(TYPED.has(bucket) ? { recordType: String(value["type"] ?? "") } : {}), path: claim.path, value: claim.value } as unknown as ValuePolicyContext;
      let out: readonly SheetDiagnostic[];
      try { out = hook(ctx); } catch (e) { return { ok: false, diagnostics: [...diagnostics, mk("sheet-policy-hook-error", row.key, e instanceof Error ? e.message : String(e), claim.path, row.row)] }; }
      diagnostics.push(...out);
      if (out.some((d) => d.severity === "error")) return { ok: true, value: diagnostics };
    }
  }
  return { ok: true, value: diagnostics };
}
