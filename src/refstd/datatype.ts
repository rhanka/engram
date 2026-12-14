import { BUILTIN_META, normalizeBuiltin } from "./datatype-builtins.js";
import { formatCanonicalDatatype, parseDatatypeString } from "./datatype-format.js";
import { checkAndCanonBase, checkEffectiveFacets } from "./datatype-lexical.js";
import { resolveSteps } from "./datatype-facets.js";
import {
  dtFail,
  type CanonicalDatatype,
  type DatatypeOptions,
  type DatatypeResult,
  type DatatypeSpec,
  type DatatypeStep,
  type TypeNodeDef,
} from "./datatype-types.js";

export type * from "./datatype-types.js";
export { formatCanonicalDatatype };

export function resolveDatatype(spec: DatatypeSpec): DatatypeResult<CanonicalDatatype> {
  if (!spec || typeof spec !== "object" || typeof spec.base !== "string") {
    return dtFail("refstd-datatype-unsupported", "datatype spec requires a base");
  }
  return resolveSteps(spec.base, spec.steps ?? [], spec.typePath, spec.hasDefaultOrFixed ?? false);
}

export function resolveTypeChain(
  types: readonly TypeNodeDef[] | ReadonlyMap<string, TypeNodeDef>,
  typePath: string,
): DatatypeResult<CanonicalDatatype> {
  const byPath = types instanceof Map ? types : new Map((types as readonly TypeNodeDef[]).map((t) => [t.path, t]));
  const chain: TypeNodeDef[] = [];
  const seen = new Set<string>();
  let curPath = typePath;
  while (true) {
    if (seen.has(curPath)) return dtFail("refstd-datatype-unsupported", `cycle in type chain at ${curPath}`, { typePath });
    seen.add(curPath);
    const node = byPath.get(curPath);
    if (!node) return dtFail("refstd-datatype-unsupported", `missing type definition: ${curPath}`, { typePath });
    chain.push(node);
    const normBase = normalizeBuiltin(node.base);
    if (BUILTIN_META.has(normBase)) {
      const hasDefFix = chain.some((n) => n.hasDefaultOrFixed);
      const steps: DatatypeStep[] = [...chain].reverse().map((n) => ({
        typePath: n.path,
        ...(n.facets ? { facets: n.facets } : {}),
        ...(n.enumValues ? { enumValues: n.enumValues } : {}),
        ...(n.nsBindings ? { nsBindings: n.nsBindings } : {}),
      }));
      return resolveSteps(normBase, steps, typePath, hasDefFix);
    }
    if (!byPath.has(node.base)) {
      return dtFail("refstd-datatype-unsupported", `unsupported base datatype: ${node.base}`, { typePath });
    }
    curPath = node.base;
  }
}

function coerceDatatype(datatype: string | CanonicalDatatype, typePath?: string): DatatypeResult<CanonicalDatatype> {
  if (typeof datatype === "string") {
    const parsed = parseDatatypeString(datatype);
    if (!parsed) return dtFail("refstd-datatype-unsupported", `unsupported datatype: ${datatype}`, { typePath });
    return resolveSteps(parsed.base, parsed.steps, typePath);
  }
  if (!datatype || typeof datatype !== "object" || typeof datatype.base !== "string" || !datatype.facets) {
    return dtFail("refstd-datatype-unsupported", "invalid canonical datatype", { typePath });
  }
  return BUILTIN_META.has(datatype.base)
    ? { ok: true, value: datatype }
    : dtFail("refstd-datatype-unsupported", `unsupported datatype: ${datatype.base}`, { typePath });
}

function checkValueInternal(
  datatype: string | CanonicalDatatype,
  value: string,
  options?: DatatypeOptions,
): DatatypeResult<string> {
  const dtRes = coerceDatatype(datatype, options?.typePath);
  if (!dtRes.ok) return dtRes;
  const dt = dtRes.value;
  const meta = BUILTIN_META.get(dt.base)!;
  if (options?.kind === "fixed" && meta.family === "datetime") {
    return dtFail("refstd-datatype-unsupported", `fixed not supported on ${dt.base}`, { typePath: options.typePath });
  }
  if ((options?.kind === "default" || options?.kind === "fixed") && (meta.family === "boolean" || meta.family === "decimal") && dt.facets.patternGroups?.length) {
    return dtFail("refstd-facet-unsupported", "pattern may not match rewritten default/fixed", { typePath: options.typePath, facet: "pattern", reason: "pattern-rewritten" });
  }
  const bc = checkAndCanonBase(dt, value, options?.nsBindings, options?.typePath);
  if (!bc.ok) return bc;
  const fc = checkEffectiveFacets(dt, bc.value.ws, bc.value.canon, options?.typePath, true);
  if (!fc.ok) return fc;
  if (options?.enumValues && !options.enumValues.includes(bc.value.canon)) {
    return dtFail("refstd-lexical-invalid", "value not in enumeration", { typePath: options.typePath });
  }
  return { ok: true, value: bc.value.canon };
}

export function checkLexical(datatype: string | CanonicalDatatype, value: string, options?: DatatypeOptions): DatatypeResult<true> {
  const res = checkValueInternal(datatype, value, options);
  return res.ok ? { ok: true, value: true } : res;
}

export function canonValue(datatype: string | CanonicalDatatype, value: string, options?: DatatypeOptions): DatatypeResult<string> {
  return checkValueInternal(datatype, value, options);
}
