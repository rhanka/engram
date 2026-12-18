import { deepFreeze } from "./freeze.js";
import { httpUri } from "../comment-safe.js";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export const BPMN_XML_NAMESPACE = httpUri("www.omg.org/spec/BPMN/20100524/MODEL");
export const XSI_XML_NAMESPACE = httpUri("www.w3.org/2001/XMLSchema-instance");

export const BPMN_ROOT_XMLNS: Readonly<Record<string, string>> = deepFreeze({
  "xmlns:bpmn": BPMN_XML_NAMESPACE,
  "xmlns:xsi": XSI_XML_NAMESPACE,
});

export const BPMN_DI_ROOT_XMLNS: Readonly<Record<string, string>> = deepFreeze({
  "xmlns:bpmndi": httpUri("www.omg.org/spec/BPMN/20100524/DI"),
  "xmlns:dc": httpUri("www.omg.org/spec/DD/20100524/DC"),
  "xmlns:di": httpUri("www.omg.org/spec/DD/20100524/DI"),
});

export interface NormalizeXmlTreeOptions {
  readonly extraRootXmlns?: Readonly<Record<string, string>> | undefined;
}

function setProp(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Normalizes parsed BPMN XML trees per rules NX-1..NX-4 (and optional DI root xmlns for B-L). */
export function normalizeXmlTree<T>(tree: T, options?: NormalizeXmlTreeOptions): T {
  const extra = options?.extraRootXmlns;
  const ancestors = new Set<object>();

  const stripAttrs = (
    attrs: Record<string, unknown>,
    isRoot: boolean,
    expectedXsiType: string | undefined,
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (isRoot && Object.hasOwn(BPMN_ROOT_XMLNS, k) && v === BPMN_ROOT_XMLNS[k]) continue;
      if (
        isRoot && extra && k.startsWith("xmlns:") && !Object.hasOwn(BPMN_ROOT_XMLNS, k)
        && Object.hasOwn(extra, k) && v === extra[k]
      ) {
        continue;
      }
      if (k === "xsi:type" && expectedXsiType !== undefined && v === expectedXsiType) continue;
      setProp(out, k, v);
    }
    return out;
  };

  const walk = (value: unknown, isRoot: boolean): unknown => {
    if (value === null || typeof value !== "object") return value;
    if (ancestors.has(value)) throw new Error("cyclic object in normalizeXmlTree");
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return value.map((item) => walk(item, false));
      if (!isPlainRecord(value)) return value;
      const rawType = value["$type"];
      const expectedXsiType = typeof rawType === "string" && rawType.startsWith("bpmn:") && rawType.length > 5
        ? `bpmn:t${rawType.slice(5)}`
        : undefined;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        if (k === "$attrs" && isPlainRecord(v)) {
          const nextAttrs = stripAttrs(v, isRoot, expectedXsiType);
          if (Object.keys(nextAttrs).length > 0) setProp(out, "$attrs", nextAttrs);
        } else {
          setProp(out, k, walk(v, false));
        }
      }
      return out;
    } finally {
      ancestors.delete(value);
    }
  };

  return walk(tree, true) as T;
}
