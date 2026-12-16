// Validation, pinning, diagnostics, and Unicode code-point sorting for composeMappings (lot N4).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { isDigest } from "../ontology-guardian/types.js";
import type { ComposedMappingRow, ComposeSummary, RefstdComposeCode } from "./compose-types.js";
import { validateMappingRowShape } from "./mapping-parse.js";
import { MAPPING_COLUMNS, type MappingBasis, type MappingMatch, type MappingRow } from "./mapping-types.js";
import { checkUniqueIds } from "./rows.js";

export const ALLOWED_OC_KEYS: ReadonlySet<string> = new Set(["coreDigest", "rows"]);
export const ALLOWED_BR_KEYS: ReadonlySet<string> = new Set(["coreDigest", "registryDigest", "rows", "pinnedReleases"]);
export const ALLOWED_OPTS_KEYS: ReadonlySet<string> = new Set(["direct", "expectedCoreDigest", "expectedRegistryDigest"]);
const ALLOWED_PIN_KEYS: ReadonlySet<string> = new Set(["standard", "version"]);
const ALLOWED_ROW_KEYS: ReadonlySet<string> = new Set<string>(MAPPING_COLUMNS);

export const emptySummary = (): ComposeSummary => ({ total: 0, covered: 0, absent: 0, undetermined: 0 });
export const scopeKey = (org: string, std: string, ver: string): string => JSON.stringify([org, std, ver]);
export const relKey = (std: string, ver: string): string => JSON.stringify([std, ver]);

export const composeDiag = (
  code: RefstdComposeCode, path: string, subjectRef: string, message: string, nodeId?: string,
): EngramDiagnostic => ({
  origin: "engram", severity: "error", code, nativeCode: code,
  subjectRef: subjectRef || "compose", message, path, ...(nodeId ? { nodeId } : {}),
});

/** Exact Unicode code-point comparison (r3 §4 rule 7). */
export function compareCodePoints(a: string, b: string): number {
  for (let ia = 0, ib = 0; ia < a.length || ib < b.length; ) {
    if (ia >= a.length) return -1;
    if (ib >= b.length) return 1;
    const ca = a.codePointAt(ia)!, cb = b.codePointAt(ib)!;
    if (ca !== cb) return ca < cb ? -1 : 1;
    ia += ca > 0xffff ? 2 : 1;
    ib += cb > 0xffff ? 2 : 1;
  }
  return 0;
}

export const compareComposedRows = (a: ComposedMappingRow, b: ComposedMappingRow): number =>
  compareCodePoints(a.org_ref, b.org_ref) ||
  compareCodePoints(a.reference_ref, b.reference_ref) ||
  compareCodePoints(a.reference_standard, b.reference_standard) ||
  compareCodePoints(a.reference_version, b.reference_version);

/** Read an untrusted closed object once, rejecting symbol, non-enumerable, and extra own keys. */
export function readClosedObject(raw: unknown, allowed: ReadonlySet<string>): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, unknown> = Object.create(null);
  for (const k of Reflect.ownKeys(raw)) {
    if (typeof k !== "string" || !allowed.has(k) || !Object.prototype.propertyIsEnumerable.call(raw, k)) return null;
    out[k] = (raw as Record<string, unknown>)[k];
  }
  return out;
}

/** Read an untrusted dense array once, rejecting holes and extra/non-enumerable/symbol keys. */
export function readClosedArray(raw: unknown): unknown[] | null {
  if (!Array.isArray(raw)) return null;
  const len = raw.length;
  const keys = Reflect.ownKeys(raw);
  if (keys.length !== len + 1) return null;
  const out: unknown[] = new Array(len);
  for (const k of keys) {
    if (k === "length") continue;
    const idx = typeof k === "string" ? Number(k) : -1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= len || String(idx) !== k || !Object.prototype.propertyIsEnumerable.call(raw, k)) return null;
    out[idx] = raw[idx];
  }
  return out;
}

function normalizeRow(raw: unknown): MappingRow | null {
  const r = readClosedObject(raw, ALLOWED_ROW_KEYS);
  if (!r) return null;
  if (MAPPING_COLUMNS.some((k) => k !== "note" && typeof r[k] !== "string")) return null;
  if (r["note"] !== undefined && typeof r["note"] !== "string") return null;
  return {
    id: r["id"] as string, org_ref: r["org_ref"] as string, reference_ref: r["reference_ref"] as string,
    reference_standard: r["reference_standard"] as string, reference_version: r["reference_version"] as string,
    match: r["match"] as MappingMatch, basis: r["basis"] as MappingBasis, note: (r["note"] as string | undefined) ?? "",
  };
}

