import type { ConfigurationRow } from "./configuration.js";
import { compare, issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import {
  convertCurrency, OFFER_POLICIES, parseFxRates, QUANTITY_BASES,
  type CostBasisRow, type FxRateEntry, type OfferRow, type SelectedOffer,
} from "./offer-types.js";
import type { ItemKindRef } from "./plan-types.js";
import type { Range } from "./rollup-helpers.js";
import { parseIsoDate } from "./structure-checks.js";
import {
  cmpRational, divRational, isIsoCurrency, maxRational, minRational,
  parseDecimal, RATIONAL_ZERO, type Rational,
} from "./units.js";

export {
  convertCurrency, OFFER_POLICIES, parseFxRates, QUANTITY_BASES, type CostBasisRow, type FxRateEntry,
  type OfferPolicy, type OfferRow, type QuantityBasis, type SelectedOffer,
} from "./offer-types.js";

const normRational = (r: Rational) => `${r.num}/${r.den}`;

/** Validate CostBasis currency, date, laborRatePerHour, optional configuration FK, and fxRatesJson (§3.3). */
export function checkCostBasis(
  basis: CostBasisRow, configurations?: readonly ConfigurationRow[],
): { readonly diagnostics: MfgDiagnostic[]; readonly fxRates: Map<string, FxRateEntry> } {
  const ref = "CostBasis[0]";
  const out: MfgDiagnostic[] = [];
  if (!isIsoCurrency(basis.currency)) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
  if (!(QUANTITY_BASES as readonly string[]).includes(basis.quantityBasis)) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
  if (!(OFFER_POLICIES as readonly string[]).includes(basis.offerPolicy)) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
  if (parseIsoDate(basis.asOfDate) === null) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
  if (basis.laborRatePerHour !== null) {
    const rate = parseDecimal(basis.laborRatePerHour);
    if (rate === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
    else if (cmpRational(rate, RATIONAL_ZERO) < 0) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
  }
  if (basis.configurationId !== null && configurations !== undefined
    && !configurations.some(c => c.id === basis.configurationId)) {
    out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
  }
  const fx = parseFxRates(basis.fxRatesJson, ref);
  return { diagnostics: sortDiagnostics([...out, ...fx.diagnostics]), fxRates: fx.rates };
}

/** Validate Offer rows: item FK, ISO 4217, date, packQuantity > 0, price/priceMax, and uniqueness (§3.3). */
export function checkOffers(offers: readonly OfferRow[], items?: readonly ItemKindRef[]): MfgDiagnostic[] {
  const itemIds = items === undefined ? null : new Set(items.map(i => i.id));
  const seenTuple = new Set<string>(), seenPref = new Set<string>();
  const out: MfgDiagnostic[] = [];
  offers.forEach((o, i) => {
    const ref = `Offer[${i}]`;
    if (itemIds !== null && !itemIds.has(o.itemId)) out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
    if (!isIsoCurrency(o.currency)) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    const dateKey = parseIsoDate(o.asOfDate);
    if (dateKey === null) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    const pack = parseDecimal(o.packQuantity);
    if (pack === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
    else if (cmpRational(pack, RATIONAL_ZERO) <= 0) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    const tuple = JSON.stringify([o.itemId, o.supplier, pack === null ? o.packQuantity : normRational(pack), dateKey ?? o.asOfDate]);
    if (seenTuple.has(tuple)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
    else seenTuple.add(tuple);
    if (o.isPreferred) {
      if (seenPref.has(o.itemId)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
      else seenPref.add(o.itemId);
    }
    const price = o.price === null ? null : parseDecimal(o.price);
    if (o.price !== null && price === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
    else if (price !== null && cmpRational(price, RATIONAL_ZERO) < 0) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    if (o.price === null && o.status === "known") out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    const max = o.priceMax === null ? null : parseDecimal(o.priceMax);
    if (o.priceMax !== null && max === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
    else if (max !== null && cmpRational(max, RATIONAL_ZERO) < 0) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    if (max !== null && (o.price === null || (price !== null && cmpRational(price, max) > 0))) {
      out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    }
  });
  return sortDiagnostics(out);
}

const isPriced = (o: OfferRow): boolean => o.price !== null && (o.status === "known" || o.status === "unverified");
const unitRange = (o: OfferRow, toCurrency: string, fx: ReadonlyMap<string, FxRateEntry>): Range | null => {
  const pack = parseDecimal(o.packQuantity)!;
  const lo = convertCurrency(divRational(parseDecimal(o.price!)!, pack), o.currency, toCurrency, fx);
  const hi = convertCurrency(divRational(parseDecimal(o.priceMax ?? o.price!)!, pack), o.currency, toCurrency, fx);
  return lo === null || hi === null ? null : [lo, hi];
};

/** Select and convert unit price (`price / packQuantity`) for `itemId` under `basis.offerPolicy` (§6.4). */
export function selectOfferForItem(
  itemId: string, offers: readonly OfferRow[], basis: CostBasisRow, fxRates: ReadonlyMap<string, FxRateEntry>,
): { readonly selected: SelectedOffer | null; readonly diagnostics: MfgDiagnostic[] } {
  if (!(OFFER_POLICIES as readonly string[]).includes(basis.offerPolicy)) {
    return { selected: null, diagnostics: [issue("error", "mfg-range-invalid", "nodes", `CostBasis:${basis.id}`)] };
  }
  const forItem = offers.filter(o => o.itemId === itemId);
  if (basis.offerPolicy === "preferred") {
    const pref = forItem.find(o => o.isPreferred);
    if (pref === undefined || !isPriced(pref)) return { selected: null, diagnostics: [] };
    const range = unitRange(pref, basis.currency, fxRates);
    if (range === null) return { selected: null, diagnostics: [issue("error", "mfg-currency-mismatch", "nodes", `Offer:${pref.id}`)] };
    return { selected: { range, status: pref.status as "known" | "unverified", isEnvelope: false, offerIds: [pref.id] }, diagnostics: [] };
  }
  const cands = forItem.filter(isPriced);
  if (cands.length === 0) return { selected: null, diagnostics: [] };
  const converted = cands.map(o => ({ o, range: unitRange(o, basis.currency, fxRates) }));
  const bad = converted.filter(c => c.range === null);
  if (bad.length > 0) return { selected: null, diagnostics: bad.map(c => issue("error", "mfg-currency-mismatch", "nodes", `Offer:${c.o.id}`)) };
  if (basis.offerPolicy === "lowest-unit-price") {
    converted.sort((a, b) => cmpRational(a.range![0], b.range![0]) || cmpRational(a.range![1], b.range![1])
      || (a.o.status === b.o.status ? 0 : a.o.status === "known" ? -1 : 1)
      || (a.o.isPreferred === b.o.isPreferred ? 0 : a.o.isPreferred ? -1 : 1) || compare(a.o.id, b.o.id));
    const win = converted[0]!;
    return { selected: { range: win.range!, status: win.o.status as "known" | "unverified", isEnvelope: false, offerIds: [win.o.id] }, diagnostics: [] };
  }
  if (basis.offerPolicy === "envelope") {
    const lo = converted.map(c => c.range![0]).reduce(minRational), hi = converted.map(c => c.range![1]).reduce(maxRational);
    const status = converted.some(c => c.o.status === "unverified") ? "unverified" : "known";
    return {
      selected: { range: [lo, hi], status, isEnvelope: converted.length > 1 && cmpRational(lo, hi) < 0, offerIds: converted.map(c => c.o.id).sort(compare) },
      diagnostics: [],
    };
  }
  return { selected: null, diagnostics: [issue("error", "mfg-range-invalid", "nodes", `CostBasis:${basis.id}`)] };
}
