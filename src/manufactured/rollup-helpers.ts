import { deepFreeze } from "../ontology-profile.js";
import type { CharacteristicDefRow, CharacteristicRow } from "./characteristics.js";
import type { ConfigurationRow, SelectRow } from "./configuration.js";
import { sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type { BomLineRow } from "./structure-rules.js";
import {
  addRational, cmpRational, convertUnit, formatDecimal, maxRational,
  minRational, parseDecimal, RATIONAL_ONE, subRational, type Rational,
} from "./units.js";

export type RollupCoverage = "complete" | "partial" | "unknown";
export interface CustomRollupChild { readonly line: BomLineRow; readonly value: Rational; readonly valueMax: Rational; readonly quantity: Rational; }
export type CustomRollupFn = (children: readonly CustomRollupChild[], def: CharacteristicDefRow) => Rational | null;

export interface RollupInput {
  readonly rootItemId: string;
  readonly def: CharacteristicDefRow;
  readonly lines: readonly BomLineRow[];
  readonly characteristics: readonly CharacteristicRow[];
  readonly configuration?: ConfigurationRow | null;
  readonly selects?: readonly SelectRow[];
  readonly costBasisId?: string | null;
  readonly customRules?: Readonly<Record<string, CustomRollupFn>>;
  readonly overrideTolerance?: string | null;
}

export interface DirectValue {
  readonly origin: "direct"; readonly characteristicId: string;
  readonly value: string; readonly valueMax: string | null; readonly unit: string;
  readonly status: "known" | "unverified";
}

export interface DerivedValue {
  readonly origin: "derived"; readonly value: string | null; readonly valueMax: string | null;
  readonly unit: string; readonly configurationId: string | null; readonly costBasisId: string | null;
  readonly coverage: RollupCoverage; readonly isEnvelope: boolean;
  readonly knownCount: number; readonly unverifiedCount: number; readonly unknownCount: number; readonly totalCount: number;
}

export interface EffectiveRollupValue { readonly origin: "direct" | "derived"; readonly value: string; readonly valueMax: string | null; readonly unit: string; }
export interface RollupResult { readonly diagnostics: readonly MfgDiagnostic[]; readonly direct: DirectValue | null; readonly derived: DerivedValue | null; readonly effective: EffectiveRollupValue | null; }
export type Range = readonly [lo: Rational, hi: Rational];

export interface NodeEval {
  readonly direct: DirectValue | null; readonly directRange: Range | null;
  readonly derived: DerivedValue | null; readonly effective: EffectiveRollupValue | null;
  readonly effectiveRange: Range | null; readonly status: "known" | "unverified" | "unknown";
}

export const emptyResult = (diags: readonly MfgDiagnostic[]): RollupResult =>
  deepFreeze({ diagnostics: sortDiagnostics(diags), direct: null, derived: null, effective: null });
export const fmtHi = (r: Range) => (cmpRational(r[0], r[1]) === 0 ? null : formatDecimal(r[1]));
export const combine = (rule: "sum" | "max" | "min", acc: Range | null, next: Range): Range => acc === null ? next
  : rule === "sum" ? [addRational(acc[0], next[0]), addRational(acc[1], next[1])]
  : rule === "max" ? [maxRational(acc[0], next[0]), maxRational(acc[1], next[1])]
  : [minRational(acc[0], next[0]), minRational(acc[1], next[1])];
export const toCanon = (r: Rational, from: string, def: CharacteristicDefRow) =>
  def.valueKind === "money" ? (from === def.canonicalUnit ? r : null) : convertUnit(r, from, def.canonicalUnit!);
export const lineQty = (l: BomLineRow, basis: CharacteristicDefRow["rollupBasis"]): Rational | null =>
  basis === "installed" ? parseDecimal(l.quantity)
  : basis === "procured" ? parseDecimal(l.procuredQuantity ?? l.quantity)
  : basis === "per-item" || basis === "none" ? RATIONAL_ONE
  : null;

/** True iff `inner` is contained within `[outer[0] - tol, outer[1] + tol]`. */
export const isIntervalContained = (inner: Range, outer: Range, tol: Rational): boolean =>
  cmpRational(inner[0], subRational(outer[0], tol)) >= 0
  && cmpRational(inner[1], addRational(outer[1], tol)) <= 0;

export function resolveSlots(outgoing: readonly BomLineRow[], selected: ReadonlySet<string>): BomLineRow[][] {
  const groups = new Map<string, BomLineRow[]>(), slots: BomLineRow[][] = [];
  for (const l of outgoing) {
    if (l.selection === "required") slots.push([l]);
    else if (l.selection === "optional") { if (selected.has(l.id)) slots.push([l]); }
    else groups.set(l.alternativeGroup!, [...(groups.get(l.alternativeGroup!) ?? []), l]);
  }
  for (const cands of groups.values()) {
    const picked = cands.find(c => selected.has(c.id)) ?? cands.find(c => c.isDefaultChoice);
    slots.push(picked ? [picked] : cands);
  }
  return slots;
}
