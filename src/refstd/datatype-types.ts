import { BUILTIN_META, CARRIED_FACETS, canonDecimal, isCleanStr, readArr, readClosedObj, readNsBindings, readStrArr } from "./datatype-builtins.js";

export type DatatypeErrorCode = "refstd-datatype-unsupported" | "refstd-facet-unsupported" | "refstd-datatype-invalid" | "refstd-lexical-invalid";
export type FacetRefusalReason = "unknown" | "not-carried" | "pattern-untranslatable" | "pattern-rewritten" | "widened" | "inconsistent";

export interface DatatypeFailure {
  readonly ok: false;
  readonly code: DatatypeErrorCode;
  readonly message: string;
  readonly typePath?: string;
  readonly facet?: string;
  readonly reason?: FacetRefusalReason;
}

export type DatatypeResult<T> = { readonly ok: true; readonly value: T } | DatatypeFailure;
export type WhiteSpaceMode = "preserve" | "replace" | "collapse";

export interface FacetDecl { readonly name: string; readonly value: string; readonly fixed?: boolean }
export interface DatatypeStep { readonly typePath?: string; readonly facets?: readonly FacetDecl[]; readonly enumValues?: readonly string[]; readonly nsBindings?: Readonly<Record<string, string>> }
export interface DatatypeSpec { readonly typePath?: string; readonly base: string; readonly steps?: readonly DatatypeStep[]; readonly hasDefaultOrFixed?: boolean }
export interface TypeNodeDef { readonly path: string; readonly base: string; readonly facets?: readonly FacetDecl[]; readonly enumValues?: readonly string[]; readonly nsBindings?: Readonly<Record<string, string>>; readonly hasDefaultOrFixed?: boolean }
export interface EffectiveFacets {
  readonly whiteSpace: WhiteSpaceMode;
  readonly patternGroups?: readonly (readonly string[])[];
  readonly length?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly totalDigits?: number;
  readonly fractionDigits?: number;
  readonly minInclusive?: string;
  readonly minExclusive?: string;
  readonly maxInclusive?: string;
  readonly maxExclusive?: string;
  readonly enumeration?: readonly string[];
}
export interface CanonicalDatatype { readonly base: string; readonly facets: EffectiveFacets }
export interface DatatypeOptions { readonly nsBindings?: Readonly<Record<string, string>>; readonly typePath?: string; readonly kind?: "default" | "fixed"; readonly enumValues?: readonly string[] }

export function dtFail(code: DatatypeErrorCode, message: string, extra?: { typePath?: string; facet?: string; reason?: FacetRefusalReason }): DatatypeFailure {
  return {
    ok: false, code, message,
    ...(extra?.typePath !== undefined ? { typePath: extra.typePath } : {}),
    ...(extra?.facet !== undefined ? { facet: extra.facet } : {}),
    ...(extra?.reason !== undefined ? { reason: extra.reason } : {}),
  };
}

