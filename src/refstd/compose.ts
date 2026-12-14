// Reference-standard@1 mapping composition engine (lot N4, r3/r4 §4, erratum r4.1 §3).
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { applyScopeOverrides, isPositiveMatch, resolveScopeDerived, type PathCand } from "./compose-rules.js";
import { composeMatch } from "./compose-table.js";
import type {
  BridgeMappingInput,
  ComposedMappingRow,
  ComposeMappingsResult,
  ComposeOptions,
  OrgToCoreMappingInput,
} from "./compose-types.js";
import {
  EMPTY_SUMMARY,
  buildPinnedReleaseSet,
  compareCodePoints,
  compareComposedRows,
  composeDiag,
  relKey,
  scopeKey,
  validateDigestPins,
  validateRowList,
} from "./compose-validate.js";
import type { MappingRow } from "./mapping-types.js";

export * from "./compose-types.js";

function failResult(diags: readonly EngramDiagnostic[]): ComposeMappingsResult {
  return { ok: false, coreDigest: "", registryDigest: "", rows: [], summary: EMPTY_SUMMARY, diagnostics: sortDiagnostics(diags) };
}

/** Compose org->core and core->standard mappings with pinning, conflicts, overrides, and deterministic ordering; never throws. */
export function composeMappings(
  orgToCore: OrgToCoreMappingInput,
  bridge: BridgeMappingInput,
  directOrOptions?: readonly MappingRow[] | ComposeOptions,
): ComposeMappingsResult {
  try {
    const diags: EngramDiagnostic[] = [];
    if (!orgToCore || typeof orgToCore !== "object" || !bridge || typeof bridge !== "object") {
      return failResult([composeDiag("refstd-input-invalid", "", "compose", "orgToCore and bridge inputs must be objects.")]);
    }
    const optsObj = Array.isArray(directOrOptions) ? { direct: directOrOptions } : (directOrOptions as Record<string, unknown> | undefined);
    const pins = validateDigestPins(orgToCore as unknown as Record<string, unknown>, bridge as unknown as Record<string, unknown>, optsObj, diags);
    const ocParsed = validateRowList(orgToCore.rows, "orgToCore", diags);
    const brParsed = validateRowList(bridge.rows, "bridge", diags);
    const pinnedSet = buildPinnedReleaseSet(bridge as unknown as Record<string, unknown>, brParsed.rows, diags);
    const ocInvalid = !Array.isArray(orgToCore.rows) || ocParsed.rows.length !== orgToCore.rows.length || ocParsed.validEach.some((v) => !v);
    const brInvalid = !Array.isArray(bridge.rows) || brParsed.rows.length !== bridge.rows.length || brParsed.validEach.some((v) => !v);
    if (!pins || ocInvalid || brInvalid) return failResult(diags);

    const directRaw = optsObj?.["direct"];
    const validDirect: MappingRow[] = [];
    if (directRaw !== undefined) {
      const dirParsed = validateRowList(directRaw, "direct", diags);
      dirParsed.rows.forEach((r, idx) => {
        if (!dirParsed.validEach[idx]) return;
        if (!pinnedSet.has(relKey(r.reference_standard, r.reference_version))) {
          diags.push(composeDiag("refstd-mapping-version-unpinned", `/direct/${idx}`, r.id, `Direct row release "${r.reference_standard}@${r.reference_version}" is not pinned by bridge.`, r.id));
          return;
        }
        validDirect.push(r);
      });
    }

    const bridgeByCore = new Map<string, MappingRow[]>();
    for (const b of brParsed.rows) {
      const list = bridgeByCore.get(b.org_ref) ?? [];
      list.push(b);
      bridgeByCore.set(b.org_ref, list);
    }
    const candByScope = new Map<string, PathCand[]>();
    for (const a of ocParsed.rows) {
      if (a.match === "no-counterpart") continue;
      for (const b of bridgeByCore.get(a.reference_ref) ?? []) {
        const res = composeMatch(a.match, b.match);
        if (!res.ok) continue;
        const sKey = scopeKey(a.org_ref, b.reference_standard, b.reference_version);
        const list = candByScope.get(sKey) ?? [];
        list.push({ org_ref: a.org_ref, reference_ref: res.match === "no-counterpart" ? "" : b.reference_ref, reference_standard: b.reference_standard, reference_version: b.reference_version, match: res.match, coreId: a.reference_ref });
        candByScope.set(sKey, list);
      }
    }
    const dirByScope = new Map<string, MappingRow[]>();
    for (const d of validDirect) {
      const sKey = scopeKey(d.org_ref, d.reference_standard, d.reference_version);
      const list = dirByScope.get(sKey) ?? [];
      list.push(d);
      dirByScope.set(sKey, list);
    }

    const allScopes = [...new Set([...candByScope.keys(), ...dirByScope.keys()])].sort(compareCodePoints);
    const outRows: ComposedMappingRow[] = [];
    for (const sKey of allScopes) {
      const derived = resolveScopeDerived(sKey, candByScope.get(sKey) ?? [], diags);
      outRows.push(...applyScopeOverrides(sKey, derived, dirByScope.get(sKey) ?? [], diags));
    }
    outRows.sort(compareComposedRows);
    const covered = outRows.filter((r) => isPositiveMatch(r.match)).length;
    const absent = outRows.filter((r) => r.match === "no-counterpart").length;
    const undetermined = outRows.filter((r) => r.match === "undetermined").length;
    return {
      ok: diags.length === 0,
      coreDigest: pins.coreDigest,
      registryDigest: pins.registryDigest,
      rows: outRows,
      summary: { total: outRows.length, covered, absent, undetermined },
      diagnostics: sortDiagnostics(diags),
    };
  } catch (err) {
    return failResult([composeDiag("refstd-input-invalid", "", "compose", err instanceof Error ? err.message : "Composition failed.")]);
  }
}
