import { BUILTIN_META, isCleanStr, normalizeBuiltin, readArr, readClosedObj, readNsBindings, readStrArr } from "./datatype-builtins.js";
import { formatCanonicalDatatype, parseDatatypeString } from "./datatype-format.js";
import { checkAndCanonBase, checkEffectiveFacets } from "./datatype-lexical.js";
import { resolveSteps } from "./datatype-facets.js";
import {
  canonicalObjectToSteps, dtFail,
  type CanonicalDatatype, type DatatypeOptions, type DatatypeResult, type DatatypeSpec, type DatatypeStep, type TypeNodeDef,
} from "./datatype-types.js";

export type * from "./datatype-types.js";
export { formatCanonicalDatatype };

const SPEC_KEYS = new Set(["typePath", "base", "steps", "hasDefaultOrFixed"]);
const NODE_KEYS = new Set(["path", "base", "facets", "enumValues", "nsBindings", "hasDefaultOrFixed"]);
const OPT_KEYS = new Set(["nsBindings", "typePath", "kind", "enumValues"]);

function snapshotNode(raw: unknown): TypeNodeDef | null {
  const obj = readClosedObj(raw, NODE_KEYS);
  if (!obj.ok) return null;
  const n = obj.value;
  if (!isCleanStr(n.path) || !isCleanStr(n.base)) return null;
  if (n.hasDefaultOrFixed !== undefined && typeof n.hasDefaultOrFixed !== "boolean") return null;
  return n as unknown as TypeNodeDef;
}

export function resolveDatatype(spec: DatatypeSpec): DatatypeResult<CanonicalDatatype> {
  try {
    const obj = readClosedObj(spec, SPEC_KEYS);
    if (!obj.ok) return dtFail("refstd-datatype-invalid", "invalid datatype spec");
    const s = obj.value;
    if (!isCleanStr(s.base)) return dtFail("refstd-datatype-unsupported", "datatype spec requires a base");
    if (s.typePath !== undefined && !isCleanStr(s.typePath)) return dtFail("refstd-datatype-invalid", "invalid typePath");
    if (s.hasDefaultOrFixed !== undefined && typeof s.hasDefaultOrFixed !== "boolean") return dtFail("refstd-datatype-invalid", "invalid hasDefaultOrFixed", { typePath: s.typePath });
    return resolveSteps(s.base, (s.steps === undefined ? [] : s.steps) as readonly DatatypeStep[], s.typePath, s.hasDefaultOrFixed ?? false);
  } catch { return dtFail("refstd-datatype-invalid", "invalid datatype spec"); }
}

export function resolveTypeChain(types: readonly TypeNodeDef[] | ReadonlyMap<string, TypeNodeDef>, typePath: string): DatatypeResult<CanonicalDatatype> {
  try {
    if (!isCleanStr(typePath)) return dtFail("refstd-datatype-invalid", "invalid typePath");
    type Lookup = { state: "ok"; node: TypeNodeDef } | { state: "missing" } | { state: "invalid" };
    let getNode: (path: string) => Lookup;
    if (Array.isArray(types)) {
      const arr = readArr(types);
      if (!arr) return dtFail("refstd-datatype-invalid", "invalid type definitions array", { typePath });
      const byPath = new Map<string, TypeNodeDef>();
      for (const item of arr) {
        const node = snapshotNode(item);
        if (!node || byPath.has(node.path)) return dtFail("refstd-datatype-invalid", "invalid or duplicate type node", { typePath });
        byPath.set(node.path, node);
      }
      getNode = (p) => { const n = byPath.get(p); return n ? { state: "ok", node: n } : { state: "missing" }; };
    } else if (types !== null && typeof types === "object") {
      const isNativeMap = types instanceof Map;
      if (isNativeMap) Map.prototype.has.call(types, typePath);
      else if (typeof (types as ReadonlyMap<string, TypeNodeDef>).get !== "function" || typeof (types as ReadonlyMap<string, TypeNodeDef>).has !== "function") {
        return dtFail("refstd-datatype-invalid", "types must be an array or ReadonlyMap", { typePath });
      }
      const cache = new Map<string, Lookup>();
      getNode = (p) => {
        if (cache.has(p)) return cache.get(p)!;
        const raw = isNativeMap ? Map.prototype.get.call(types, p) : (types as ReadonlyMap<string, TypeNodeDef>).get(p);
        const res: Lookup = raw === undefined ? { state: "missing" } : (() => { const n = snapshotNode(raw); return n && n.path === p ? { state: "ok", node: n } : { state: "invalid" }; })();
        cache.set(p, res);
        return res;
      };
    } else return dtFail("refstd-datatype-invalid", "types must be an array or ReadonlyMap", { typePath });

    const chain: TypeNodeDef[] = [], seen = new Set<string>();
    let curPath = typePath;
    while (true) {
      if (seen.has(curPath)) return dtFail("refstd-datatype-unsupported", `cycle in type chain at ${curPath}`, { typePath });
      seen.add(curPath);
      const found = getNode(curPath);
      if (found.state === "invalid") return dtFail("refstd-datatype-invalid", `invalid type definition: ${curPath}`, { typePath });
      if (found.state === "missing") {
        return dtFail("refstd-datatype-unsupported", chain.length === 0 ? `missing type definition: ${curPath}` : `unsupported base datatype: ${curPath}`, { typePath });
      }
      const node = found.node;
      chain.push(node);
      const normBase = normalizeBuiltin(node.base);
      if (BUILTIN_META.has(normBase)) {
        const hasDefFix = chain.some((n) => n.hasDefaultOrFixed);
        const steps: DatatypeStep[] = [...chain].reverse().map((n) => ({
          typePath: n.path,
          ...(n.facets !== undefined ? { facets: n.facets } : {}),
          ...(n.enumValues !== undefined ? { enumValues: n.enumValues } : {}),
          ...(n.nsBindings !== undefined ? { nsBindings: n.nsBindings } : {}),
        }));
        return resolveSteps(normBase, steps, typePath, hasDefFix);
      }
      curPath = node.base;
    }
  } catch { return dtFail("refstd-datatype-invalid", "invalid type chain input"); }
}

