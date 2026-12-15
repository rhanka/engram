// engram.sparx-bridge/0.1 — the R01 to R28 coverage catalogue (lot SH1,
// plan section 3.3). The row inventory is the closed ONTOLOGY_ROWS table of
// the qualification registry, reused here rather than copied; this module
// adds no paraphrase of a row. One entry per row: claimed only with its
// witness path, and no row is claimed in advance of its gate lot (O5, M6).
import { ONTOLOGY_ROWS } from "./codec-registry.js";
import type { Refused } from "./port.js";
import { invalid, isRecord, refuse, unknownFields } from "./check-internal.js";

export interface SparxCoverageEntry {
  readonly row: string;
  readonly claimed: boolean;
  readonly witness?: string;
}

export const SPARX_COVERAGE_FIELDS = Object.freeze(["claimed", "row", "witness"] as const);

export type SparxCoverageResult = { readonly status: "ok"; readonly entries: readonly SparxCoverageEntry[] } | Refused;

// The catalogue as SH1 records it: every row present, every row unclaimed.
export const SPARX_COVERAGE_ENTRIES: readonly SparxCoverageEntry[] = Object.freeze(
  ONTOLOGY_ROWS.map((row) => Object.freeze({ row, claimed: false })),
);

function knownRow(row: unknown): boolean {
  return typeof row === "string" && (ONTOLOGY_ROWS as readonly string[]).includes(row);
}

// Validates coverage entries closed: a field the shape does not name, a row
// outside R01 to R28, a second entry for one row, and a claimed row without
// a witness path are each refused by name. Completeness (all 28 rows) is a
// property of the recorded catalogue above, asserted by its gate tests.
export function validateSparxCoverage(value: unknown): SparxCoverageResult {
  if (!Array.isArray(value)) return refuse([invalid("coverage", "coverage is an array of entries")]);
  const diagnostics: ReturnType<typeof invalid>[] = [];
  const seen = new Set<string>();
  value.forEach((candidate, index) => {
    const at = `coverage[${index}]`;
    if (!isRecord(candidate)) { diagnostics.push(invalid(at, "a coverage entry is an object")); return; }
    unknownFields(candidate, SPARX_COVERAGE_FIELDS, at, diagnostics);
    if (!knownRow(candidate.row)) diagnostics.push(invalid(`${at}.row`, "row is R01 to R28"));
    else if (seen.has(candidate.row as string)) diagnostics.push(invalid(`${at}.row`, "one entry per row"));
    else seen.add(candidate.row as string);
    if (typeof candidate.claimed !== "boolean") diagnostics.push(invalid(`${at}.claimed`, "claimed is a boolean"));
    if ((candidate.claimed === true || Object.hasOwn(candidate, "witness"))
      && (typeof candidate.witness !== "string" || candidate.witness.trim().length === 0)) {
      diagnostics.push(invalid(`${at}.witness`, "witness is a non-empty path string"));
    }
  });
  if (diagnostics.length > 0) return refuse(diagnostics);
  const entries = value.map((candidate) => Object.freeze({ ...(candidate as SparxCoverageEntry) }));
  return { status: "ok", entries: Object.freeze(entries) };
}
