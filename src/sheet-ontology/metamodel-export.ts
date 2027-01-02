// S3b1b: metamodel tab export + native rows (§2.1, §3.1 export half, §3.3).
// Zero `node:*` imports. Imports parse-side validators from metamodel-rows;
// never the reverse. Counted as per-lot S3b1b delta.
import { buildArchimateDocs0xy } from "./archimate-docs-overlay.js";
import { buildProfileDocs0xy } from "./profile-docs.js";
import { ARCHI_0_3_0 } from "../ontology-guardian/archi2-profile.js";
import { ARCHI_0_2_0, ARCHI_V1 } from "../ontology-guardian/archi-profile.js";
import { BPMN_BUNDLE_0_3_0, BPMN_V2 } from "../bpmn-profile/bundle.js";
import { ARCHIMATE_CONCEPT_NAMES, ARCHIMATE_MATRIX_CELLS, RELATION_KEY } from "../ontology-guardian/diagram-matrix-data.js";
import { ARCHIMATE_0_3_0, GENERIC_0_3_0, GOVERNED_PROFILES, UML_0_3_0 } from "../ontology-guardian/diagram-profiles.js";
import { ARCHIMATE_V1_DECLARATION, GENERIC_V1_DECLARATION, UML_V1_DECLARATION } from "../ontology-guardian/diagram-skeletons.js";
import { expandMatrixEncoding, NATIVE_DIAGRAM_PROFILE_PINS, NATIVE_EXACT_PINS_0XY } from "./metamodel-pins.js";
import { asArray, checkValue, contentPreimage, FORMAT, FORMAT_ALIAS, isRecord } from "./metamodel-rows.js";
import type { ExportStats, SheetCryptoPort, SheetDiagnostic, SheetDiagnosticCode, ValuePolicyHook } from "./types.js";
import { canonicalJsonBytes, splitCellParts } from "./yaml-cell.js";
import { resolveNativeExactPin0xy } from "./native-exact-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "./node-crypto.js";
import { stringifyYamlCell } from "./yaml-emit.js";
export interface SheetMetamodelDeclaration { readonly metamodel: string; readonly ref: string; readonly profileId: string; readonly contentDigest: string; readonly declaration: Readonly<Record<string, unknown>>; }
export interface ExportMetamodelOptions { readonly includeDocs?: boolean; readonly includeLists?: boolean; readonly crypto?: SheetCryptoPort; readonly valuePolicyHook?: ValuePolicyHook; }
export interface ExportMetamodelResult { readonly ok: boolean; readonly rows: string[][]; readonly stats: ExportStats; readonly diagnostics: readonly SheetDiagnostic[]; }
function err(code: SheetDiagnosticCode, message: string, row: number, path = "", subjectRef = "", nativeCode?: string): SheetDiagnostic { return { origin: "engram", severity: "error", code, nativeCode: nativeCode ?? code, path, subjectRef, message, row, column: 1 }; }
const emptyStats = (): ExportStats => ({ rowCount: 0, splitKeyCount: 0, maxCellChars: 0, maxCellLineFeeds: 0, partColumnEmitted: false });
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isRecord(v)) return v;
  const keys = Object.keys(v).sort();
  const first = v["id"] !== undefined ? "id" : v["name"] !== undefined ? "name" : null;
  const out: Record<string, unknown> = {};
  for (const k of (first === null ? keys : [first, ...keys.filter((x) => x !== first)])) out[k] = sortKeys(v[k]);
  return out;
}
function enumLists(decl: SheetMetamodelDeclaration): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (h: string, v: string): void => { const a = out.get(h); if (a === undefined) out.set(h, [v]); else if (!a.includes(v)) a.push(v); };
  for (const k of ["entityTypes", "portTypes", "relationTypes"]) {
    const items = decl.declaration[k];
    if (!Array.isArray(items)) continue;
    for (const t of items) {
      if (!isRecord(t) || !Array.isArray(t["attributes"])) continue;
      for (const a of t["attributes"]) {
        if (!isRecord(a) || a["kind"] !== "enum" || typeof a["name"] !== "string" || !Array.isArray(a["values"])) continue;
        const h = `list:${decl.metamodel}:${a["name"]}`;
        for (const v of (a["values"] as readonly unknown[])) if (typeof v === "string") add(h, v);
      }
    }
  }
  return out;
}
export function exportMetamodelRows(declarations: readonly SheetMetamodelDeclaration[], options?: ExportMetamodelOptions, current = false): ExportMetamodelResult {
  const fail = (code: SheetDiagnosticCode, message: string, row = 2): ExportMetamodelResult => ({ ok: false, rows: [], stats: emptyStats(), diagnostics: [err(code, message, row)] });
  const seen = new Set<string>();
  for (const d of declarations) {
    const key = d.metamodel + String.fromCharCode(0) + d.ref;
    if (seen.has(key)) return fail("sheet-duplicate-key", `duplicate declaration ${d.metamodel} | ${d.ref}`);
    seen.add(key);
  }
  const sorted = [...declarations].sort((a, b) => (a.metamodel < b.metamodel ? -1 : a.metamodel > b.metamodel ? 1 : a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  const hook = options?.valuePolicyHook, diagnostics: SheetDiagnostic[] = [];
  const units: { readonly d: SheetMetamodelDeclaration; readonly parts: readonly string[] }[] = [];
  let nativeJson: string | null = null, firstRow = 2;
  for (const d of sorted) {
    const dec = d.declaration;
    const arrays = ["entityTypes", "portTypes", "relationTypes", "constraints"].map((k) => (dec[k] === undefined ? [] : asArray(dec[k])));
    if (d.ref === "" || (dec["completeness"] !== "complete" && dec["completeness"] !== "skeleton") || arrays.some((l) => l === null) || !isRecord(dec["limits"] ?? {})) return fail("sheet-meta-field-invalid", `malformed declaration for ${d.metamodel} | ${d.ref}`, firstRow);
    const constraints = (arrays[3] as readonly unknown[]).map((c) => {
      const ordered = sortKeys(c);
      if (!isRecord(c) || !Array.isArray(c["tuples"])) return ordered;
      try {
        nativeJson ??= canonicalJsonBytes(expandMatrixEncoding({ relationKey: RELATION_KEY, conceptNames: ARCHIMATE_CONCEPT_NAMES, rows: ARCHIMATE_MATRIX_CELLS }));
        if (canonicalJsonBytes(c["tuples"]) !== nativeJson) return ordered;
      } catch { return ordered; }
      return sortKeys({ ...Object.fromEntries(Object.entries(c).filter(([k]) => k !== "tuples")), matrixEncoding: { format: current ? "archimate-compact-0.1.0" : "archimate-compact-v1", relationKey: RELATION_KEY, conceptNames: [...ARCHIMATE_CONCEPT_NAMES], rows: [...ARCHIMATE_MATRIX_CELLS] } });
    });
    const value: Record<string, unknown> = { format: current ? FORMAT_ALIAS : FORMAT, id: d.profileId, name: d.metamodel, version: d.ref, completeness: dec["completeness"], contentDigest: d.contentDigest };
    if (dec["baseRef"] !== undefined) value["baseRef"] = dec["baseRef"];
    value["entityTypes"] = sortKeys(arrays[0]); value["portTypes"] = sortKeys(arrays[1]); value["relationTypes"] = sortKeys(arrays[2]);
    value["constraints"] = constraints;
    value["limits"] = sortKeys(dec["limits"] ?? {});
    if (options?.includeDocs !== false) {
      const docs = current
        ? d.metamodel === "archimate" ? buildArchimateDocs0xy() : buildProfileDocs0xy(d.profileId)
        : dec["docs"];
      if (docs !== undefined && docs !== null) value["docs"] = docs;
    }
    for (const k of ["sheetColumns", "notes", "mapping"]) if (dec[k] !== undefined) value[k] = dec[k];
    const probe = checkValue(d.metamodel, d.ref, value, 0, 0, current);
    if (probe.diagnostics.length > 0) return { ok: false, rows: [], stats: emptyStats(), diagnostics: [{ ...probe.diagnostics[0]!, row: firstRow }] };
    if (!current && options?.crypto !== undefined && options.crypto.sha256Hex(canonicalJsonBytes(contentPreimage(probe.projection!))) !== d.contentDigest) return { ok: false, rows: [], stats: emptyStats(), diagnostics: [err("sheet-metamodel-digest-mismatch", `declared contentDigest does not match recomputed digest for ${d.metamodel} | ${d.ref}`, firstRow, "/contentDigest", `${d.metamodel}|${d.ref}`)] };
    if (current) {
      const verified = resolveNativeExactPin0xy({ ...d, namespace: "engram" }, options?.crypto ?? NODE_SHEET_CRYPTO_PORT, {
        declaration: canonicalJsonBytes(dec), content: canonicalJsonBytes(contentPreimage(probe.projection!)),
      });
      if (!verified.ok) return { ok: false, rows: [], stats: emptyStats(), diagnostics: [err("sheet-metamodel-digest-mismatch", verified.code, firstRow, "/contentDigest")] };
    }
    if (hook !== undefined) {
      let saw: readonly SheetDiagnostic[];
      try {
        saw = hook({ direction: "export", row: firstRow, rowType: "metamodel", key: `${d.metamodel} | ${d.ref}`, profile: d.profileId, path: "", value: current ? JSON.parse(canonicalJsonBytes(value)) : value });
      } catch (e) { const hd = err("sheet-policy-hook-error", (e as Error).message, firstRow); return { ok: false, rows: [], stats: emptyStats(), diagnostics: [...diagnostics, hd] }; }
      diagnostics.push(...saw);
      if (saw.some((x) => x.severity === "error")) return { ok: false, rows: [], stats: emptyStats(), diagnostics };
    }
    const split = splitCellParts(stringifyYamlCell(value));
    if (!split.ok) return fail(split.code, split.message, firstRow);
    units.push({ d, parts: split.parts });
    firstRow += split.parts.length;
  }
  const listCols = new Map<string, string[]>();
  if (options?.includeLists === true) for (const u of units) for (const [h, vs] of enumLists(u.d)) { const a = listCols.get(h); if (a === undefined) listCols.set(h, [...vs]); else for (const v of vs) if (!a.includes(v)) a.push(v); }
  const listHeaders = [...listCols.keys()].sort();
  const parted = units.some((u) => u.parts.length > 1);
  const rows: string[][] = [["metamodel", "ref", "value", ...(parted ? ["part"] : []), ...listHeaders]];
  let maxChars = 0, maxLfs = 0, splitKeys = 0, r = 0;
  for (const u of units) {
    if (u.parts.length > 1) splitKeys++;
    u.parts.forEach((p, i) => {
      if (p.length > maxChars) maxChars = p.length;
      const lfs = p.split("\n").length - 1;
      if (lfs > maxLfs) maxLfs = lfs;
      rows.push([u.d.metamodel, u.d.ref, p, ...(parted ? [u.parts.length > 1 ? String(i + 1) : ""] : []), ...listHeaders.map((h) => listCols.get(h)![r] ?? "")]);
      r++;
    });
  }
  const maxList = Math.max(0, ...[...listCols.values()].map((vs) => vs.length));
  while (r < maxList) {
    rows.push(["", "", "", ...(parted ? [""] : []), ...listHeaders.map((h) => listCols.get(h)![r] ?? "")]);
    r++;
  }
  return { ok: true, rows, stats: { rowCount: rows.length - 1, splitKeyCount: splitKeys, maxCellChars: maxChars, maxCellLineFeeds: maxLfs, partColumnEmitted: parted }, diagnostics };
}
export const NATIVE_DECLARATIONS: Readonly<Record<string, Record<string, unknown>>> = {
  "generic@1": GENERIC_V1_DECLARATION as Record<string, unknown>, "archimate@1": ARCHIMATE_V1_DECLARATION as Record<string, unknown>, "uml@1": UML_V1_DECLARATION as Record<string, unknown>,
  "generic@2": GOVERNED_PROFILES["generic@2"]!.declaration as Record<string, unknown>, "archimate@2": GOVERNED_PROFILES["archimate@2"]!.declaration as Record<string, unknown>, "uml@2": GOVERNED_PROFILES["uml@2"]!.declaration as Record<string, unknown>,
  "archi@1": ARCHI_V1.declaration as unknown as Record<string, unknown>, "bpmn@2": BPMN_V2.declaration as unknown as Record<string, unknown>,
};
export const NATIVE_DECLARATIONS_0XY: Readonly<Record<string, Readonly<Record<string, unknown>>>> = Object.freeze(
  Object.fromEntries([GENERIC_0_3_0, ARCHIMATE_0_3_0, UML_0_3_0, ARCHI_0_2_0, ARCHI_0_3_0, BPMN_BUNDLE_0_3_0.profile]
    .map(({ declaration }) => [declaration.id, { ...declaration }])),
);

export function buildNativeMetamodelRows(options?: ExportMetamodelOptions): ExportMetamodelResult {
  return exportMetamodelRows(NATIVE_DIAGRAM_PROFILE_PINS.map((p) => ({ metamodel: p.metamodel, ref: p.ref, profileId: p.profileId, contentDigest: p.contentDigest, declaration: NATIVE_DECLARATIONS[p.profileId]! })), options);
}

export function buildNativeMetamodelRows0xy(options?: ExportMetamodelOptions): ExportMetamodelResult {
  return exportMetamodelRows(NATIVE_EXACT_PINS_0XY.map(pin => ({
    ...pin, declaration: NATIVE_DECLARATIONS_0XY[pin.profileId]!,
  })), options, true);
}
