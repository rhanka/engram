import { NamespaceBindings } from "../diagram-pivot/xml-namespaces.js";
import { XML_QNAME } from "../diagram-pivot/xml-names.js";
import { reject, type CodecOptions } from "./codec-types.js";

export const XML = new NamespaceBindings().resolve("xml")!;
export const XMLNS = new URL("/2000/xmlns/", XML).href;
export const SCHEMA = new URL("/2001/XMLSchema", XML).href;
export const INSTANCE = new URL("/2001/XMLSchema-instance", XML).href;
export const NIL = "{" + INSTANCE + "}nil";

export function expandedName(name: string, uri: string | null): string {
  return "{" + (uri ?? "") + "}" + name.slice(name.indexOf(":") + 1);
}

export function splitName(name: string): { local: string; uri: string | null } {
  const end = name.lastIndexOf("}");
  const local = name.slice(end + 1);
  if (!name.startsWith("{") || end < 1 || local.includes(":") || !XML_QNAME.test(local)) {
    return reject("refstd-namespace-invalid", "Expected an expanded name");
  }
  return { local, uri: name.slice(1, end) || null };
}

export function registryPrefixes(namespaces: CodecOptions["namespaces"]): Map<string, string> {
  const bindings = new Map([[XML, "xml"]]);
  const prefixes = new Set(["xml", "xmlns"]);
  for (const { uri, prefix } of namespaces) {
    if (uri === XML && prefix === "xml") continue;
    if (typeof uri !== "string" || !uri || uri === XMLNS || bindings.has(uri) ||
        typeof prefix !== "string" || prefixes.has(prefix) || prefix.includes(":") || !XML_QNAME.test(prefix)) {
      return reject("refstd-namespace-invalid", "Invalid or duplicate registry namespace binding");
    }
    bindings.set(uri, prefix);
    prefixes.add(prefix);
  }
  if (!bindings.has(INSTANCE) && !prefixes.has("xsi")) bindings.set(INSTANCE, "xsi");
  return bindings;
}

export function prefixOf(bindings: ReadonlyMap<string, string>, uri: string): string {
  return bindings.get(uri) ?? reject("refstd-namespace-invalid", "Namespace has no registry prefix", uri);
}
