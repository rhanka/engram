import { compareCodePoints } from "./record-path.js";
import { translatePattern } from "./pattern.js";
import { BUILTIN_META, CARRIED_FACETS, FACET_NAMES, WS_STRENGTH, applyWhiteSpace, canonDecimal, compareDecimal, isCleanStr, normalizeBuiltin, readArr } from "./datatype-builtins.js";
import { checkAndCanonBase, checkCanonEnumValue, checkEffectiveFacets } from "./datatype-lexical.js";
import { dtFail, snapshotStep, type CanonicalDatatype, type DatatypeResult, type DatatypeStep, type EffectiveFacets, type WhiteSpaceMode } from "./datatype-types.js";

interface Bound { readonly val: string; readonly inc: boolean }

function parseNonNegInt(raw: string, positive: boolean): number | null {
  const canon = canonDecimal(applyWhiteSpace(raw, "collapse"), false);
  if (canon === null || canon.startsWith("-") || (positive && canon === "0")) return null;
  const n = Number(canon);
  return Number.isSafeInteger(n) ? n : null;
}

function isWiderBound(inner: Bound, outer: Bound | undefined, isLower: boolean): boolean {
  if (!outer) return false;
  const cmp = compareDecimal(inner.val, outer.val);
  return isLower ? cmp < 0 || (cmp === 0 && inner.inc && !outer.inc) : cmp > 0 || (cmp === 0 && inner.inc && !outer.inc);
}

function buildEff(ws: WhiteSpaceMode, patternGroups: readonly (readonly string[])[], nums: Readonly<Record<string, number>>, lo: Bound | undefined, hi: Bound | undefined, enumeration: readonly string[] | undefined): EffectiveFacets {
  return {
    whiteSpace: ws,
    ...(patternGroups.length > 0 ? { patternGroups: patternGroups.map((g) => [...g]) } : {}),
    ...(nums.length !== undefined ? { length: nums.length } : {}),
    ...(nums.minLength !== undefined ? { minLength: nums.minLength } : {}),
    ...(nums.maxLength !== undefined ? { maxLength: nums.maxLength } : {}),
    ...(nums.totalDigits !== undefined ? { totalDigits: nums.totalDigits } : {}),
    ...(nums.fractionDigits !== undefined ? { fractionDigits: nums.fractionDigits } : {}),
    ...(lo ? (lo.inc ? { minInclusive: lo.val } : { minExclusive: lo.val }) : {}),
    ...(hi ? (hi.inc ? { maxInclusive: hi.val } : { maxExclusive: hi.val }) : {}),
    ...(enumeration !== undefined ? { enumeration: [...enumeration] } : {}),
  };
}

function checkEnumStep(step: DatatypeStep, base: string, ws: WhiteSpaceMode, outerDt: CanonicalDatatype, stepDt: CanonicalDatatype, stepPath: string | undefined, canonicalEnum: boolean): DatatypeResult<string[]> {
  const meta = BUILTIN_META.get(base)!, vals = step.enumValues ?? [];
  if (vals.length === 0) return dtFail("refstd-datatype-invalid", "enumeration must be non-empty", { typePath: stepPath, facet: "enumeration" });
  const nextEnum: string[] = [];
  for (const raw of vals) {
    const bc = canonicalEnum
      ? checkCanonEnumValue(base, ws, raw, stepPath)
      : checkAndCanonBase({ base, facets: { whiteSpace: ws } }, raw, step.nsBindings, stepPath);
    if (!bc.ok) {
      const isNumRange = !canonicalEnum && bc.code === "refstd-lexical-invalid" && meta.family === "decimal"
        && (meta.minInclusive !== undefined || meta.maxInclusive !== undefined)
        && canonDecimal(applyWhiteSpace(raw, ws), !meta.isInteger) !== null;
      return isNumRange ? dtFail("refstd-facet-unsupported", bc.message, { typePath: stepPath, facet: "enumeration", reason: "widened" }) : bc;
    }
    if (!canonicalEnum && !checkEffectiveFacets(outerDt, bc.value.ws, bc.value.canon, stepPath, true).ok) {
      return dtFail("refstd-facet-unsupported", "enumeration value invalid under outer step", { typePath: stepPath, facet: "enumeration", reason: "widened" });
    }
    if (!checkEffectiveFacets(stepDt, bc.value.ws, bc.value.canon, stepPath, false).ok) {
      return dtFail("refstd-facet-unsupported", "enumeration value inconsistent with step facets", { typePath: stepPath, facet: "enumeration", reason: "inconsistent" });
    }
    if (!nextEnum.includes(bc.value.canon)) nextEnum.push(bc.value.canon);
  }
  return { ok: true, value: nextEnum };
}

