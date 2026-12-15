import type { XmlElement } from "../diagram-pivot/xml-read.js";
import type { ContentModel } from "./grammar.js";
import { expandedName, INSTANCE, NIL, SCHEMA, splitName, XMLNS } from "./codec-names.js";
import { callbackValue, reject, type CodecOptions, type MessageAttribute, type MessageValue } from "./codec-types.js";
import { compareCodePoints } from "./record.js";

export type Bindings = Readonly<Record<string, string>>;
type ValueType = Pick<ContentModel, "typePath" | "datatype" | "enumValues">;

export function scope(element: XmlElement, inherited: Bindings): Bindings {
  let local: Record<string, string> | undefined;
  for (const attr of element.attributes) {
    if (attr.namespaceURI !== XMLNS) continue;
    local ??= Object.assign(Object.create(null) as Record<string, string>, inherited);
    const prefix = attr.name === "xmlns" ? "" : attr.name.slice(6);
    if (attr.value) local[prefix] = attr.value;
    else delete local[prefix];
  }
  return local ?? inherited;
}

export function readValue(
  raw: string, model: ValueType, bindings: Bindings, fixed: string | null | undefined, options: CodecOptions,
): MessageValue {
  const value = callbackValue(options.canonValue(model.datatype, raw, {
    typePath: model.typePath,
    nsBindings: Object.assign(Object.create(null), bindings),
    ...(model.enumValues.length ? { enumValues: [...model.enumValues] } : {}),
  }));
  if (fixed != null && value !== fixed) reject("refstd-lexical-invalid", "Value differs from fixed value", model.typePath);
  const base = model.datatype.split("|", 1)[0];
  if (base !== "QName" && base !== "{" + SCHEMA + "}QName") return raw;
  splitName(value);
  return { qname: value };
}

export function readAttributes(
  element: XmlElement,
  model: ContentModel,
  declaration: { readonly path: string; readonly nillable: boolean; readonly fixed?: string | null },
  type: (path: string) => ContentModel,
  bindings: Bindings,
  options: CodecOptions,
): { attributes: MessageAttribute[]; nilled: boolean } {
  const declared = new Map(model.attributes.map((attr) => [attr.name, attr]));
  const attributes: MessageAttribute[] = [];
  let nilled = false;
  for (const attr of element.attributes) {
    if (attr.namespaceURI === XMLNS) continue;
    const name = expandedName(attr.name, attr.namespaceURI);
    if (name === "{" + INSTANCE + "}schemaLocation" || name === "{" + INSTANCE + "}noNamespaceSchemaLocation") continue;
    if (name === NIL) {
      const value = /^[\t\n\r ]*(true|false|1|0)[\t\n\r ]*$/.exec(attr.value)?.[1];
      if (!declaration.nillable || value === undefined) {
        reject("refstd-attribute-invalid", "Invalid nil attribute", declaration.path);
      }
      nilled = value === "true" || value === "1";
      if (nilled && declaration.fixed != null) reject("refstd-content-invalid", "Fixed element cannot be nilled", declaration.path);
      attributes.push({ name, value: attr.value });
      continue;
    }
    const rule = declared.get(name);
    if (!rule || rule.use === "prohibited" || attr.namespaceURI === INSTANCE) {
      reject("refstd-attribute-invalid", "Unknown or prohibited attribute", name);
    }
    const valueType = type(rule.type);
    if (valueType.content !== "simple") reject("refstd-grammar-invalid", "Attribute requires a simple type", rule.path);
    attributes.push({ name, value: readValue(attr.value, valueType, bindings, rule.fixed, options) });
    declared.delete(name);
  }
  for (const attr of declared.values()) {
    if (attr.use === "required") reject("refstd-attribute-invalid", "Missing required attribute", attr.path);
  }
  return { attributes: attributes.sort((a, b) => compareCodePoints(a.name, b.name)), nilled };
}
