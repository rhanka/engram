// S7a entry (SPEC_EVOL r3.2.1 §3.1 `importSheetRowsToDiagram` + `stringifyHostRows`): the
// seven-stage pipeline as the exact inverse of the merged S6 export (DESIGN-NOTE-s6-export §4).
// Stages 1–4 live in ./diagram-import-rows.js, the column half in ./diagram-import-columns.js,
// stages 4–5 in ./diagram-import-values.js and stages 6–7 in ./diagram-import-assemble.js.
import { diffMetamodelAgainstNative } from "./metamodel-diff.js";
import type { MetamodelGapReport } from "./metamodel-diff.js";
import { sortDiagnostics } from "./diagram-export-guards.js";
import { nativeStatusOf, policyRefuses, readMarker, resolvePrimary, resolveSecondaries } from "./diagram-import-values.js";
import { buildDocument, buildView, crossCheck, definitionsOf, shapeGuard } from "./diagram-import-assemble.js";
import { bucketOfRow, checkKeys, checkLimits, checkMarker, coreHeader, groupRows, normalizeCell, normHeader } from "./diagram-import-rows.js";
import { escSeg } from "./diagram-import-values.js";
import { isRecord } from "./metamodel-rows.js";
import { attributeSchemasOf } from "./value-codec.js";
import type { DecodedRow, Mk, StageResult } from "./diagram-import-rows.js";
import { mergePromoted, reconcileColumns, validColumns } from "./diagram-import-columns.js";
import type { DiagramTabMeta, MetamodelNativeStatus, MetamodelPolicy, MetamodelResolver, PortableDiagramBundle, ProfileMap, ProfileValidatorPort, ResolvedMetamodel, SheetColumn, SheetCryptoPort, SheetDiagnostic, SheetTab, ValuePolicyContext, ValuePolicyHook } from "./types.js";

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
/** §1.1: the scalar kinds a `promoted` column may carry (`quantity` is never one) plus the bare `/type`. */
const PROMOTED_KINDS = new Set(["text", "enum", "reference", "date", "boolean"]);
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
function columnTarget(c: SheetColumn, metas: readonly ResolvedMetamodel[], defs: Readonly<Record<string, unknown>>): boolean {
  if (!c.yamlPath.startsWith("/")) return false;
  if (c.mode !== "promoted" || c.yamlPath === "/type") return true;
  const attr = attrOf(c);
  if (attr === null || c.appliesTo.length === 0) return false;
  const applies = c.appliesTo as readonly string[];
  const pool = metas.flatMap((m) => [applies.includes("entity") ? m.projection?.entityTypes : undefined, applies.includes("relation") ? m.projection?.relationTypes : undefined,
    applies.includes("meta") ? m.projection?.portTypes : undefined].flatMap((list) => (list ?? []) as readonly unknown[]));
  // §3.3.1: a `typedef` definition is the entity pool the export also validates against.
  const types = [...pool, ...(applies.includes("entity") ? Object.values(defs) : [])].flatMap((i) => (isRecord(i) ? attributeSchemasOf(i) : []));
  const kinds = types.filter((s) => s.name === attr).map((s) => s.kind);
  return kinds.length > 0 && kinds.every((k) => PROMOTED_KINDS.has(k));
}

/** §3.3.2 stage 4: a row is eligible only when its own record type declares that scalar attribute. */
function eligibilityIn(metas: readonly ResolvedMetamodel[], defs: Readonly<Record<string, unknown>>): (row: DecodedRow, c: SheetColumn) => boolean {
  return (row, c) => {
    const bucket = bucketOfRow(row.type, row.key)?.bucket ?? "";
    if (!TYPED.has(bucket) || !(c.appliesTo as readonly string[]).includes(row.type)) return false;
    if (c.yamlPath === "/type") return true;
    const attr = attrOf(c);
    if (attr === null) return false;
    return metas.some((m) => { const item = findByType(m, bucket, typeOf(row), defs); return item !== null && attributeSchemasOf(item).some((s) => s.name === attr && PROMOTED_KINDS.has(s.kind)); });
  };
}

/** §1.1: the schema `kind` a promoted column writes into, so a `boolean` cell materializes as a boolean. */
function booleanAttrOf(metas: readonly ResolvedMetamodel[], defs: Readonly<Record<string, unknown>>, row: DecodedRow, c: SheetColumn): boolean {
  const attr = attrOf(c), bucket = bucketOfRow(row.type, row.key)?.bucket ?? "";
  if (attr === null || !TYPED.has(bucket)) return false;
  return metas.some((m) => { const item = findByType(m, bucket, typeOf(row), defs); return item !== null && attributeSchemasOf(item).some((s) => s.name === attr && s.kind === "boolean"); });
}

