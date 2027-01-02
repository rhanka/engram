// S3b1a: metamodel tab parse + pure P-CONTENT-DIAGRAM preimage (§2.1, §3.1
// parse half, §3.4). Zero `node:*` imports. S3b1b (metamodel-export.ts)
// imports checkValue + contentPreimage from here; never the reverse.
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import type { MappingEntry } from "../ontology-guardian/types.js";
import { deriveMajor, expandMatrixEncoding, NATIVE_DIAGRAM_PROFILE_PINS } from "./metamodel-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "./node-crypto.js";
import { MAX_PARTS_PER_KEY, MAX_ROWS_PER_TAB, type MetamodelNativeStatus, type MetamodelResolver, type NativeProfilePin, type ResolvedMetamodel, type SheetColumn, type SheetCryptoPort, type SheetDiagnostic, type SheetDiagnosticCode } from "./types.js";
import { canonicalJsonBytes, joinCellParts, parseYamlCell } from "./yaml-cell.js";
export interface ParsedMetamodelRow { readonly metamodel: string; readonly ref: string; readonly value: Record<string, unknown>; readonly projection: DiagramProfileProjection | null;
  readonly sheetColumns: readonly SheetColumn[]; readonly mapping: readonly MappingEntry[]; readonly baseRef: { readonly metamodel: string; readonly ref: string; readonly contentDigest: string } | null; readonly diagnostics: readonly SheetDiagnostic[]; }
export interface ParseMetamodelResult { readonly ok: boolean; readonly entries: readonly ParsedMetamodelRow[]; readonly diagnostics: readonly SheetDiagnostic[]; }
interface Group { readonly metamodel: string; readonly ref: string; readonly firstRow: number; readonly cells: { readonly text: string; readonly part: string; readonly row: number; readonly native: string }[]; }
const MM_RE = /^[a-z][a-z0-9-]{0,39}$/, HEX_RE = /^[0-9a-f]{64}$/, PART_RE = /^[1-9][0-9]*$/;
import { isEngram0xyVersion } from "./format-version.js";

