import { compareCodePoints } from "./record-path.js";
import type { CanonicalDatatype, DatatypeStep, FacetDecl } from "./datatype-types.js";

function escapeDt(value: string): string {
  return value.replace(/[\\|=,;\t\r\n]/g, (c) =>
    c === "\t" ? "\\t" : c === "\r" ? "\\r" : c === "\n" ? "\\n" : `\\${c}`,
  );
}

function unescapeDt(value: string): string {
  return value.replace(/\\(.)/g, (_, ch: string) =>
    ch === "t" ? "\t" : ch === "r" ? "\r" : ch === "n" ? "\n" : ch,
  );
}

function splitUnescaped(input: string, sep: string): string[] {
  const parts: string[] = [];
  let cur = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === "\\" && i + 1 < input.length) {
      cur += ch + input[i + 1]!;
      i++;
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

export function formatCanonicalDatatype(dt: CanonicalDatatype): string {
  const f = dt.facets;
  const entries: Array<[string, string]> = [["whiteSpace", f.whiteSpace]];
  if (f.enumeration) entries.push(["enumeration", f.enumeration.map(escapeDt).join(",")]);
  if (f.fractionDigits !== undefined) entries.push(["fractionDigits", String(f.fractionDigits)]);
  if (f.length !== undefined) entries.push(["length", String(f.length)]);
  if (f.maxExclusive !== undefined) entries.push(["maxExclusive", f.maxExclusive]);
  if (f.maxInclusive !== undefined) entries.push(["maxInclusive", f.maxInclusive]);
  if (f.maxLength !== undefined) entries.push(["maxLength", String(f.maxLength)]);
  if (f.minExclusive !== undefined) entries.push(["minExclusive", f.minExclusive]);
  if (f.minInclusive !== undefined) entries.push(["minInclusive", f.minInclusive]);
  if (f.minLength !== undefined) entries.push(["minLength", String(f.minLength)]);
  if (f.patternGroups && f.patternGroups.length > 0) {
    entries.push(["pattern", f.patternGroups.map((g) => g.map(escapeDt).join(",")).join(";")]);
  }
  if (f.totalDigits !== undefined) entries.push(["totalDigits", String(f.totalDigits)]);
  entries.sort((a, b) => compareCodePoints(a[0], b[0]));
  return [dt.base, ...entries.map(([k, v]) => `${k}=${v}`)].join("|");
}

export function parseDatatypeString(raw: string): { base: string; steps: DatatypeStep[] } | null {
  const parts = splitUnescaped(raw, "|");
  const base = unescapeDt(parts[0] ?? "");
  if (!base) return null;
  if (parts.length === 1) return { base, steps: [] };
  const facets: FacetDecl[] = [];
  let enumValues: string[] | undefined;
  const extraPatSteps: DatatypeStep[] = [];
  for (const part of parts.slice(1)) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) return null;
    const name = unescapeDt(part.slice(0, eqIdx));
    const valRaw = part.slice(eqIdx + 1);
    if (name === "enumeration") {
      enumValues = splitUnescaped(valRaw, ",").map(unescapeDt);
    } else if (name === "pattern") {
      const groups = splitUnescaped(valRaw, ";").map((g) => splitUnescaped(g, ",").map(unescapeDt));
      for (const p of groups[0] ?? []) facets.push({ name: "pattern", value: p });
      for (const g of groups.slice(1)) extraPatSteps.push({ facets: g.map((p) => ({ name: "pattern", value: p })) });
    } else {
      facets.push({ name, value: unescapeDt(valRaw) });
    }
  }
  const firstStep: DatatypeStep = { facets, ...(enumValues !== undefined ? { enumValues } : {}) };
  return { base, steps: [firstStep, ...extraPatSteps] };
}
