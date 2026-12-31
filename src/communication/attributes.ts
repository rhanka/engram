import type { AttributeDecl } from "../metamodel/types.js";
import { SHA256_DIGEST_RE } from "../metamodel/validate-common.js";
import { isRecord } from "../profile-validate.js";
import type { GraphEdge, GraphNode, OntologyAttributes } from "../types.js";

export const nonblank = (value: unknown): value is string => typeof value === "string" &&
  value.trim().length > 0 && !/\p{Surrogate}/u.test(value);
export const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter(nonblank) : [];
export const fields = (item: GraphNode | GraphEdge): Record<string, unknown> => isRecord(item.attributes) ? item.attributes : {};
export const edgeName = (edge: GraphEdge, relation = edge.relation) => `${edge.source} ${relation} ${edge.target}`;
export const isPhysical = (kind: unknown) => kind === "object-2d" || kind === "object-3d";
export const visibleParts = (object: Record<string, unknown>, use: Record<string, unknown>) =>
  strings(use.visibleParts ?? object.parts);

export function validLocation(value: unknown): boolean {
  if (!nonblank(value) || /[\s\p{Cc}\\]/u.test(value)) return false;
  if (value.startsWith("//")) return false;
  if (/^[^/?#]*:/.test(value) && !/^https?:\/\/[^/?#]/i.test(value)) return false;
  try {
    return new URL(value, "https://example.invalid/").pathname.split("/").some(segment => segment !== "");
  } catch {
    return false;
  }
}

export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

type Declarations = Readonly<Record<string, AttributeDecl>>;

export function attributeDeclarations(attributes?: OntologyAttributes): Declarations {
  return isRecord(attributes) ? attributes as Declarations : {};
}

export function checkAttributes(value: unknown, declarations: Declarations, nodeType: (id: string) => string | undefined): string[] {
  const errors: string[] = [];
  function record(value: unknown, declarations: Declarations, path: string) {
    if (!isRecord(value)) {
      errors.push(`${path.slice(0, -1) || "attributes"} must be a record`);
      return;
    }
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(declarations, key)) errors.push(`${path}${key} is unknown`);
    }
    for (const [key, decl] of Object.entries(declarations)) {
      const field = path + key;
      if (Object.hasOwn(value, key)) check(value[key], decl, field);
      else if (decl.required) errors.push(`${field} is required`);
    }
  }

  function check(value: unknown, decl: AttributeDecl, path: string) {
    if (decl.kind === "record") {
      record(value, decl.attributes, path + ".");
      return;
    }
    if (decl.kind === "collection" && Array.isArray(value) &&
        value.length >= (decl.minItems ?? 0) && value.length <= (decl.maxItems ?? Infinity)) {
      value.forEach((item, i) => check(item, decl.item, `${path}[${i}]`));
      if (decl.item.kind === "record" && Object.hasOwn(decl.item.attributes, "lang") && Object.hasOwn(decl.item.attributes, "text")) {
        const languages = value.filter(isRecord).map(item => item.lang).filter(nonblank);
        if (languages.length !== new Set(languages).size) errors.push(`${path} repeats a language`);
      }
      return;
    }

    let valid = false;
    let expected: string = decl.kind;
    switch (decl.kind) {
      case "collection": break;
      case "boolean": valid = typeof value === "boolean"; break;
      case "integer":
      case "number":
        valid = typeof value === "number" && Number.isFinite(value) &&
          (decl.kind === "number" || Number.isSafeInteger(value)) && value >= (decl.min ?? -Infinity) && value <= (decl.max ?? Infinity);
        break;
      case "enum": valid = typeof value === "string" && decl.values!.includes(value); break;
      case "ref":
        expected += " to " + decl.targetTypes!.join(" or ");
        valid = nonblank(value) && decl.targetTypes!.includes(nodeType(value) ?? "");
        break;
      case "digest": valid = typeof value === "string" && SHA256_DIGEST_RE.test(value); break;
      case "timestamp":
      case "string":
        if (typeof value === "string" && decl.pattern === "^\\S$|^\\S[\\s\\S]*\\S$" && value !== value.trim()) {
          errors.push(`${path} has leading or trailing whitespace`);
          return;
        }
        valid = nonblank(value) && value.length >= (decl.minLength ?? 0) && value.length <= (decl.maxLength ?? Infinity) &&
          (!decl.pattern || new RegExp(decl.pattern, "u").test(value)) &&
          (decl.kind === "string" || (
            /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(value) &&
            validDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value))
          ));
        break;
    }
    if (!valid) errors.push(`${path} must be ${expected}`);
  }

  record(value === undefined ? {} : value, declarations, "");
  return errors;
}
