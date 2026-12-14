// Validation, pinning, diagnostics, and Unicode code-point sorting for composeMappings (lot N4).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { isDigest } from "../ontology-guardian/types.js";
import type { ComposedMappingRow, RefstdComposeCode } from "./compose-types.js";
import { validateMappingRowShape } from "./mapping-parse.js";
import { MAPPING_COLUMNS, type MappingBasis, type MappingMatch, type MappingRow } from "./mapping-types.js";
import { checkUniqueIds } from "./rows.js";

export const EMPTY_SUMMARY = Object.freeze({ total: 0, covered: 0, absent: 0, undetermined: 0 });
export const scopeKey = (org: string, std: string, ver: string): string => JSON.stringify([org, std, ver]);
export const relKey = (std: string, ver: string): string => JSON.stringify([std, ver]);

export const composeDiag = (
  code: RefstdComposeCode,
  path: string,
  subjectRef: string,
  message: string,
  nodeId?: string,
): EngramDiagnostic => ({
  origin: "engram", severity: "error", code, nativeCode: code,
  subjectRef: subjectRef || "compose", message, path, ...(nodeId ? { nodeId } : {}),
});

/** Exact Unicode code-point comparison (r3 §4 rule 7). */
export function compareCodePoints(a: string, b: string): number {
  let ia = 0;
  let ib = 0;
  while (ia < a.length && ib < b.length) {
    const ca = a.codePointAt(ia)!;
    const cb = b.codePointAt(ib)!;
    if (ca !== cb) return ca < cb ? -1 : 1;
    ia += ca > 0xffff ? 2 : 1;
    ib += cb > 0xffff ? 2 : 1;
  }
  return ia === a.length && ib === b.length ? 0 : ia === a.length ? -1 : 1;
}

export const compareComposedRows = (a: ComposedMappingRow, b: ComposedMappingRow): number =>
  compareCodePoints(a.org_ref, b.org_ref) ||
  compareCodePoints(a.reference_ref, b.reference_ref) ||
  compareCodePoints(a.reference_standard, b.reference_standard) ||
  compareCodePoints(a.reference_version, b.reference_version);

function normalizeRow(raw: unknown): MappingRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (MAPPING_COLUMNS.some((k) => k !== "note" && typeof r[k] !== "string")) return null;
  if (r["note"] !== undefined && typeof r["note"] !== "string") return null;
  return {
    id: r["id"] as string, org_ref: r["org_ref"] as string, reference_ref: r["reference_ref"] as string,
    reference_standard: r["reference_standard"] as string, reference_version: r["reference_version"] as string,
    match: r["match"] as MappingMatch, basis: r["basis"] as MappingBasis, note: (r["note"] as string | undefined) ?? "",
  };
}

export function validateRowList(
  rawRows: unknown,
  scope: "orgToCore" | "bridge" | "direct",
  diags: EngramDiagnostic[],
): { readonly rows: MappingRow[]; readonly validEach: boolean[] } {
  if (!Array.isArray(rawRows)) {
    diags.push(composeDiag("refstd-input-invalid", `/${scope}`, scope, `${scope} rows must be an array.`));
    return { rows: [], validEach: [] };
  }
  const rows: MappingRow[] = [];
  const shapeValid: boolean[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const norm = normalizeRow(rawRows[i]);
    if (!norm) {
      diags.push(composeDiag("refstd-input-invalid", `/${scope}/${i}`, `${scope}[${i}]`, "Mapping row fields must be strings."));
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
  return { rows, validEach };
}

export function buildPinnedReleaseSet(
  bridgeObj: Record<string, unknown>,
  bridgeRows: readonly MappingRow[],
  diags: EngramDiagnostic[],
): Set<string> {
  const pinned = new Set<string>();
  const rawPins = bridgeObj["pinnedReleases"];
  if (rawPins === undefined) {
    for (const r of bridgeRows) pinned.add(relKey(r.reference_standard, r.reference_version));
    return pinned;
  }
  if (!Array.isArray(rawPins)) {
    diags.push(composeDiag("refstd-input-invalid", "/bridge/pinnedReleases", "bridge", "pinnedReleases must be an array."));
    return pinned;
  }
  for (let i = 0; i < rawPins.length; i++) {
    const p = rawPins[i] as Record<string, unknown> | null;
    if (!p || typeof p !== "object" || typeof p["standard"] !== "string" || typeof p["version"] !== "string" ||
        p["standard"] === "" || p["version"] === "" || p["version"] === "unknown") {
      diags.push(composeDiag("refstd-mapping-version-unpinned", `/bridge/pinnedReleases/${i}`, "bridge", "Bridge release pin is invalid."));
      continue;
    }
    pinned.add(relKey(p["standard"], p["version"]));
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
  ocObj: Record<string, unknown>,
  brObj: Record<string, unknown>,
  opts: Record<string, unknown> | undefined,
  diags: EngramDiagnostic[],
): { readonly coreDigest: string; readonly registryDigest: string } | null {
  const ocCore = ocObj["coreDigest"];
  const brCore = brObj["coreDigest"];
  const brReg = brObj["registryDigest"];
  if (!isDigest(ocCore)) diags.push(composeDiag("refstd-mapping-version-unpinned", "/orgToCore/coreDigest", "orgToCore", "orgToCore coreDigest must be a 64-hex sha256 digest."));
  if (!isDigest(brCore)) diags.push(composeDiag("refstd-mapping-version-unpinned", "/bridge/coreDigest", "bridge", "bridge coreDigest must be a 64-hex sha256 digest."));
  if (!isDigest(brReg)) diags.push(composeDiag("refstd-mapping-version-unpinned", "/bridge/registryDigest", "bridge", "bridge registryDigest must be a 64-hex sha256 digest."));
  if (isDigest(ocCore) && isDigest(brCore) && ocCore !== brCore) {
    diags.push(composeDiag("refstd-mapping-version-unpinned", "/bridge/coreDigest", "coreDigest", "Core digest mismatch between orgToCore and bridge."));
  }
  if (opts?.["expectedCoreDigest"] !== undefined && opts["expectedCoreDigest"] !== ocCore) {
    diags.push(composeDiag("refstd-mapping-version-unpinned", "/expectedCoreDigest", "coreDigest", "Core digest does not match expectedCoreDigest."));
  }
  if (opts?.["expectedRegistryDigest"] !== undefined && opts["expectedRegistryDigest"] !== brReg) {
    diags.push(composeDiag("refstd-mapping-version-unpinned", "/expectedRegistryDigest", "registryDigest", "Registry digest does not match expectedRegistryDigest."));
  }
  return diags.length === 0 ? { coreDigest: ocCore as string, registryDigest: brReg as string } : null;
}