function checkValueInternal(datatype: string | CanonicalDatatype, value: string, options?: DatatypeOptions): DatatypeResult<string> {
  try {
    let typePath: string | undefined, kind: "default" | "fixed" | undefined, nsBindings: Record<string, string> | undefined, enumValues: string[] | undefined;
    if (options !== undefined) {
      const oObj = readClosedObj(options, OPT_KEYS);
      if (!oObj.ok) return dtFail("refstd-datatype-invalid", "invalid datatype options");
      const o = oObj.value;
      if (o.typePath !== undefined) { if (!isCleanStr(o.typePath)) return dtFail("refstd-datatype-invalid", "invalid typePath"); typePath = o.typePath; }
      if (o.kind !== undefined) { if (o.kind !== "default" && o.kind !== "fixed") return dtFail("refstd-datatype-invalid", "invalid kind", { typePath }); kind = o.kind; }
      if (o.nsBindings !== undefined) { const nb = readNsBindings(o.nsBindings); if (!nb) return dtFail("refstd-datatype-invalid", "invalid nsBindings", { typePath }); nsBindings = nb; }
      if (o.enumValues !== undefined) { const ev = readStrArr(o.enumValues); if (!ev) return dtFail("refstd-datatype-invalid", "invalid enumValues", { typePath }); enumValues = ev; }
    }
    const parsed = typeof datatype === "string" ? parseDatatypeString(datatype, typePath) : canonicalObjectToSteps(datatype, typePath);
    if (!parsed.ok) return parsed;
    const dtRes = resolveSteps(parsed.value.base, parsed.value.steps, typePath, false, true);
    if (!dtRes.ok) return dtRes;
    const dt = dtRes.value, meta = BUILTIN_META.get(dt.base)!;
    if (kind === "fixed" && meta.family === "datetime") return dtFail("refstd-datatype-unsupported", `fixed not supported on ${dt.base}`, { typePath });
    if ((kind === "default" || kind === "fixed") && (meta.family === "boolean" || meta.family === "decimal") && dt.facets.patternGroups?.length) {
      return dtFail("refstd-facet-unsupported", "pattern may not match rewritten default/fixed", { typePath, facet: "pattern", reason: "pattern-rewritten" });
    }
    const bc = checkAndCanonBase(dt, value, nsBindings, typePath);
    if (!bc.ok) return bc;
    const fc = checkEffectiveFacets(dt, bc.value.ws, bc.value.canon, typePath, true);
    if (!fc.ok) return fc;
    if (enumValues && !enumValues.includes(bc.value.canon)) return dtFail("refstd-lexical-invalid", "value not in enumeration", { typePath });
    return { ok: true, value: bc.value.canon };
  } catch { return dtFail("refstd-datatype-invalid", "invalid datatype input"); }
}

export function checkLexical(datatype: string | CanonicalDatatype, value: string, options?: DatatypeOptions): DatatypeResult<true> {
  const res = checkValueInternal(datatype, value, options);
  return res.ok ? { ok: true, value: true } : res;
}

export function canonValue(datatype: string | CanonicalDatatype, value: string, options?: DatatypeOptions): DatatypeResult<string> {
  return checkValueInternal(datatype, value, options);
}
