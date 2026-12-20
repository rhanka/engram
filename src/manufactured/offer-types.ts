import type { ValueStatus } from "./characteristic-types.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type { Range } from "./rollup-helpers.js";
import { parseIsoDate } from "./structure-checks.js";
import {
  cmpRational, mulRational, parseDecimal, RATIONAL_ZERO, type Rational,
} from "./units.js";

export type QuantityBasis = "installed" | "procured";
export type OfferPolicy = "preferred" | "lowest-unit-price" | "envelope";

export const QUANTITY_BASES: readonly QuantityBasis[] = ["installed", "procured"];
export const OFFER_POLICIES: readonly OfferPolicy[] = ["preferred", "lowest-unit-price", "envelope"];

export interface OfferRow {
  readonly id: string; readonly itemId: string; readonly supplier: string;
  readonly price: string | null; readonly priceMax: string | null; readonly currency: string;
  readonly packQuantity: string; readonly asOfDate: string; readonly sourceRef: string;
  readonly status: ValueStatus; readonly isPreferred: boolean;
}
export interface FxRateEntry { readonly rate: Rational; readonly asOfDate: string; readonly sourceRef: string; }
export interface CostBasisRow {
  readonly id: string; readonly configurationId: string | null; readonly currency: string;
  readonly asOfDate: string; readonly laborRatePerHour: string | null;
  readonly quantityBasis: QuantityBasis; readonly offerPolicy: OfferPolicy;
  readonly fxSourceRef: string | null; readonly fxRatesJson: unknown;
}
export interface SelectedOffer {
  readonly range: Range; readonly status: "known" | "unverified";
  readonly isEnvelope: boolean; readonly offerIds: readonly string[];
}

const FX_PAIR = /^([A-Z]{3})->([A-Z]{3})$/;
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

/** Parse CostBasis.fxRatesJson strictly: each `<SRC>-><DST>` needs a positive decimal rate, date, and sourceRef (§3.3, §6.4). */
export function parseFxRates(
  fxRatesJson: unknown, subjectRef = "CostBasis[0]",
): { readonly rates: Map<string, FxRateEntry>; readonly diagnostics: MfgDiagnostic[] } {
  const rates = new Map<string, FxRateEntry>();
  const out: MfgDiagnostic[] = [];
  if (fxRatesJson === null) return { rates, diagnostics: out };
  if (!isPlainObject(fxRatesJson)) {
    return { rates, diagnostics: [issue("error", "mfg-range-invalid", "nodes", subjectRef)] };
  }
  for (const pair of Object.keys(fxRatesJson)) {
    const match = FX_PAIR.exec(pair);
    const entry = fxRatesJson[pair];
    if (match === null || match[1] === match[2] || !isPlainObject(entry)) {
      out.push(issue("error", "mfg-range-invalid", "nodes", subjectRef));
      continue;
    }
    const rate = typeof entry.rate === "string" ? parseDecimal(entry.rate) : null;
    if (rate === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", subjectRef));
    else if (cmpRational(rate, RATIONAL_ZERO) <= 0) out.push(issue("error", "mfg-range-invalid", "nodes", subjectRef));
    const dated = typeof entry.asOfDate === "string" && parseIsoDate(entry.asOfDate) !== null;
    const sourced = typeof entry.sourceRef === "string" && entry.sourceRef.trim().length > 0;
    if (!dated || !sourced) out.push(issue("error", "mfg-currency-mismatch", "nodes", subjectRef));
    else if (rate !== null && cmpRational(rate, RATIONAL_ZERO) > 0) {
      rates.set(pair, { rate, asOfDate: entry.asOfDate as string, sourceRef: entry.sourceRef as string });
    }
  }
  return { rates, diagnostics: sortDiagnostics(out) };
}

/** Deterministic direct FX conversion only (never implicit inverse or triangulation; §3.3, §6.4). */
export function convertCurrency(
  amount: Rational, fromCurrency: string, toCurrency: string, fxRates: ReadonlyMap<string, FxRateEntry>,
): Rational | null {
  if (fromCurrency === toCurrency) return amount;
  const entry = fxRates.get(`${fromCurrency}->${toCurrency}`);
  return entry === undefined ? null : mulRational(amount, entry.rate);
}
