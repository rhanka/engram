// Per-scope conflict resolution and rule-5 override/contradiction rules for composeMappings (lot N4).
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { DerivedMatch } from "./compose-table.js";
import type { ComposedMappingRow } from "./compose-types.js";
import { compareCodePoints, composeDiag } from "./compose-validate.js";
import type { MappingRow } from "./mapping-types.js";

export interface PathCand {
  readonly org_ref: string;
  readonly reference_ref: string;
  readonly reference_standard: string;
  readonly reference_version: string;
  readonly match: DerivedMatch;
  readonly coreId: string;
}

export const isPositiveMatch = (m: DerivedMatch): boolean =>
  m === "same" || m === "org-broader" || m === "org-narrower" || m === "partial";

const makeDerivedRow = (
  org: string,
  ref: string,
  std: string,
  ver: string,
  match: DerivedMatch,
  coreIds: readonly string[],
): ComposedMappingRow => ({
  id: `derived:${digestOfPreimage([org, ref, std, ver]).slice(0, 16)}`,
  org_ref: org,
  reference_ref: ref,
  reference_standard: std,
  reference_version: ver,
  match,
  origin: "derived",
  coreIds: [...coreIds].sort(compareCodePoints),
  note: "",
});

const makeDirectRow = (row: MappingRow, origin: "direct" | "specific-override"): ComposedMappingRow => ({
  id: row.id,
  org_ref: row.org_ref,
  reference_ref: row.reference_ref,
  reference_standard: row.reference_standard,
  reference_version: row.reference_version,
  match: row.match,
  origin,
  coreIds: [],
  basis: row.basis,
  note: row.note,
});

/** Resolve derived paths in one scope (Rule 2: ? yields, conflicts refuse, derived 0 removes ? and conflicts with positive). */
export function resolveScopeDerived(
  sKey: string,
  cands: readonly PathCand[],
  diags: EngramDiagnostic[],
): ComposedMappingRow[] {
  if (cands.length === 0) return [];
  const byId = new Map<string, PathCand[]>();
  for (const c of cands) {
    const idK = JSON.stringify([c.org_ref, c.reference_ref, c.reference_standard, c.reference_version]);
    const list = byId.get(idK) ?? [];
    list.push(c);
    byId.set(idK, list);
  }
  let zeroCores: Set<string> | null = null;
  const resolvedPos: ComposedMappingRow[] = [];
  let hasPosConflict = false;
  for (const list of byId.values()) {
    const head = list[0]!;
    const cores = [...new Set(list.map((c) => c.coreId))];
    const nonQ = [...new Set(list.map((c) => c.match).filter((m) => m !== "undetermined"))];
    if (nonQ.length >= 2) {
      hasPosConflict = true;
      diags.push(composeDiag("refstd-compose-conflict", `/compose/${head.org_ref}/${head.reference_ref}`, head.org_ref, `Conflicting composition paths for "${head.org_ref}" -> "${head.reference_ref}".`));
      continue;
    }
    const match = nonQ[0] ?? "undetermined";
    if (match === "no-counterpart") {
      zeroCores ??= new Set();
      for (const c of cores) zeroCores.add(c);
      continue;
    }
    resolvedPos.push(makeDerivedRow(head.org_ref, head.reference_ref, head.reference_standard, head.reference_version, match, cores));
  }
  if (!zeroCores) return resolvedPos;
  if (resolvedPos.some((r) => isPositiveMatch(r.match)) || hasPosConflict) {
    const sample = cands[0]!;
    diags.push(composeDiag("refstd-compose-conflict", `/compose/${sample.org_ref}`, sample.org_ref, `Derived no-counterpart conflicts with positive match in scope ${sKey}.`));
    return [];
  }
  const sample = cands[0]!;
  return [makeDerivedRow(sample.org_ref, "", sample.reference_standard, sample.reference_version, "no-counterpart", [...zeroCores])];
}

const compareDirectRows = (a: MappingRow, b: MappingRow): number =>
  compareCodePoints(a.id, b.id) ||
  compareCodePoints(a.reference_ref, b.reference_ref) ||
  compareCodePoints(a.match, b.match) ||
  compareCodePoints(a.basis, b.basis) ||
  compareCodePoints(a.note, b.note);

/** Apply Rule 5 overrides and erratum r4.1 §3 scope contradiction checks in order. */
export function applyScopeOverrides(
  sKey: string,
  derived: readonly ComposedMappingRow[],
  direct: readonly MappingRow[],
  diags: EngramDiagnostic[],
): ComposedMappingRow[] {
  const sortedDirect = [...direct].sort(compareDirectRows);
  const dirZero = sortedDirect.find((r) => r.match === "no-counterpart");
  const dirPos = sortedDirect.filter((r) => r.match !== "no-counterpart");
  const working: ComposedMappingRow[] = dirZero ? [makeDirectRow(dirZero, "direct")] : [...derived];
  const byRef = new Map<string, MappingRow>();
  for (const d of dirPos) {
    const prev = byRef.get(d.reference_ref);
    if (prev && prev.match !== d.match) {
      diags.push(composeDiag("refstd-compose-conflict", `/direct/${d.id}`, d.id, `Conflicting direct rows for "${d.org_ref}" -> "${d.reference_ref}".`, d.id));
      return [];
    }
    if (!prev) byRef.set(d.reference_ref, d);
  }
  for (const d of byRef.values()) {
    const idx = working.findIndex((w) => w.reference_ref === d.reference_ref);
    if (idx >= 0 && working[idx]!.origin === "derived") {
      working[idx] = makeDirectRow(d, "specific-override");
    } else if (idx < 0) {
      working.push(makeDirectRow(d, "direct"));
    }
  }
  const hasZero = working.some((r) => r.match === "no-counterpart");
  const hasPos = working.some((r) => isPositiveMatch(r.match));
  if (hasZero && hasPos) {
    const sample = working[0]!;
    diags.push(composeDiag("refstd-mapping-contradiction", `/compose/${sample.org_ref}`, sample.org_ref, `Contradiction between no-counterpart and positive match in scope ${sKey}.`));
    return [];
  }
  return working;
}