/** §1.1 stage 1: header row, row limits and per-cell normalization, refusing before any grouping. */
function stage1(rawRows: readonly (readonly unknown[])[], options: ImportDiagramOptions | undefined, mk: Mk): StageResult<{ readonly head: string[]; readonly data: readonly { readonly cells: readonly string[]; readonly row: number }[] }> {
  const mode = options?.mode ?? "portable", head = (rawRows[0] ?? []).map((c) => (typeof c === "string" ? normHeader(c) : ""));
  while (head.length > 3 && head[head.length - 1] === "") head.pop();
  const named = head.filter((h) => h !== ""), duplicate = named.length !== new Set(named).size;
  if (!coreHeader(head) || duplicate) return { ok: false, diagnostics: [mk("sheet-header-invalid", head.join(","), "row 1 must hold type, key, value [, part] once each, normalized", "", 1)] };
  const limits = checkLimits(rawRows.length - 1, options, mk), data: { readonly cells: readonly string[]; readonly row: number }[] = [];
  if (limits.length > 0) return { ok: false, diagnostics: limits };
  for (const [i, row] of rawRows.slice(1).entries()) {
    const cells: string[] = [], diagnostics: SheetDiagnostic[] = [];
    for (const cell of row) { const norm = normalizeCell(cell, mode, mk, i + 2); if (norm.ok) cells.push(norm.value); else diagnostics.push(...norm.diagnostics); }
    if (diagnostics.length > 0) return { ok: false, diagnostics };
    data.push({ cells, row: i + 2 });
  }
  return { ok: true, value: { head, data } };
}

/** §3.1 `importSheetRowsToDiagram`: stages 1–7 over a canonical `string[][]`. */
export function importSheetRowsToDiagram(rawRows: readonly (readonly unknown[])[], resolver: MetamodelResolver, options?: ImportDiagramOptions): ImportDiagramResult {
  const tab = options?.tabName, mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2, ...(tab === undefined ? {} : { tab }) });
  const stop = (ds: readonly SheetDiagnostic[], extra: MetamodelPolicyRefusal = { metamodelStatus: "native" }): ImportDiagramResult => ({ ...extra, ok: false, bundle: null, diagnostics: sortDiagnostics(ds) });
  // Stage 1: header, limits, host cells; stage 2: `part` grouping, then the strict YAML 1.2 parse.
  const first = stage1(rawRows, options, mk);
  if (!first.ok) return stop(first.diagnostics);
  const { head, data } = first.value, marker = checkMarker(data, data.find((d) => d.cells.some((c) => c.trim() !== ""))?.row ?? 0, mk);
  if (marker.length > 0) return stop(marker);
  const grouped = groupRows(data, head, mk, options?.maxParts);
  if (!grouped.ok) return stop(grouped.diagnostics);
  const keys = checkKeys(grouped.value.rows, mk);
  if (keys.length > 0) return stop(keys);
  const rows = grouped.value.rows, row = rows.find((r) => r.type === "meta" && r.key === "engram.diagram")!, read = readMarker(row, mk);
  if (!read.ok) return stop(read.diagnostics);
  const found = resolvePrimary(read.value, resolver, mk, row.row);
  if (!found.ok) return stop(found.diagnostics);
  const primary = found.value, subject = `${primary.metamodel}|${primary.ref}`, policy = options?.metamodelPolicy ?? "refuse-modified";
  // §1.2 stage 5: the secondary profiles the tab resolves to, `extraMetamodels` pins first.
  const secondaries = resolveSecondaries(read.value, primary, resolver, policy, row.row, mk);
  if (!secondaries.ok) return stop(secondaries.diagnostics);
  const profiles: ProfileMap = secondaries.value, metas = [...profiles.values()], defs = definitionsOf(rows);
  // §4 stage 5: the status is recomputed at the refusal point (§2.2 stage 5), not trusted from a cell.
  const status = nativeStatusOf(primary, resolver.listPins()), gapReport = status === "modified" ? diffMetamodelAgainstNative(primary, resolver.listPins()) : undefined;
  const verdict = { metamodelStatus: status, ...(gapReport === undefined ? {} : { gapReport }) };
  if (policyRefuses(status, policy)) {
    const code = status === "invalid" ? "sheet-metamodel-invalid" : "sheet-metamodel-digest-mismatch";
    return stop([mk(code, subject, `metamodelPolicy ${policy} refuses the ${status} row ${subject} (#21)`, "/metamodel", row.row)], verdict);
  }
  const columns = primary.sheetColumns, eligible = eligibilityIn(metas, defs), booleanAttr = (r: DecodedRow, c: SheetColumn): boolean => booleanAttrOf(metas, defs, r, c);
  const conflicts = [...validColumns(columns, (c) => columnTarget(c, metas, defs), mk), ...reconcileColumns(rows, rows, columns, head, eligible, mk)];
  if (conflicts.length > 0) return stop(conflicts, verdict);
  const merged = rows.map((r) => mergePromoted(r, columns, head, eligible, booleanAttr));
  const built = buildDocument(merged, primary, resolver, profiles, read.value, mk), rebuilt = buildView(merged, mk);
  if (!built.ok) return stop(built.diagnostics, verdict);
  if (!rebuilt.ok) return stop(rebuilt.diagnostics, verdict);
  const version = rebuilt.value.version, shapes = [...shapeGuard(built.value.document, rebuilt.value.view, version, mk), ...crossCheck(built.value.document, rebuilt.value.view, mk)];
  if (shapes.length > 0) return stop(shapes, verdict);
  const { document, layout } = built.value;
  // §1.2/§3.1 + SPEC §3.1 `normalizeMeta`: `viewSchemaVersion` lives on the view row and on the bundle
  // only (`bundle.viewSchemaVersion`), so the returned marker is the sheet marker and nothing else.
  const tabMeta = read.value, view = rebuilt.value.view;
  const bundle: PortableDiagramBundle = { document, ...(view === undefined ? {} : { view }), viewSchemaVersion: version,
    ...(layout["hints"] === undefined ? {} : { layoutHints: layout["hints"] }), ...(layout["folds"] === undefined ? {} : { folds: layout["folds"] }), meta: tabMeta };
  // §5#5 D-11: import visits each row with its complete parsed YAML mapping *after* merging `promoted`
  // columns (before the codec decodes it), so the hook sees what the sheet claimed.
  const claims = merged.filter((r) => r.key !== "engram.diagram").map((r) => ({ row: r, value: r.value }));
  const hookRun = runHook(claims, columns, head, options, primary, mk);
  if (!hookRun.ok) return stop(hookRun.diagnostics, verdict);
  const validatedPort = options?.profileValidator, seen = validatedPort === undefined ? [] : validatedPort({ document, ...(view === undefined ? {} : { view }), meta: tabMeta });
  const allDiags = [...hookRun.value, ...seen];
  if (allDiags.some((d) => d.severity === "error")) return stop(allDiags, verdict);
  return { ok: true, validated: validatedPort !== undefined, bundle, meta: tabMeta, ...verdict, diagnostics: sortDiagnostics(allDiags) };
}

