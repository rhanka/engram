import { issue, sortDiagnostics, ManufacturedStructureRefusal, type MfgDiagnostic } from "./diagnostics.js";
import type { BomLineRow, OccurrenceRow } from "./structure-rules.js";

/** Canonical non-negative decimal string per §6.1 (dec(p,s) stored as plain decimal text). */
const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** Split a canonical non-negative decimal string into [intPart, fracPart], or null if invalid. */
export function splitUnsignedDecimal(value: string): readonly [string, string] | null {
  const match = DECIMAL.exec(value);
  return match === null ? null : [match[1]!, match[2] ?? ""];
}

/**
 * Parse a canonical decimal string to its integer part. Non-canonical input
 * (exponent, hex, sign, whitespace, empty) refuses with invalid_input instead of
 * being silently coerced or skipped (§6.1 exact decimal arithmetic).
 */
export function decimalIntPart(value: string, subjectRef: string): bigint {
  const parts = splitUnsignedDecimal(value);
  if (parts === null) {
    throw new ManufacturedStructureRefusal([
      issue("refusal", "mfg-occurrence-overflow", "nodes", subjectRef),
    ]);
  }
  return BigInt(parts[0]);
}

/** §3.3 Occurrence: discrete-count lines cap occurrence count at quantity (mfg-occurrence-overflow). */
export function checkOccurrenceCount(
  lines: readonly BomLineRow[], occurrences: readonly OccurrenceRow[],
): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  lines.forEach((l, i) => {
    if (l.unit !== "1" && l.unit !== "{each}") return;
    const intPart = decimalIntPart(l.quantity, `BomLine[${i}]`);
    const count = occurrences.filter(o => o.bomLineId === l.id).length;
    // count > intPart.fracPart (fracPart >= 0) iff BigInt(count) > intPart — exact, no float drift.
    if (BigInt(count) > intPart) {
      out.push(issue("error", "mfg-occurrence-overflow", "nodes", `BomLine[${i}]`));
    }
  });
  return sortDiagnostics(out);
}

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isVec = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every(isFiniteNumber);

/**
 * UCUM length codes accepted in L2 (§10.2 `lengthUnit`). Full UCUM dimension
 * checking (arbitrary unit algebra) is deferred to the L3 `units.ts` module;
 * L2 refuses codes that are not SI length units outright.
 */
const UCUM_LENGTH_CODES = new Set(["m", "mm", "cm", "km", "um", "nm", "in", "ft", "yd", "mi"]);

/** §10.2 fixed placement schema (mfg-placement-invalid). Only null is allowed as absence. */
export function checkOccurrencePlacement(occurrences: readonly OccurrenceRow[]): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  occurrences.forEach((o, i) => {
    if (o.placement === null) return;
    if (o.placement === undefined || !validPlacement(o.placement)) {
      out.push(issue("error", "mfg-placement-invalid", "nodes", `Occurrence[${i}]`));
    }
  });
  return sortDiagnostics(out);
}

function validPlacement(p: unknown): boolean {
  if (typeof p !== "object" || p === null || Array.isArray(p)) return false;
  const record = p as Record<string, unknown>;
  if (Object.keys(record).sort().join(",") !== "lengthUnit,rotation,translation") return false;
  if (!isVec(record.translation, 3)) return false;
  const q = record.rotation;
  if (!isVec(q, 4)) return false;
  if (Math.abs(Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) - 1) > 1e-6) return false;
  return typeof record.lengthUnit === "string" && UCUM_LENGTH_CODES.has(record.lengthUnit);
}

/**
 * Strict ISO 8601 calendar date (YYYY-MM-DD). Returns the UTC epoch day, or
 * null when the string is not a real calendar date. Compared as dates, never
 * lexicographically: "2026-2-1" < "2026-10-1" as dates but not as strings.
 */
export function parseIsoDate(value: string): number | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (match === null) return null;
  const [, y, m, d] = match;
  const time = Date.UTC(Number(y), Number(m) - 1, Number(d));
  const date = new Date(time);
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1
    || date.getUTCDate() !== Number(d)) return null;
  return time;
}

/** §3.3 BomLine: when both effectivity dates are present, effectiveFrom <= effectiveTo (as dates). */
export function checkBomLineEffectivity(lines: readonly BomLineRow[]): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  lines.forEach((l, i) => {
    if (l.effectiveFrom === null || l.effectiveTo === null) return;
    const from = parseIsoDate(l.effectiveFrom);
    const to = parseIsoDate(l.effectiveTo);
    if (from === null || to === null || from > to) {
      out.push(issue("error", "mfg-effectivity-range-invalid", "nodes", `BomLine[${i}]`));
    }
  });
  return sortDiagnostics(out);
}
