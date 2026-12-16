import { compareCodePoints } from "./record-path.js";
import { isCleanStr, readArr, readClosedObj, readStrArr } from "./datatype-builtins.js";
import { resolveSteps } from "./datatype-facets.js";
import { canonicalObjectToSteps, dtFail, type CanonicalDatatype, type DatatypeResult, type DatatypeStep, type FacetDecl } from "./datatype-types.js";

function escapeDt(value: string): string {
  return value.replace(/[\\|=,;\t\r\n]/g, (c) =>
    c === "\t" ? "\\t" : c === "\r" ? "\\r" : c === "\n" ? "\\n" : `\\${c}`,
  );
}

function unescapeDt(value: string): string | null {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (ch !== "\\") { out += ch; continue; }
    if (i + 1 >= value.length) return null;
    const next = value[++i]!;
    if (next === "t") out += "\t";
    else if (next === "r") out += "\r";
    else if (next === "n") out += "\n";
    else if (next === "\\" || next === "|" || next === "=" || next === "," || next === ";") out += next;
    else return null;
  }
  return out;
}

function splitUnescaped(input: string, sep: string): string[] | null {
  const parts: string[] = [];
  let cur = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === "\\") {
      if (i + 1 >= input.length) return null;
      cur += ch + input[++i]!;
    } else if (ch === sep) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

function indexOfUnescapedEq(part: string): number {
  for (let i = 0; i < part.length; i++) {
    if (part[i] === "\\") { i++; continue; }
    if (part[i] === "=") return i;
  }
  return -1;
}

function unescapeList(parts: string[]): string[] | null {
  const out: string[] = [];
  for (const p of parts) {
    const u = unescapeDt(p);
    if (u === null) return null;
    out.push(u);
  }
  return out;
}

export function formatCanonicalDatatype(dt: CanonicalDatatype): string {
  try {
    const dObj = readClosedObj(dt);
    if (!dObj.ok || !isCleanStr(dObj.value.base)) return "";
    const fObj = readClosedObj(dObj.value.facets);
    if (!fObj.ok) return "";
    const snap = { base: dObj.value.base, facets: fObj.value } as unknown as CanonicalDatatype;
    const gate = canonicalObjectToSteps(snap);
    if (!gate.ok || !resolveSteps(gate.value.base, gate.value.steps, undefined, false, true).ok) return "";
    const f = snap.facets;
    const entries: Array<[string, string]> = [["whiteSpace", f.whiteSpace]];
    if (f.enumeration !== undefined) {
      const enumArr = readStrArr(f.enumeration);
      if (!enumArr) return "";
      entries.push(["enumeration", enumArr.map(escapeDt).join(",")]);
    }
    if (f.fractionDigits !== undefined) entries.push(["fractionDigits", String(f.fractionDigits)]);
    if (f.length !== undefined) entries.push(["length", String(f.length)]);
    if (f.maxExclusive !== undefined) entries.push(["maxExclusive", f.maxExclusive]);
    if (f.maxInclusive !== undefined) entries.push(["maxInclusive", f.maxInclusive]);
    if (f.maxLength !== undefined) entries.push(["maxLength", String(f.maxLength)]);
    if (f.minExclusive !== undefined) entries.push(["minExclusive", f.minExclusive]);
    if (f.minInclusive !== undefined) entries.push(["minInclusive", f.minInclusive]);
    if (f.minLength !== undefined) entries.push(["minLength", String(f.minLength)]);
    if (f.patternGroups !== undefined) {
      const groups = readArr(f.patternGroups)?.map((g) => readStrArr(g));
      if (!groups || groups.length === 0 || groups.some((g) => g === null)) return "";
      entries.push(["pattern", (groups as string[][]).map((g) => g.map(escapeDt).join(",")).join(";")]);
    }
    if (f.totalDigits !== undefined) entries.push(["totalDigits", String(f.totalDigits)]);
    entries.sort((a, b) => compareCodePoints(a[0], b[0]));
    return [dObj.value.base, ...entries.map(([k, v]) => `${k}=${v}`)].join("|");
  } catch {
    return "";
  }
}

export function parseDatatypeString(raw: string, typePath?: string): DatatypeResult<{ base: string; steps: DatatypeStep[] }> {
  if (!isCleanStr(raw)) return dtFail("refstd-datatype-invalid", "invalid datatype string", { typePath });
  const parts = splitUnescaped(raw, "|");
  if (!parts) return dtFail("refstd-datatype-invalid", "invalid escape in datatype string", { typePath });
  const base = unescapeDt(parts[0] ?? "");
  if (!base) return dtFail("refstd-datatype-invalid", "invalid datatype base", { typePath });
  if (parts.length === 1) return { ok: true, value: { base, steps: [] } };
  const facets: FacetDecl[] = [], seenKeys = new Set<string>(), extraPatSteps: DatatypeStep[] = [];
  let enumValues: string[] | undefined;
  for (const part of parts.slice(1)) {
    const eqIdx = indexOfUnescapedEq(part);
    if (eqIdx <= 0) return dtFail("refstd-datatype-invalid", "malformed facet entry", { typePath });
    const name = unescapeDt(part.slice(0, eqIdx));
    if (!name) return dtFail("refstd-datatype-invalid", "invalid escape in facet name", { typePath });
    if (seenKeys.has(name)) {
      return dtFail("refstd-facet-unsupported", `duplicate facet ${name}`, { typePath, facet: name, reason: "inconsistent" });
    }
    seenKeys.add(name);
    const valRaw = part.slice(eqIdx + 1);
    if (name === "enumeration") {
      const rawVals = splitUnescaped(valRaw, ",");
      const unesc = rawVals ? unescapeList(rawVals) : null;
      if (!unesc) return dtFail("refstd-datatype-invalid", "invalid escape in enumeration", { typePath, facet: "enumeration" });
      enumValues = unesc;
    } else if (name === "pattern") {
      const rawGroups = splitUnescaped(valRaw, ";");
      if (!rawGroups) return dtFail("refstd-datatype-invalid", "invalid escape in pattern", { typePath, facet: "pattern" });
      const groups: string[][] = [];
      for (const g of rawGroups) {
        const rawPats = splitUnescaped(g, ",");
        const unesc = rawPats ? unescapeList(rawPats) : null;
        if (!unesc) return dtFail("refstd-datatype-invalid", "invalid escape in pattern", { typePath, facet: "pattern" });
        groups.push(unesc);
      }
      for (const p of groups[0] ?? []) facets.push({ name: "pattern", value: p });
      for (const g of groups.slice(1)) extraPatSteps.push({ facets: g.map((p) => ({ name: "pattern", value: p })) });
    } else {
      const val = unescapeDt(valRaw);
      if (val === null) return dtFail("refstd-datatype-invalid", `invalid escape in ${name}`, { typePath, facet: name });
      facets.push({ name, value: val });
    }
  }
  const steps: DatatypeStep[] = [{ facets }, ...extraPatSteps];
  if (enumValues !== undefined) steps[steps.length - 1] = { ...steps[steps.length - 1]!, enumValues };
  return { ok: true, value: { base, steps } };
}