/** §5#5 D-11: sheet row order on import, one whole-record claim then each non-empty declared cell. */
function runHook(claims: readonly { readonly row: DecodedRow; readonly value: Record<string, unknown> }[], columns: readonly SheetColumn[], head: readonly string[], options: ImportDiagramOptions | undefined, primary: ResolvedMetamodel, mk: Mk): StageResult<readonly SheetDiagnostic[]> {
  const hook = options?.valuePolicyHook, tab = options?.tabName, diagnostics: SheetDiagnostic[] = [];
  if (hook === undefined) return { ok: true, value: [] };
  for (const { row, value } of claims) {
    const bucket = bucketOfRow(row.type, row.key)?.bucket ?? "";
    const profile = typeof value["profile"] === "string" ? (value["profile"] as string) : TYPED.has(bucket) ? primary.profileId : undefined;
    const cells = columns.map((c) => ({ path: `/columns/${escSeg(c.header)}`, value: row.cells[head.indexOf(c.header)] ?? "" })).filter((x) => x.value !== "");
    for (const claim of [{ path: "", value }, ...cells]) {
      const ctx = { direction: "import", ...(tab === undefined ? {} : { tabName: tab }), row: row.row, rowType: row.type, key: row.key, ...(profile === undefined ? {} : { profile }),
        ...(TYPED.has(bucket) ? { recordType: String(value["type"] ?? "") } : {}), path: claim.path, value: claim.value } as unknown as ValuePolicyContext;
      let out: readonly SheetDiagnostic[];
      try { out = hook(ctx); } catch (e) { return { ok: false, diagnostics: [...diagnostics, mk("sheet-policy-hook-error", row.key, e instanceof Error ? e.message : String(e), claim.path, row.row)] }; }
      diagnostics.push(...out);
      if (out.some((d) => d.severity === "error")) return { ok: false, diagnostics };
    }
  }
  return { ok: true, value: diagnostics };
}