export const FORMAT = "engram.sheet-metamodel/1";
/** §4: the same stem at the canonical `/0.1.0` spelling; a reader admits either and the writer keeps `FORMAT`. */
export const FORMAT_ALIAS = "engram.sheet-metamodel/0.1.0";
/** §4: the derived `_workbook | index/1` row at either spelling; its value must agree with whichever key carries it. */
export const INDEX_KEYS: ReadonlySet<string> = new Set(["index/1", "index/0.1.0"]);
const FORMATS: ReadonlySet<string> = new Set([FORMAT, FORMAT_ALIAS]);
function normHeader(h: string): string { return h.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[\s-]+/g, "_"); }
function err(code: SheetDiagnosticCode, message: string, row?: number, path = "", subjectRef = "", nativeCode?: string, column = 1): SheetDiagnostic { return { origin: "engram", severity: "error", code, nativeCode: nativeCode ?? code, path, subjectRef, message, ...(row === undefined ? {} : { row, column }) }; }
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v); export const asArray = (v: unknown): readonly unknown[] | null => (Array.isArray(v) ? v : null);
const stub = (metamodel: string, ref: string, d: readonly SheetDiagnostic[], value: Record<string, unknown> = {}): ParsedMetamodelRow => ({ metamodel, ref, value, projection: null, sheetColumns: [], mapping: [], baseRef: null, diagnostics: [...d] });
export function contentPreimage(p: DiagramProfileProjection): Record<string, unknown> {
  return { completeness: p.completeness, constraints: [...p.constraints], entityTypes: [...p.entityTypes], limits: { maxEntities: p.limits.maxEntities ?? null, maxRelations: p.limits.maxRelations ?? null, maxEndpointsPerRelation: p.limits.maxEndpointsPerRelation ?? null }, portTypes: [...p.portTypes], profile: p.profile, relationTypes: [...p.relationTypes] };
}
function isMappingEntry(m: unknown): m is MappingEntry {
  if (!isRecord(m)) return false;
  const k = m["kind"];
  if (k === "rename" || k === "type" || k === "vocabulary") return typeof m["from"] === "string" && typeof m["to"] === "string";
  if (k === "endpoint") return typeof m["from"] === "string" && typeof m["to"] === "string" && typeof m["role"] === "string";
  if (k === "cardinality") return typeof m["subject"] === "string" && typeof m["chosenMin"] === "number" && Number.isFinite(m["chosenMin"]) && typeof m["chosenMax"] === "number" && Number.isFinite(m["chosenMax"]);
  if (k === "hierarchy") return typeof m["relationId"] === "string" && typeof m["parentRole"] === "string" && typeof m["childRole"] === "string" && (m["chosenShape"] === "tree" || m["chosenShape"] === "dag");
  if (k === "severity") return typeof m["ruleId"] === "string" && typeof m["phase"] === "string" && typeof m["readinessPolicy"] === "string" && typeof m["chosenSeverity"] === "string";
  return false;
}
export function parseMetamodelRows(rows: readonly (readonly string[])[], options?: { readonly maxRows?: number; readonly maxParts?: number; readonly current?: boolean }): ParseMetamodelResult {
  const maxRows = Number.isFinite(options?.maxRows) ? Math.min(options!.maxRows!, MAX_ROWS_PER_TAB) : MAX_ROWS_PER_TAB;
  if (rows.length > maxRows) return { ok: false, entries: [], diagnostics: [err("sheet-cell-limit-exceeded", `tab holds ${rows.length} rows, max ${maxRows}`)] };
  const names = (rows[0] ?? []).map(normHeader);
  if (!["metamodel", "ref", "value"].every((n) => names.includes(n)) || new Set(names).size !== names.length) return { ok: false, entries: [], diagnostics: [err("sheet-header-invalid", "row 1 must hold metamodel, ref, value with no duplicate normalized headers", 1)] };
  const mi = names.indexOf("metamodel"), ri = names.indexOf("ref"), vi = names.indexOf("value"), pi = names.indexOf("part"), ni = names.indexOf("native_status");
  const groups = new Map<string, Group>();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    if ((r[mi] ?? "") === "" && (r[ri] ?? "") === "" && (r[vi] ?? "") === "" && (pi < 0 || (r[pi] ?? "").trim() === "")) continue;
    const mm = (r[mi] ?? "").trim(), ref = (r[ri] ?? "").trim();
    if (mm === "_workbook" && INDEX_KEYS.has(ref)) continue;
    const key = mm + String.fromCharCode(0) + ref;
    const cell = { text: r[vi] ?? "", part: (pi < 0 ? "" : (r[pi] ?? "")).trim(), row: i + 1, native: (ni < 0 ? "" : (r[ni] ?? "")).trim() };
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { metamodel: mm, ref, firstRow: i + 1, cells: [cell] });
    else g.cells.push(cell);
  }
  const maxParts = Number.isFinite(options?.maxParts) ? Math.min(options!.maxParts!, MAX_PARTS_PER_KEY) : MAX_PARTS_PER_KEY;
  const entries: ParsedMetamodelRow[] = [], diagnostics: SheetDiagnostic[] = [];
  for (const g of groups.values()) {
    const sub = `${g.metamodel}|${g.ref}`;
    const failAt = (row: number, code: SheetDiagnosticCode, path: string, message: string, nativeCode?: string): void => { const d = err(code, message, row, path, sub, nativeCode, mi + 1); entries.push(stub(g.metamodel, g.ref, [d])); diagnostics.push(d); };
    const blanks = g.cells.filter((c) => c.part === ""), numbered = g.cells.filter((c) => c.part !== "");
    if (g.cells.length > 1 && blanks.length === g.cells.length) { failAt(g.firstRow, "sheet-duplicate-key", "/ref", `duplicate ${g.metamodel} | ${g.ref} outside a part sequence`); continue; }
    if (blanks.length > 0 && numbered.length > 0) { failAt(g.firstRow, "sheet-part-sequence-invalid", "/part", `mixed blank and numbered parts for ${g.metamodel} | ${g.ref}`); continue; }
    if (numbered.length > 0 && !numbered.every((c) => PART_RE.test(c.part) && Number.isSafeInteger(Number(c.part)))) { failAt(g.firstRow, "sheet-part-sequence-invalid", "/part", `invalid part number for ${g.metamodel} | ${g.ref}`); continue; }
    if (numbered.length > 0) {
      const nums = numbered.map((c) => Number(c.part)).sort((a, b) => a - b);
      if (new Set(nums).size !== nums.length || !nums.every((n, i) => n === i + 1)) { failAt(g.firstRow, "sheet-part-sequence-invalid", "/part", `non-contiguous part sequence for ${g.metamodel} | ${g.ref}`); continue; }
    }
    if (g.cells.length > maxParts) { failAt(g.firstRow, "sheet-cell-limit-exceeded", "/part", `${g.cells.length} parts exceed ${maxParts} for ${g.metamodel} | ${g.ref}`); continue; }
    const ordered = numbered.length > 0 ? [...numbered].sort((a, b) => Number(a.part) - Number(b.part)) : g.cells;
    if (ordered.some((c, i) => i > 0 && c.native !== "")) { failAt(ordered[0]!.row, "sheet-column-value-conflict", "/native_status", `continuation-native-status: non-blank native_status on continuation part for ${g.metamodel} | ${g.ref}`); continue; }
    const parsed = parseYamlCell(joinCellParts(ordered.map((c) => c.text)));
    if (!parsed.ok) { failAt(ordered[0]!.row, parsed.code, "/value", parsed.message, parsed.nativeCode); continue; }
    const checked = checkValue(g.metamodel, g.ref, parsed.value, ordered[0]!.row, mi, options?.current);
    entries.push(checked);
    diagnostics.push(...checked.diagnostics);
  }
  return { ok: !diagnostics.some((d) => d.severity === "error"), entries, diagnostics };
}
function expandConstraint(c: unknown, current: boolean): unknown {
  if (!isRecord(c) || !isRecord(c["matrixEncoding"])) return c;
  const m = c["matrixEncoding"];
  if (m["format"] !== (current ? "archimate-compact-0.1.0" : "archimate-compact-v1")) throw new Error("unknown matrixEncoding format");
  const tuples = expandMatrixEncoding({ relationKey: m["relationKey"] as Readonly<Record<string, string>>, conceptNames: m["conceptNames"] as readonly string[], rows: m["rows"] as readonly string[] });
  if (c["tuples"] !== undefined && canonicalJsonBytes(tuples) !== canonicalJsonBytes(c["tuples"])) throw new Error("matrixEncoding and declared tuples disagree");
  return { ...Object.fromEntries(Object.entries(c).filter(([k]) => k !== "matrixEncoding")), tuples };
}
function checkColumns(value: Record<string, unknown>): SheetColumn[] {
  const raw = value["sheetColumns"] === undefined ? [] : value["sheetColumns"];
  if (!Array.isArray(raw)) throw new Error("value sheetColumns must be an array");
  const seen = new Set<string>();
  return raw.map((sc) => {
    if (!isRecord(sc) || typeof sc["header"] !== "string" || sc["header"] === "" || seen.has(sc["header"]) || !Array.isArray(sc["appliesTo"]) || !(sc["appliesTo"] as readonly unknown[]).every((a) => a === "meta" || a === "entity" || a === "relation" || a === "constraint" || a === "view") || typeof sc["yamlPath"] !== "string" || !sc["yamlPath"].startsWith("/") || (sc["mode"] !== "derived" && sc["mode"] !== "promoted")) throw new Error("malformed sheetColumns entry");
    seen.add(sc["header"]);
    return { header: sc["header"], appliesTo: sc["appliesTo"] as SheetColumn["appliesTo"], yamlPath: sc["yamlPath"], mode: sc["mode"] };
  });
}
export function checkValue(metamodel: string, ref: string, value: Record<string, unknown>, first: number, mi: number, current = false): ParsedMetamodelRow {
  const sub = `${metamodel}|${ref}`;
  const fail = (code: SheetDiagnosticCode, path: string, message: string): ParsedMetamodelRow => stub(metamodel, ref, [err(code, message, first, path, sub, undefined, mi + 1)], value);
  if (!MM_RE.test(metamodel)) return fail("sheet-meta-field-invalid", "/metamodel", `malformed metamodel ${metamodel}`);
  if (ref === "") return fail("sheet-meta-field-invalid", "/ref", "ref must be a non-empty string");
  const format = value["format"];
  if (typeof format !== "string" || (current ? format !== FORMAT_ALIAS : !FORMATS.has(format))) return fail("sheet-format-unsupported", "/format", `unknown metamodel format ${typeof format === "string" ? format : typeof format}`);
  if (value["name"] !== metamodel) return fail("sheet-meta-field-invalid", "/name", "value name must equal the metamodel column");
  if (value["version"] !== ref) return fail("sheet-meta-field-invalid", "/version", "value version must equal the ref column");
  const id = value["id"], major = current ? undefined : deriveMajor(ref) ?? undefined;
  const validId = current
    ? isEngram0xyVersion(ref) && id === `${metamodel}@${ref}`
    : typeof id === "string" && new RegExp(`^${metamodel}@(0|[1-9][0-9]*)$`).test(id) && (major === undefined || id === `${metamodel}@${major}`);
  if (typeof id !== "string" || !validId) return fail("sheet-meta-field-invalid", "/id", current ? "value id must read <metamodel>@<exact version>" : "value id must read <metamodel>@<major>");
  const completeness = value["completeness"];
  if (completeness !== "complete" && completeness !== "skeleton") return fail("sheet-meta-field-invalid", "/completeness", "value completeness must be complete or skeleton");
  if (typeof value["contentDigest"] !== "string" || !HEX_RE.test(value["contentDigest"])) return fail("sheet-meta-field-invalid", "/contentDigest", "value contentDigest must be 64 lowercase hex");
  const keys = ["entityTypes", "portTypes", "relationTypes", "constraints"];
  const lists = keys.map((k) => (value[k] === undefined ? [] : asArray(value[k])));
  const badList = keys[lists.findIndex((l) => l === null)];
  if (badList !== undefined) return fail("sheet-meta-field-invalid", `/${badList}`, `${badList} must be an array`);
  const limitsRaw = value["limits"] === undefined ? {} : value["limits"];
  if (!isRecord(limitsRaw)) return fail("sheet-meta-field-invalid", "/limits", "value limits must be a mapping");
  const limits = { maxEntities: null as number | null, maxRelations: null as number | null, maxEndpointsPerRelation: null as number | null };
  for (const k of ["maxEntities", "maxRelations", "maxEndpointsPerRelation"] as const) { const v = (limitsRaw as Record<string, unknown>)[k]; if (v === undefined || v === null) continue; if (typeof v !== "number" || !Number.isFinite(v)) return fail("sheet-meta-field-invalid", `/limits/${k}`, `limits.${k} must be a finite number`); limits[k] = v; }
  let constraints: unknown[]; let sheetColumns: SheetColumn[];
  try {
    constraints = (lists[3] as readonly unknown[]).map(c => expandConstraint(c, current));
    sheetColumns = checkColumns(value);
  } catch (e) { const m = (e as Error).message; return fail("sheet-meta-field-invalid", m.indexOf("sheetColumns") >= 0 ? "/sheetColumns" : "/constraints", m); }
  const rawMapping = value["mapping"] === undefined ? [] : value["mapping"];
  if (!Array.isArray(rawMapping)) return fail("sheet-meta-field-invalid", "/mapping", "value mapping must be an array");
  for (const m of rawMapping) if (!isMappingEntry(m)) return fail("sheet-meta-field-invalid", "/mapping", "malformed mapping entry");
  const rawBase = value["baseRef"];
  if (rawBase !== undefined && (!isRecord(rawBase) || typeof rawBase["metamodel"] !== "string" || typeof rawBase["ref"] !== "string" || typeof rawBase["contentDigest"] !== "string" || !HEX_RE.test(rawBase["contentDigest"]))) return fail("sheet-meta-field-invalid", "/baseRef", "malformed baseRef triple");
  const projection: DiagramProfileProjection = { profile: id, completeness, entityTypes: lists[0]!, portTypes: lists[1]!, relationTypes: lists[2]!, constraints, limits };
  const base = rawBase as Record<string, string> | undefined;
  return { metamodel, ref, value, projection, sheetColumns, mapping: rawMapping as MappingEntry[], baseRef: base === undefined ? null : { metamodel: base["metamodel"]!, ref: base["ref"]!, contentDigest: base["contentDigest"]! }, diagnostics: [] };
}