export function resolveSteps(rawBase: string, rawSteps: readonly DatatypeStep[] = [], typePath?: string, hasDefaultOrFixed = false, canonicalEnum = false): DatatypeResult<CanonicalDatatype> {
  try {
    if (!isCleanStr(rawBase)) return dtFail("refstd-datatype-unsupported", "datatype requires a base", { typePath: isCleanStr(typePath) ? typePath : undefined });
    if (typePath !== undefined && !isCleanStr(typePath)) return dtFail("refstd-datatype-invalid", "invalid typePath");
    const stepsArr = readArr(rawSteps);
    if (!stepsArr) return dtFail("refstd-datatype-invalid", "steps must be an array", { typePath });
    const base = normalizeBuiltin(rawBase), meta = BUILTIN_META.get(base);
    if (!meta) return dtFail("refstd-datatype-unsupported", `unsupported datatype: ${rawBase}`, { typePath });
    const carried = CARRIED_FACETS[meta.family];
    let ws: WhiteSpaceMode = meta.whiteSpace;
    const fixed = new Map<string, string>(), patGroups: string[][] = [], nums: Record<string, number> = {};
    const effNums: Record<string, number> = meta.isInteger ? { fractionDigits: 0 } : {};
    let effLo: Bound | undefined = meta.minInclusive !== undefined ? { val: meta.minInclusive, inc: true } : undefined;
    let effHi: Bound | undefined = meta.maxInclusive !== undefined ? { val: meta.maxInclusive, inc: true } : undefined;
    let outLo: Bound | undefined, outHi: Bound | undefined, enumeration: string[] | undefined;

    for (const rawStep of stepsArr) {
      const step = snapshotStep(rawStep);
      if (!step) return dtFail("refstd-datatype-invalid", "invalid datatype step", { typePath });
      const stepPath = step.typePath ?? typePath;
      const outerDt: CanonicalDatatype = { base, facets: buildEff(ws, patGroups, effNums, effLo, effHi, enumeration) };
      const seen = new Set<string>(), stepPats = new Set<string>(), facets = step.facets ?? [];
      for (const f of facets) {
        if (!FACET_NAMES.has(f.name)) return dtFail("refstd-facet-unsupported", `unknown facet: ${f.name}`, { typePath: stepPath, facet: f.name, reason: "unknown" });
        if (!carried.has(f.name)) return dtFail("refstd-facet-unsupported", `facet ${f.name} not carried by ${base}`, { typePath: stepPath, facet: f.name, reason: "not-carried" });
        if (f.name === "pattern") {
          const tr = translatePattern(f.value, stepPath);
          if (!tr.ok) return dtFail("refstd-facet-unsupported", tr.message, { typePath: stepPath, facet: "pattern", reason: "pattern-untranslatable" });
          stepPats.add(f.value); continue;
        }
        if (seen.has(f.name)) return dtFail("refstd-facet-unsupported", `duplicate facet ${f.name}`, { typePath: stepPath, facet: f.name, reason: "inconsistent" });
        seen.add(f.name);
        if (f.name === "whiteSpace") {
          const mode = applyWhiteSpace(f.value, "collapse") as WhiteSpaceMode;
          if (mode !== "preserve" && mode !== "replace" && mode !== "collapse") return dtFail("refstd-datatype-invalid", `invalid whiteSpace: ${f.value}`, { typePath: stepPath, facet: "whiteSpace" });
          if (WS_STRENGTH[mode] < WS_STRENGTH[ws] || (fixed.get("whiteSpace") !== undefined && fixed.get("whiteSpace") !== mode)) {
            return dtFail("refstd-facet-unsupported", "whiteSpace widened", { typePath: stepPath, facet: "whiteSpace", reason: "widened" });
          }
          ws = mode; if (f.fixed) fixed.set("whiteSpace", mode);
        } else if (f.name === "length" || f.name === "minLength" || f.name === "maxLength" || f.name === "fractionDigits" || f.name === "totalDigits") {
          const val = parseNonNegInt(f.value, f.name === "totalDigits");
          if (val === null) return dtFail("refstd-datatype-invalid", `invalid ${f.name}: ${f.value}`, { typePath: stepPath, facet: f.name });
          const prev = effNums[f.name], prevF = fixed.get(f.name);
          if ((prevF !== undefined && Number(prevF) !== val) || (prev !== undefined && (f.name === "length" ? val !== prev : f.name === "minLength" ? val < prev : val > prev))) {
            return dtFail("refstd-facet-unsupported", `${f.name} widened`, { typePath: stepPath, facet: f.name, reason: "widened" });
          }
          effNums[f.name] = val; nums[f.name] = val; if (f.fixed) fixed.set(f.name, String(val));
        } else if (f.name === "minInclusive" || f.name === "minExclusive" || f.name === "maxInclusive" || f.name === "maxExclusive") {
          const isLower = f.name.startsWith("min"), other = isLower ? (f.name === "minInclusive" ? "minExclusive" : "minInclusive") : (f.name === "maxInclusive" ? "maxExclusive" : "maxInclusive");
          if (seen.has(other)) return dtFail("refstd-facet-unsupported", "two bounds on one side in step", { typePath: stepPath, facet: f.name, reason: "inconsistent" });
          const val = canonDecimal(applyWhiteSpace(f.value, "collapse"), !meta.isInteger);
          if (val === null) return dtFail("refstd-datatype-invalid", `invalid bound: ${f.value}`, { typePath: stepPath, facet: f.name });
          const b: Bound = { val, inc: f.name.endsWith("Inclusive") }, side = isLower ? "lowerBound" : "upperBound";
          if ((fixed.get(side) !== undefined && fixed.get(side) !== `${b.inc}:${b.val}`) || isWiderBound(b, isLower ? effLo : effHi, isLower)) {
            return dtFail("refstd-facet-unsupported", `${f.name} widened outer bound`, { typePath: stepPath, facet: f.name, reason: "widened" });
          }
          if (isLower) { effLo = b; outLo = b; } else { effHi = b; outHi = b; }
          if (f.fixed) fixed.set(side, `${b.inc}:${b.val}`);
        } else return dtFail("refstd-datatype-invalid", "use step.enumValues for enumeration", { typePath: stepPath, facet: "enumeration" });
      }
      const cmpLoHi = effLo && effHi ? compareDecimal(effLo.val, effHi.val) : -1;
      if ((effNums.minLength !== undefined && effNums.maxLength !== undefined && effNums.minLength > effNums.maxLength)
        || (effNums.length !== undefined && ((effNums.minLength !== undefined && effNums.length < effNums.minLength) || (effNums.maxLength !== undefined && effNums.length > effNums.maxLength)))
        || (effNums.fractionDigits !== undefined && effNums.totalDigits !== undefined && effNums.fractionDigits > effNums.totalDigits)
        || (effLo && effHi && !(cmpLoHi < 0 || (cmpLoHi === 0 && effLo.inc && effHi.inc)))) {
        return dtFail("refstd-facet-unsupported", "inconsistent effective facets", { typePath: stepPath, facet: facets[0]?.name ?? "enumeration", reason: "inconsistent" });
      }
      if (stepPats.size > 0) patGroups.push([...stepPats].sort(compareCodePoints));
      if ((meta.family === "boolean" || meta.family === "decimal") && patGroups.length > 0 && (step.enumValues !== undefined || enumeration !== undefined)) {
        return dtFail("refstd-facet-unsupported", "pattern may not match rewritten canonical value", { typePath: stepPath, facet: "pattern", reason: "pattern-rewritten" });
      }
      if (step.enumValues !== undefined) {
        if (!carried.has("enumeration")) return dtFail("refstd-facet-unsupported", `enumeration not carried by ${base}`, { typePath: stepPath, facet: "enumeration", reason: "not-carried" });
        const stepDt: CanonicalDatatype = { base, facets: buildEff(ws, patGroups, effNums, effLo, effHi, undefined) };
        const enumRes = checkEnumStep(step, base, ws, outerDt, stepDt, stepPath, canonicalEnum);
        if (!enumRes.ok) return enumRes;
        enumeration = enumRes.value;
      } else if (enumeration !== undefined) {
        const stepDt: CanonicalDatatype = { base, facets: buildEff(ws, patGroups, effNums, effLo, effHi, undefined) };
        const nextEnum = enumeration.filter((c) => (meta.family !== "string" || applyWhiteSpace(c, ws) === c) && checkEffectiveFacets(stepDt, c, c, stepPath, false).ok);
        if (nextEnum.length === 0) return dtFail("refstd-facet-unsupported", "inherited enumeration incompatible with step facets", { typePath: stepPath, facet: "enumeration", reason: "inconsistent" });
        enumeration = nextEnum;
      }
    }
    if ((meta.family === "boolean" || meta.family === "decimal") && patGroups.length > 0 && (enumeration !== undefined || hasDefaultOrFixed)) {
      return dtFail("refstd-facet-unsupported", "pattern may not match rewritten canonical value", { typePath, facet: "pattern", reason: "pattern-rewritten" });
    }
    return { ok: true, value: { base, facets: buildEff(ws, patGroups, nums, outLo, outHi, enumeration) } };
  } catch { return dtFail("refstd-datatype-invalid", "invalid datatype input"); }
}