export function validateRowList(
  rawRows: unknown, scope: "orgToCore" | "bridge" | "direct", diags: EngramDiagnostic[],
): { readonly ok: boolean; readonly rows: MappingRow[]; readonly validEach: boolean[] } {
  const arr = readClosedArray(rawRows);
  if (!arr) {
    diags.push(composeDiag("refstd-input-invalid", `/${scope}`, scope, `${scope} rows must be a closed array.`));
    return { ok: false, rows: [], validEach: [] };
  }
  const rows: MappingRow[] = [];
  const shapeValid: boolean[] = [];
  for (let i = 0; i < arr.length; i++) {
    const norm = normalizeRow(arr[i]);
    if (!norm) {
      diags.push(composeDiag("refstd-input-invalid", `/${scope}/${i}`, `${scope}[${i}]`, "Mapping row must be a closed object of strings."));
      continue;
    }
    const perRow: EngramDiagnostic[] = [];
    validateMappingRowShape(norm, i, perRow);
    for (const d of perRow) diags.push({ ...d, path: `/${scope}/${i}` });
    rows.push(norm);
    shapeValid.push(perRow.length === 0);
  }
  const uniq = checkUniqueIds(rows, scope);
  const dupIds = new Set(uniq.map((d) => d.subjectRef));
  diags.push(...uniq);
  const validEach = rows.map((r, i) => shapeValid[i]! && r.id !== "" && !dupIds.has(r.id));
  return { ok: rows.length === arr.length && validEach.every(Boolean), rows, validEach };
}

export function buildPinnedReleaseSet(
  brSnap: Record<string, unknown>, bridgeRows: readonly MappingRow[], diags: EngramDiagnostic[],
): Set<string> {
  const pinned = new Set<string>();
  const rawPins = brSnap["pinnedReleases"];
  if (rawPins === undefined) {
    for (const r of bridgeRows) pinned.add(relKey(r.reference_standard, r.reference_version));
    return pinned;
  }
  const arr = readClosedArray(rawPins);
  if (!arr) {
    diags.push(composeDiag("refstd-input-invalid", "/bridge/pinnedReleases", "bridge", "pinnedReleases must be a closed array."));
    return pinned;
  }
  for (let i = 0; i < arr.length; i++) {
    const p = readClosedObject(arr[i], ALLOWED_PIN_KEYS);
    const std = p?.["standard"];
    const ver = p?.["version"];
    if (!p || typeof std !== "string" || typeof ver !== "string" || std === "" || ver === "" || ver === "unknown") {
      diags.push(composeDiag(p ? "refstd-mapping-version-unpinned" : "refstd-input-invalid", `/bridge/pinnedReleases/${i}`, "bridge", "Bridge release pin is invalid."));
      continue;
    }
    pinned.add(relKey(std, ver));
  }
  for (let i = 0; i < bridgeRows.length; i++) {
    const r = bridgeRows[i]!;
    if (!pinned.has(relKey(r.reference_standard, r.reference_version))) {
      diags.push(composeDiag("refstd-mapping-version-unpinned", `/bridge/${i}`, r.id, `Bridge row release "${r.reference_standard}@${r.reference_version}" is not pinned.`, r.id));
    }
  }
  return pinned;
}

export function validateDigestPins(
  ocSnap: Record<string, unknown>, brSnap: Record<string, unknown>, optsSnap: Record<string, unknown> | undefined, diags: EngramDiagnostic[],
): { readonly coreDigest: string; readonly registryDigest: string } | null {
  const ocCore = ocSnap["coreDigest"];
  const brCore = brSnap["coreDigest"];
  const brReg = brSnap["registryDigest"];
  const expCore = optsSnap?.["expectedCoreDigest"];
  const expReg = optsSnap?.["expectedRegistryDigest"];
  if (!isDigest(ocCore)) diags.push(composeDiag("refstd-mapping-version-unpinned", "/orgToCore/coreDigest", "orgToCore", "orgToCore coreDigest must be a 64-hex sha256 digest."));
  if (!isDigest(brCore)) diags.push(composeDiag("refstd-mapping-version-unpinned", "/bridge/coreDigest", "bridge", "bridge coreDigest must be a 64-hex sha256 digest."));
  if (!isDigest(brReg)) diags.push(composeDiag("refstd-mapping-version-unpinned", "/bridge/registryDigest", "bridge", "bridge registryDigest must be a 64-hex sha256 digest."));
  if (isDigest(ocCore) && isDigest(brCore) && ocCore !== brCore) diags.push(composeDiag("refstd-mapping-version-unpinned", "/bridge/coreDigest", "coreDigest", "Core digest mismatch between orgToCore and bridge."));
  if (expCore !== undefined && expCore !== ocCore) diags.push(composeDiag("refstd-mapping-version-unpinned", "/expectedCoreDigest", "coreDigest", "Core digest does not match expectedCoreDigest."));
  if (expReg !== undefined && expReg !== brReg) diags.push(composeDiag("refstd-mapping-version-unpinned", "/expectedRegistryDigest", "registryDigest", "Registry digest does not match expectedRegistryDigest."));
  return diags.length === 0 ? { coreDigest: ocCore as string, registryDigest: brReg as string } : null;
}
