// Reference-standard@1 mapping C6 version-pinning and basis checks (lot R5).
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import {
  MATCH_SET,
  checkIndexedUniqueIds,
  mappingDiag,
  parseMappingCsvRaw,
  validateMappingRowShape,
  type IndexedMappingRow,
} from "./mapping-parse.js";
import { indexReference, snapshotArray, snapshotMappingRow, type ReferenceIndex } from "./mapping-snapshot.js";
import type { CheckMappingsResult, MappingReferenceInput, MappingRow } from "./mapping-types.js";

export * from "./mapping-types.js";
export { parseMappingRows } from "./mapping-parse.js";

function checkRowAgainstRef(row: MappingRow, idx: number, ref: ReferenceIndex, diags: EngramDiagnostic[]): void {
  const subj = row.id || `row_${idx}`;
  const nodeId = row.id || undefined;
  if (row.match === "no-counterpart") {
    if (row.basis === "definition") {
      diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/basis`, subj, 'Mapping basis "definition" requires a reference node with a definition.', nodeId));
    }
    if (row.reference_standard === "" || row.reference_version === "" || row.reference_version === "unknown") return;
    const stdVer = ref.stdVersionById.get(row.reference_standard);
    const observed = ref.nodeVersionsByStd.get(row.reference_standard);
    const pinnedOk = stdVer !== undefined
      ? stdVer !== "" && stdVer !== "unknown" && row.reference_version === stdVer
      : observed !== undefined && observed.size === 1 && observed.has(row.reference_version);
    if (!pinnedOk) {
      diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_version`, subj, `Mapping version "${row.reference_version}" does not match "${row.reference_standard}".`, nodeId));
    }
    return;
  }
  if (!MATCH_SET.has(row.match) || row.reference_ref === "") return;
  const refNode = ref.nodeById.get(row.reference_ref);
  if (!refNode) {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/reference_ref`, subj, `Unknown reference node "${row.reference_ref}".`, nodeId));
    return;
  }
  if (row.reference_standard !== refNode.standard) {
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_standard`, subj, `Mapping standard "${row.reference_standard}" does not match "${refNode.standard}".`, nodeId));
  }
  const stdVer = ref.stdVersionById.get(refNode.standard);
  const nodeUnpinned = refNode.version === "" || refNode.version === "unknown";
  const stdUnpinned = stdVer !== undefined && (stdVer === "" || stdVer === "unknown");
  const rowHasVer = row.reference_version !== "" && row.reference_version !== "unknown";
  const mismatchNode = rowHasVer && row.reference_version !== refNode.version;
  const mismatchStd = stdVer !== undefined && !stdUnpinned && (refNode.version !== stdVer || (rowHasVer && row.reference_version !== stdVer));
  if (nodeUnpinned || stdUnpinned || mismatchNode || mismatchStd) {
    const msg = stdVer !== undefined && !stdUnpinned && refNode.version !== stdVer
      ? `Reference node "${refNode.id}" version "${refNode.version}" does not match standard "${refNode.standard}" version "${stdVer}".`
      : `Mapping version "${row.reference_version}" does not match current "${stdVer ?? refNode.version}".`;
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_version`, subj, msg, nodeId));
  }
  if (row.basis === "definition" && refNode.definition.trim() === "") {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/basis`, subj, `Mapping basis "definition" refused: "${refNode.id}" has no definition.`, nodeId));
  }
}

/** Validate tenant mappings (CSV or rows) against reference nodes/standards (C6 & definition basis); never throws. */
export function checkMappings(mappings: string | readonly MappingRow[], reference: MappingReferenceInput): CheckMappingsResult {
  try {
    const ref = indexReference(reference);
    if (!ref) return { ok: false, rows: [], diagnostics: [mappingDiag("refstd-input-invalid", "", "reference", "Reference input must provide valid nodes.")] };
    let entries: IndexedMappingRow[] = [];
    let diags: EngramDiagnostic[] = [];
    if (typeof mappings === "string") {
      const parsed = parseMappingCsvRaw(mappings);
      entries = parsed.entries;
      diags = parsed.diags;
    } else if (Array.isArray(mappings)) {
      const items = snapshotArray(mappings);
      if (!items) {
        return { ok: false, rows: [], diagnostics: [mappingDiag("refstd-input-invalid", "", "mappings", "Mappings array contains invalid or sparse properties.")] };
      }
      for (let i = 0; i < items.length; i++) {
        const row = snapshotMappingRow(items[i], i, diags);
        if (!row) continue;
        validateMappingRowShape(row, i, diags);
        entries.push({ row, index: i });
      }
      checkIndexedUniqueIds(entries, diags);
    } else {
      return { ok: false, rows: [], diagnostics: [mappingDiag("refstd-input-invalid", "", "mappings", "Mappings input must be a CSV string or row array.")] };
    }
    for (const { row, index } of entries) checkRowAgainstRef(row, index, ref, diags);
    return diags.length === 0
      ? { ok: true, rows: entries.map((e) => ({ ...e.row })), diagnostics: [] }
      : { ok: false, rows: [], diagnostics: sortDiagnostics(diags) };
  } catch (err) {
    return {
      ok: false,
      rows: [],
      diagnostics: [mappingDiag("refstd-input-invalid", "", "mappings", err instanceof Error ? err.message : "Invalid mappings input.")],
    };
  }
}
