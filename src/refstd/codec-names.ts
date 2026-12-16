import { NamespaceBindings } from "../diagram-pivot/xml-namespaces.js";
import { XML_QNAME } from "../diagram-pivot/xml-names.js";
import { copyList, hasFields, ownFields, reject, type CodecOptions } from "./codec-types.js";
import type { DeclarationRecord } from "./record.js";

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

const recordFields = {
  type: ["content", "datatype"],
  compositor: ["model", "min", "max"],
  element: ["name", "type", "min", "max", "nillable"],
  attribute: ["name", "type", "use"],
  "enum-value": ["value"],
} satisfies Record<DeclarationRecord["kind"], readonly string[]>;

function copyRecord(record: DeclarationRecord): DeclarationRecord {
  const fields = ownFields(record);
  const { kind } = fields;
  if (typeof kind !== "string" || !Object.hasOwn(recordFields, kind)) {
    return reject("refstd-record-invalid", "Invalid declaration kind");
  }
  const required = recordFields[kind as DeclarationRecord["kind"]];
  const optional = kind === "element" || kind === "attribute" ? ["default", "fixed"] : [];
  if (!hasFields(fields, ["kind", "path", ...required], optional)) {
    return reject("refstd-record-invalid", "Unexpected declaration fields");
  }
  // The registry validates declaration values on this copy.
  return fields as unknown as DeclarationRecord;
}

function copyBinding(binding: CodecOptions["namespaces"][number]): CodecOptions["namespaces"][number] {
  const fields = ownFields(binding);
  const { uri, prefix } = fields;
  if (!hasFields(fields, ["uri", "prefix"]) || typeof uri !== "string" || typeof prefix !== "string") {
    return reject("refstd-namespace-invalid", "Invalid registry namespace binding");
  }
  return { uri, prefix };
}

export function snapshotOptions(options: CodecOptions): CodecOptions {
  const fields = ownFields(options);
  const { rootPath, canonValue } = fields;
  if (!hasFields(fields, ["records", "rootPath", "namespaces", "canonValue"], ["carried"]) ||
      typeof rootPath !== "string" || typeof canonValue !== "function") {
    return reject("refstd-codec-invalid", "Invalid codec options");
  }
  return {
    rootPath,
    canonValue: (...args) => Reflect.apply(canonValue, options, args),
    records: copyList(fields.records as CodecOptions["records"], copyRecord),
    namespaces: copyList(fields.namespaces as CodecOptions["namespaces"], copyBinding),
    carried: fields.carried === undefined ? [] : copyList(fields.carried as readonly string[], (path) => {
      if (typeof path !== "string") return reject("refstd-codec-invalid", "Invalid carried declaration path");
      return path;
    }),
  };
}