const STEP_KEYS = new Set(["typePath", "facets", "enumValues", "nsBindings"]);
const FACET_KEYS = new Set(["name", "value", "fixed"]);
const CANON_DT_KEYS = new Set(["base", "facets"]);
const CANON_FACET_KEYS = new Set(["whiteSpace", "patternGroups", "length", "minLength", "maxLength", "totalDigits", "fractionDigits", "minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "enumeration"]);
const NUM_FACETS = ["length", "minLength", "maxLength", "totalDigits", "fractionDigits"] as const;
const BOUND_FACETS = ["minInclusive", "minExclusive", "maxInclusive", "maxExclusive"] as const;

export function snapshotStep(raw: unknown): DatatypeStep | null {
  const sObj = readClosedObj(raw, STEP_KEYS);
  if (!sObj.ok) return null;
  const s = sObj.value;
  if (s.typePath !== undefined && !isCleanStr(s.typePath)) return null;
  let facets: FacetDecl[] | undefined;
  if (s.facets !== undefined) {
    const arr = readArr(s.facets);
    if (!arr) return null;
    facets = [];
    for (const item of arr) {
      const fObj = readClosedObj(item, FACET_KEYS);
      if (!fObj.ok || !isCleanStr(fObj.value.name) || !isCleanStr(fObj.value.value)) return null;
      if (fObj.value.fixed !== undefined && typeof fObj.value.fixed !== "boolean") return null;
      facets.push({ name: fObj.value.name, value: fObj.value.value, ...(fObj.value.fixed !== undefined ? { fixed: fObj.value.fixed } : {}) });
    }
  }
  const enumValues = s.enumValues !== undefined ? readStrArr(s.enumValues) : undefined;
  if (s.enumValues !== undefined && !enumValues) return null;
  const nsBindings = s.nsBindings !== undefined ? readNsBindings(s.nsBindings) : undefined;
  if (s.nsBindings !== undefined && !nsBindings) return null;
  return {
    ...(s.typePath !== undefined ? { typePath: s.typePath } : {}),
    ...(facets !== undefined ? { facets } : {}),
    ...(enumValues ? { enumValues } : {}),
    ...(nsBindings ? { nsBindings } : {}),
  };
}

export function canonicalObjectToSteps(datatype: CanonicalDatatype, typePath?: string): DatatypeResult<{ base: string; steps: DatatypeStep[] }> {
  const dObj = readClosedObj(datatype, CANON_DT_KEYS);
  if (!dObj.ok) return dtFail("refstd-datatype-invalid", "invalid canonical datatype", { typePath });
  const { base, facets } = dObj.value;
  if (!isCleanStr(base)) return dtFail("refstd-datatype-unsupported", "invalid canonical datatype", { typePath });
  const meta = BUILTIN_META.get(base);
  if (!meta) return dtFail("refstd-datatype-unsupported", `unsupported datatype: ${base}`, { typePath });
  const fObj = readClosedObj(facets, CANON_FACET_KEYS);
  if (!fObj.ok) {
    return fObj.unknownKey !== undefined
      ? dtFail("refstd-facet-unsupported", `unknown facet: ${fObj.unknownKey}`, { typePath, facet: fObj.unknownKey, reason: "unknown" })
      : dtFail("refstd-datatype-invalid", "invalid canonical facets", { typePath });
  }
  const f = fObj.value, carried = CARRIED_FACETS[meta.family];
  if (f.whiteSpace !== "preserve" && f.whiteSpace !== "replace" && f.whiteSpace !== "collapse") {
    return dtFail("refstd-datatype-invalid", "invalid whiteSpace", { typePath, facet: "whiteSpace" });
  }
  const facetsList: FacetDecl[] = [{ name: "whiteSpace", value: f.whiteSpace }], extraSteps: DatatypeStep[] = [];
  for (const k of NUM_FACETS) {
    if (f[k] === undefined) continue;
    if (!carried.has(k)) return dtFail("refstd-facet-unsupported", `facet ${k} not carried by ${base}`, { typePath, facet: k, reason: "not-carried" });
    if (typeof f[k] !== "number" || !Number.isSafeInteger(f[k]) || (k === "totalDigits" ? (f[k] as number) < 1 : (f[k] as number) < 0)) {
      return dtFail("refstd-datatype-invalid", `invalid ${k}`, { typePath, facet: k });
    }
    facetsList.push({ name: k, value: String(f[k]) });
  }
  for (const k of BOUND_FACETS) {
    if (f[k] === undefined) continue;
    if (!carried.has(k)) return dtFail("refstd-facet-unsupported", `facet ${k} not carried by ${base}`, { typePath, facet: k, reason: "not-carried" });
    if (!isCleanStr(f[k]) || canonDecimal(f[k], !meta.isInteger) !== f[k]) return dtFail("refstd-datatype-invalid", `invalid ${k}`, { typePath, facet: k });
    facetsList.push({ name: k, value: f[k] });
  }
  if (f.patternGroups !== undefined) {
    if (!carried.has("pattern")) return dtFail("refstd-facet-unsupported", `facet pattern not carried by ${base}`, { typePath, facet: "pattern", reason: "not-carried" });
    const groups = readArr(f.patternGroups);
    if (!groups || groups.length === 0) return dtFail("refstd-datatype-invalid", "invalid patternGroups", { typePath, facet: "pattern" });
    for (let i = 0; i < groups.length; i++) {
      const pats = readStrArr(groups[i]);
      if (!pats || pats.length === 0) return dtFail("refstd-datatype-invalid", "invalid pattern group", { typePath, facet: "pattern" });
      if (i === 0) for (const p of pats) facetsList.push({ name: "pattern", value: p });
      else extraSteps.push({ facets: pats.map((p) => ({ name: "pattern", value: p })) });
    }
  }
  let enumValues: string[] | undefined;
  if (f.enumeration !== undefined) {
    if (!carried.has("enumeration")) return dtFail("refstd-facet-unsupported", `enumeration not carried by ${base}`, { typePath, facet: "enumeration", reason: "not-carried" });
    const ev = readStrArr(f.enumeration);
    if (!ev || ev.length === 0) return dtFail("refstd-datatype-invalid", "invalid enumeration", { typePath, facet: "enumeration" });
    enumValues = ev;
  }
  const steps: DatatypeStep[] = [{ facets: facetsList }, ...extraSteps];
  if (enumValues !== undefined) steps[steps.length - 1] = { ...steps[steps.length - 1]!, enumValues };
  return { ok: true, value: { base, steps } };
}
