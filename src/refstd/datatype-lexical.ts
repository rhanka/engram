import { matchesPatternGroups } from "./pattern.js";
import { BUILTIN_META, applyWhiteSpace, canonDecimal, compareDecimal, decimalDigitStats, isCleanStr } from "./datatype-builtins.js";
import { dtFail, type CanonicalDatatype, type DatatypeResult, type WhiteSpaceMode } from "./datatype-types.js";

const NC_START = "A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
const NAME_BODY = `${NC_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
const RE_NCNAME = new RegExp(`^[${NC_START}][${NAME_BODY}]*$`, "u");
const RE_NAME = new RegExp(`^[:${NC_START}][:${NAME_BODY}]*$`, "u");
const RE_NMTOKEN = new RegExp(`^[:${NAME_BODY}]+$`, "u");
const RE_LANG = /^[a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*$/u;

function validDate(yS: string, mS: string, dS: string): boolean {
  const y = Number(yS), m = Number(mS), d = Number(dS), yAbs = yS.replace(/^-/, "");
  if (y === 0 || m < 1 || m > 12 || d < 1 || (yAbs.length > 4 && yAbs.startsWith("0"))) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}

function validTz(tz: string | undefined): boolean {
  if (!tz || tz === "Z") return true;
  const m = /^[+-](\d{2}):(\d{2})$/.exec(tz);
  if (!m) return false;
  const hh = Number(m[1]), mm = Number(m[2]);
  return hh <= 13 ? mm <= 59 : hh === 14 && mm === 0;
}

function validTime(hS: string, mS: string, sS: string, fS: string | undefined): boolean {
  const hh = Number(hS), mm = Number(mS), ss = Number(sS);
  if (hh === 24) return mm === 0 && ss === 0 && (!fS || /^0+$/.test(fS));
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59;
}

function checkDateTimeLex(base: string, v: string): boolean {
  if (base === "date") {
    const m = /^(-?\d{4,})-(\d{2})-(\d{2})(Z|[+-]\d{2}:\d{2})?$/.exec(v);
    return !!m && validDate(m[1]!, m[2]!, m[3]!) && validTz(m[4]);
  }
  if (base === "time") {
    const m = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(v);
    return !!m && validTime(m[1]!, m[2]!, m[3]!, m[4]) && validTz(m[5]);
  }
  const m = /^(-?\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(v);
  return !!m && validDate(m[1]!, m[2]!, m[3]!) && validTime(m[4]!, m[5]!, m[6]!, m[7]) && validTz(m[8]);
}

function checkBaseString(base: string, v: string): boolean {
  if (base === "language") return RE_LANG.test(v);
  if (base === "NMTOKEN") return RE_NMTOKEN.test(v);
  if (base === "Name") return RE_NAME.test(v);
  if (base === "NCName") return RE_NCNAME.test(v);
  if (base === "anyURI") return !/\s/.test(v) && !/%(?![0-9A-Fa-f]{2})/.test(v);
  return true;
}

export function checkAndCanonBase(dt: CanonicalDatatype, rawValue: string, nsBindings?: Readonly<Record<string, string>>, typePath?: string): DatatypeResult<{ ws: string; canon: string }> {
  if (!isCleanStr(rawValue)) return dtFail("refstd-lexical-invalid", "value must be a valid string", { typePath });
  const meta = BUILTIN_META.get(dt.base);
  if (!meta) return dtFail("refstd-datatype-unsupported", `unsupported datatype: ${dt.base}`, { typePath });
  const ws = applyWhiteSpace(rawValue, dt.facets.whiteSpace);
  if (meta.family === "string") {
    return checkBaseString(dt.base, ws) ? { ok: true, value: { ws, canon: ws } } : dtFail("refstd-lexical-invalid", `invalid ${dt.base} value`, { typePath });
  }
  if (meta.family === "boolean") {
    if (ws !== "true" && ws !== "false" && ws !== "1" && ws !== "0") return dtFail("refstd-lexical-invalid", "invalid boolean value", { typePath });
    return { ok: true, value: { ws, canon: ws === "true" || ws === "1" ? "true" : "false" } };
  }
  if (meta.family === "decimal") {
    const canon = canonDecimal(ws, !meta.isInteger);
    if (canon === null) return dtFail("refstd-lexical-invalid", `invalid ${dt.base} value`, { typePath });
    if ((meta.minInclusive !== undefined && compareDecimal(canon, meta.minInclusive) < 0)
      || (meta.maxInclusive !== undefined && compareDecimal(canon, meta.maxInclusive) > 0)) {
      return dtFail("refstd-lexical-invalid", `value outside ${dt.base} range`, { typePath });
    }
    return { ok: true, value: { ws, canon } };
  }
  if (meta.family === "qname") {
    const idx = ws.indexOf(":");
    if (idx < 0) {
      const defNs = nsBindings && Object.prototype.hasOwnProperty.call(nsBindings, "") ? nsBindings[""] ?? "" : "";
      return RE_NCNAME.test(ws) ? { ok: true, value: { ws, canon: `{${defNs}}${ws}` } } : dtFail("refstd-lexical-invalid", "invalid QName", { typePath });
    }
    const prefix = ws.slice(0, idx), local = ws.slice(idx + 1);
    if (!RE_NCNAME.test(prefix) || !RE_NCNAME.test(local)) return dtFail("refstd-lexical-invalid", "invalid QName", { typePath });
    const ns = nsBindings && Object.prototype.hasOwnProperty.call(nsBindings, prefix) ? nsBindings[prefix] : undefined;
    if (ns === undefined) return dtFail("refstd-datatype-unsupported", `unbound QName prefix: ${prefix}`, { typePath });
    return { ok: true, value: { ws, canon: `{${ns}}${local}` } };
  }
  return checkDateTimeLex(dt.base, ws) ? { ok: true, value: { ws, canon: ws } } : dtFail("refstd-lexical-invalid", `invalid ${dt.base} value`, { typePath });
}

export function checkCanonEnumValue(base: string, ws: WhiteSpaceMode, rawValue: string, typePath?: string): DatatypeResult<{ ws: string; canon: string }> {
  if (!isCleanStr(rawValue)) return dtFail("refstd-lexical-invalid", "value must be a valid string", { typePath });
  const meta = BUILTIN_META.get(base);
  if (!meta) return dtFail("refstd-datatype-unsupported", `unsupported datatype: ${base}`, { typePath });
  if (meta.family === "string") {
    return applyWhiteSpace(rawValue, ws) === rawValue && checkBaseString(base, rawValue)
      ? { ok: true, value: { ws: rawValue, canon: rawValue } }
      : dtFail("refstd-lexical-invalid", `invalid canonical ${base} value`, { typePath });
  }
  if (meta.family === "decimal") {
    if (canonDecimal(rawValue, !meta.isInteger) !== rawValue) return dtFail("refstd-lexical-invalid", `invalid canonical ${base} value`, { typePath });
    if ((meta.minInclusive !== undefined && compareDecimal(rawValue, meta.minInclusive) < 0) || (meta.maxInclusive !== undefined && compareDecimal(rawValue, meta.maxInclusive) > 0)) {
      return dtFail("refstd-facet-unsupported", `value outside ${base} range`, { typePath, facet: "enumeration", reason: "widened" });
    }
    return { ok: true, value: { ws: rawValue, canon: rawValue } };
  }
  if (meta.family === "qname") {
    const close = rawValue.startsWith("{") ? rawValue.indexOf("}") : -1;
    if (close < 1) return dtFail("refstd-lexical-invalid", "invalid canonical QName", { typePath });
    const ns = rawValue.slice(1, close), local = rawValue.slice(close + 1);
    return !ns.includes("{") && RE_NCNAME.test(local) ? { ok: true, value: { ws: rawValue, canon: rawValue } } : dtFail("refstd-lexical-invalid", "invalid canonical QName", { typePath });
  }
  return dtFail("refstd-lexical-invalid", `unsupported canonical enumeration on ${base}`, { typePath });
}

export function checkEffectiveFacets(dt: CanonicalDatatype, ws: string, canon: string, typePath?: string, checkEnum = true): DatatypeResult<true> {
  const f = dt.facets, meta = BUILTIN_META.get(dt.base)!;
  if (f.patternGroups && f.patternGroups.length > 0) {
    const patRes = matchesPatternGroups(f.patternGroups, ws, typePath);
    if (!patRes.ok) return patRes;
    if (!patRes.value) return dtFail("refstd-lexical-invalid", "value does not match pattern", { typePath });
  }
  if (meta.family === "string") {
    const cpLen = [...ws].length;
    if ((f.length !== undefined && cpLen !== f.length) || (f.minLength !== undefined && cpLen < f.minLength) || (f.maxLength !== undefined && cpLen > f.maxLength)) {
      return dtFail("refstd-lexical-invalid", "string length facet failed", { typePath });
    }
  } else if (meta.family === "decimal") {
    const stats = decimalDigitStats(canon);
    if ((f.totalDigits !== undefined && stats.totalDigits > f.totalDigits) || (f.fractionDigits !== undefined && stats.fractionDigits > f.fractionDigits)
      || (f.minInclusive !== undefined && compareDecimal(canon, f.minInclusive) < 0) || (f.minExclusive !== undefined && compareDecimal(canon, f.minExclusive) <= 0)
      || (f.maxInclusive !== undefined && compareDecimal(canon, f.maxInclusive) > 0) || (f.maxExclusive !== undefined && compareDecimal(canon, f.maxExclusive) >= 0)) {
      return dtFail("refstd-lexical-invalid", "decimal facet failed", { typePath });
    }
  }
  if (checkEnum && f.enumeration !== undefined && !f.enumeration.includes(canon)) {
    return dtFail("refstd-lexical-invalid", "value not in enumeration", { typePath });
  }
  return { ok: true, value: true };
}