// S3b2: native-vs-custom classification (§2.2) + resolver carrying the §3.1
// ResolvedMetamodel carriage (invalid stubs, major-extraction, §2.3 candidate).
export interface ClassifyMetamodelResult { readonly ok: boolean; readonly nativeStatus: MetamodelNativeStatus; readonly digest: string; readonly pin: NativeProfilePin | null; readonly diagnostics: readonly SheetDiagnostic[]; }
export interface CreateMetamodelResolverResult { readonly ok: boolean; readonly resolver: MetamodelResolver; readonly rows: number; readonly diagnostics: readonly SheetDiagnostic[]; }
const LIFECYCLE_STATUS = { published: "native", draft: "native-draft", deprecated: "native-superseded", superseded: "native-superseded" } as const;
const findPin = (metamodel: string, ref: string, pins: readonly NativeProfilePin[]): NativeProfilePin | null => pins.find((p) => p.metamodel === metamodel && p.ref === ref) ?? null;
const declaredOf = (row: ParsedMetamodelRow): string => { const d = row.value["contentDigest"]; return typeof d === "string" && HEX_RE.test(d) ? d : ""; };
function isDeclaredMismatch(declared: string, digest: string): boolean { return declared !== "" && declared !== digest; }
export function classifyMetamodelRow(row: ParsedMetamodelRow, pins: readonly NativeProfilePin[], crypto: SheetCryptoPort = NODE_SHEET_CRYPTO_PORT): ClassifyMetamodelResult {
  const pin = findPin(row.metamodel, row.ref, pins), sub = row.metamodel + "|" + row.ref;
  const mismatch = (digest: string): ClassifyMetamodelResult => ({ ok: false, nativeStatus: "modified", digest, pin, diagnostics: [err("sheet-metamodel-digest-mismatch", "declared contentDigest does not match recomputed " + digest + " for " + sub, undefined, "/contentDigest", sub)] });
  if (row.projection === null) return { ok: false, nativeStatus: "invalid", digest: "", pin, diagnostics: row.diagnostics };
  if (profileIdOf(row) === "") return { ok: false, nativeStatus: "invalid", digest: "", pin, diagnostics: [err("sheet-meta-field-invalid", "profileId cannot be established: unreadable value.id on a non-numeric ref", undefined, "/id", sub)] };
  const digest = crypto.sha256Hex(canonicalJsonBytes(contentPreimage(row.projection)));
  if (pin === null) return isDeclaredMismatch(declaredOf(row), digest) ? { ...mismatch(digest), nativeStatus: row.baseRef === null ? "custom-unlinked" : "custom-derived" } : { ok: true, nativeStatus: row.baseRef === null ? "custom-unlinked" : "custom-derived", digest, pin, diagnostics: [] };
  if (digest === pin.contentDigest) return { ok: true, nativeStatus: LIFECYCLE_STATUS[pin.lifecycle], digest, pin, diagnostics: [] };
  return mismatch(digest);
}
function toResolved(row: ParsedMetamodelRow, c: ClassifyMetamodelResult, profileId: string): ResolvedMetamodel {
  return { metamodel: row.metamodel, ref: row.ref, profileId, contentDigest: c.nativeStatus === "invalid" ? declaredOf(row) : c.digest, projection: row.projection,
    sheetColumns: row.projection === null ? [] : row.sheetColumns, mapping: row.projection === null ? [] : row.mapping, baseRef: row.baseRef, nativeStatus: c.nativeStatus, pin: c.pin };
}
function profileIdOf(row: ParsedMetamodelRow): string {
  if (row.projection) return row.projection.profile;
  const id = row.value["id"], mm = row.metamodel, major = deriveMajor(row.ref) ?? undefined;
  if (typeof id === "string" && new RegExp("^" + mm + "@(0|[1-9][0-9]*)$").test(id)) return id;
  return major === undefined ? "" : mm + "@" + major;
}
const emptyResolver = (pins: readonly NativeProfilePin[]): MetamodelResolver => Object.freeze({
  resolve: (): ResolvedMetamodel | null => null, resolveByProfileId: (): readonly ResolvedMetamodel[] => [], listPins: (): readonly NativeProfilePin[] => pins,
});
export function createMetamodelResolver(metamodelRows: readonly (readonly string[])[], pins: readonly NativeProfilePin[] = NATIVE_DIAGRAM_PROFILE_PINS, crypto: SheetCryptoPort = NODE_SHEET_CRYPTO_PORT): CreateMetamodelResolverResult {
  const parsed = parseMetamodelRows(metamodelRows), diagnostics: SheetDiagnostic[] = [...parsed.diagnostics];
  if (!parsed.ok && parsed.entries.length === 0) return { ok: false, resolver: emptyResolver(pins), rows: 0, diagnostics };
  const byKey = new Map<string, ResolvedMetamodel>();
  for (const row of parsed.entries) {
    const c = classifyMetamodelRow(row, pins, crypto);
    // Parser-level rows already contributed their diagnostics to `parsed` (row/column attributed).
    if (c.nativeStatus !== "invalid" || row.projection !== null) diagnostics.push(...c.diagnostics);
    if (profileIdOf(row) !== "") byKey.set(row.metamodel + String.fromCharCode(0) + row.ref, toResolved(row, c, profileIdOf(row)));
  }
  const entries = [...byKey.values()].sort((a, b) => (a.metamodel < b.metamodel ? -1 : a.metamodel > b.metamodel ? 1 : a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  const resolver: MetamodelResolver = Object.freeze({
    resolve: (metamodel: string, ref: string): ResolvedMetamodel | null => byKey.get(metamodel + String.fromCharCode(0) + ref) ?? null,
    resolveByProfileId: (profileId: string): readonly ResolvedMetamodel[] => entries.filter((e) => e.profileId === profileId),
    listPins: (): readonly NativeProfilePin[] => pins,
  });
  return { ok: !diagnostics.some((d) => d.severity === "error"), resolver, rows: entries.length, diagnostics };
}
