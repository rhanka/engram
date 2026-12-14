// Reference-standard@1 mapping C6 version-pinning and basis checks (lot R5).
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { checkUniqueIds, type NodeRow, type StandardRow } from "./rows.js";
import { MATCH_SET, mappingDiag, parseMappingCsvRaw, validateMappingRowShape } from "./mapping-parse.js";
import {
  MAPPING_COLUMNS,
  type CheckMappingsResult,
  type MappingBasis,
  type MappingMatch,
  type MappingReferenceInput,
  type MappingRow,
} from "./mapping-types.js";

export * from "./mapping-types.js";
export { parseMappingRows } from "./mapping-parse.js";

interface ReferenceIndex {
  readonly nodeById: ReadonlyMap<string, NodeRow>;
  readonly stdVersionById: ReadonlyMap<string, string>;
  readonly nodeVersionsByStd: ReadonlyMap<string, ReadonlySet<string>>;
}

function indexReference(reference: MappingReferenceInput): ReferenceIndex | null {
  const isArr = Array.isArray(reference);
  const obj = !isArr && reference !== null && typeof reference === "object" ? (reference as Record<string, unknown>) : null;
  const rawNodes = isArr ? reference : obj && Array.isArray(obj["nodes"]) ? obj["nodes"] : null;
  if (!rawNodes) return null;
  const nodeById = new Map<string, NodeRow>();
  const stdVersionById = new Map<string, string>();
  const nodeVersionsByStd = new Map<string, Set<string>>();
  for (const n of rawNodes) {
    if (!n || typeof n !== "object" || typeof (n as NodeRow).id !== "string") return null;
    const node = n as NodeRow;
    nodeById.set(node.id, node);
    if (typeof node.standard === "string" && typeof node.version === "string" && node.version !== "" && node.version !== "unknown") {
      const vers = nodeVersionsByStd.get(node.standard) ?? new Set<string>();
      vers.add(node.version);
      nodeVersionsByStd.set(node.standard, vers);
    }
  }
  if (obj && Array.isArray(obj["standards"])) {
    for (const s of obj["standards"]) {
      if (s && typeof s === "object" && typeof (s as StandardRow).id === "string" && typeof (s as StandardRow).version === "string") {
        stdVersionById.set((s as StandardRow).id, (s as StandardRow).version);
      }
    }
  }
  if (obj && obj["standardVersions"] && typeof obj["standardVersions"] === "object") {
    for (const [k, v] of Object.entries(obj["standardVersions"] as Record<string, unknown>)) {
      if (typeof v === "string") stdVersionById.set(k, v);
    }
  }
  return { nodeById, stdVersionById, nodeVersionsByStd };
}

function checkRowAgainstRef(row: MappingRow, idx: number, ref: ReferenceIndex, diags: EngramDiagnostic[]): void {
  const subj = row.id || `row_${idx}`;
  const nodeId = row.id || undefined;
  if (row.match === "no-counterpart") {
    if (row.basis === "definition") {
      diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/basis`, subj, 'Mapping basis "definition" requires a reference node with a definition.', nodeId));
    }
    if (row.reference_standard === "" || row.reference_version === "" || row.reference_version === "unknown") return;
    const stdVer = ref.stdVersionById.get(row.reference_standard);
    const pinnedOk = stdVer !== undefined
      ? stdVer !== "" && stdVer !== "unknown" && row.reference_version === stdVer
      : Boolean(ref.nodeVersionsByStd.get(row.reference_standard)?.has(row.reference_version));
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
  if (refNode.version === "" || refNode.version === "unknown" || (row.reference_version !== "" && row.reference_version !== "unknown" && row.reference_version !== refNode.version)) {
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_version`, subj, `Mapping version "${row.reference_version}" does not match current "${refNode.version}".`, nodeId));
  }
  if (row.basis === "definition" && (typeof refNode.definition !== "string" || refNode.definition.trim() === "")) {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/basis`, subj, `Mapping basis "definition" refused: "${refNode.id}" has no definition.`, nodeId));
  }
}

/** Validate tenant mappings (CSV or rows) against reference nodes/standards (C6 & definition basis); never throws. */
export function checkMappings(mappings: string | readonly MappingRow[], reference: MappingReferenceInput): CheckMappingsResult {
  const ref = indexReference(reference);
  if (!ref) return { ok: false, rows: [], diagnostics: [mappingDiag("refstd-input-invalid", "", "reference", "Reference input must provide valid nodes.")] };
  let rows: MappingRow[] = [];
  let diags: EngramDiagnostic[] = [];
  let rowOffset = 0;
  if (typeof mappings === "string") {
    const parsed = parseMappingCsvRaw(mappings);
    rows = parsed.rows;
    diags = parsed.diags;
    rowOffset = 1;
  } else if (Array.isArray(mappings)) {
    for (let i = 0; i < mappings.length; i++) {
      const r = mappings[i] as unknown as Record<string, unknown> | null;
      if (!r || typeof r !== "object" || MAPPING_COLUMNS.some((k) => k !== "note" && typeof r[k] !== "string") || (r["note"] !== undefined && typeof r["note"] !== "string")) {
        diags.push(mappingDiag("refstd-input-invalid", `/mappings/${i}`, `row_${i}`, "Mapping row fields must be strings."));
        continue;
      }
      const row: MappingRow = {
        id: r["id"] as string,
        org_ref: r["org_ref"] as string,
        reference_ref: r["reference_ref"] as string,
        reference_standard: r["reference_standard"] as string,
        reference_version: r["reference_version"] as string,
        match: r["match"] as MappingMatch,
        basis: r["basis"] as MappingBasis,
        note: (r["note"] as string | undefined) ?? "",
      };
      validateMappingRowShape(row, i, diags);
      rows.push(row);
    }
    diags.push(...checkUniqueIds(rows, "mappings"));
  } else {
    return { ok: false, rows: [], diagnostics: [mappingDiag("refstd-input-invalid", "", "mappings", "Mappings input must be a CSV string or row array.")] };
  }
  rows.forEach((row, idx) => checkRowAgainstRef(row, idx + rowOffset, ref, diags));
  return diags.length === 0 ? { ok: true, rows, diagnostics: [] } : { ok: false, rows: [], diagnostics: sortDiagnostics(diags) };
}
