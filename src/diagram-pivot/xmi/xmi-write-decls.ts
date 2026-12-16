// ERD classifier details for the XMI 2.5.1 writer (lot M5b, split from
// xmi-write-model.ts per plan section 0): datatype declarations keyed by the
// projection's datatypeRef so a binding keeps the tool identifier (the name
// alone is only the fallback), enumeration declarations with their ordered
// owned literals, and generalization children.
import { isRecord } from "../check-internal.js";
import type { PivotElement } from "../contract-fields.js";
import type { XmlElement } from "../xml-read.js";
import { deriveSourceId } from "../sparx-ids.js";
import { at, kid, strOf, xat } from "./xmi-write-helpers.js";

const DIALECT = "xmi-2.5.1" as const;
export const ERD_ENUMERATION_TYPE = "enumeration" as const;
export const ENUMERATION_ATTRS: ReadonlySet<string> = new Set(["literals"]);
export const GENERALIZATION_ATTRS: ReadonlySet<string> = new Set(["generalizations"]);
export interface XmiDeclContext { readonly guid: (key: string) => string; readonly sourceIds: Set<string> }
type DiagFn = (path: string, message: string) => void;
export const attrsOfElement = (el: PivotElement): Record<string, unknown> => (isRecord(el.attributes) ? el.attributes : {});

function entriesOf(value: unknown, path: string, diag: DiagFn): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) { diag(path, "is an array of entries"); return []; }
  return value.filter((one): one is Record<string, unknown> => { if (isRecord(one)) return true; diag(path, "entries are objects"); return false; });
}
function keyOf(value: unknown, path: string, diag: DiagFn): string | undefined {
  const text = strOf(value)?.trim();
  if (text === undefined || text === "") { diag(path, "is a non-blank pivot key"); return undefined; }
  return text;
}

/** Ordered enumeration literals: one ownedLiteral per projected literal, its
 * identifier bound through the literal's pivot key. */
export function literalKids(ctx: XmiDeclContext, element: PivotElement, path: string, diag: DiagFn): XmlElement[] {
  const out: XmlElement[] = [];
  entriesOf(attrsOfElement(element).literals, `${path}.attributes.literals`, diag).forEach((literal, i) => {
    const id = keyOf(literal.id, `${path}.attributes.literals[${i}].id`, diag), name = strOf(literal.name);
    if (id === undefined) return;
    if (name === undefined) { diag(`${path}.attributes.literals[${i}].name`, "literal name is a string"); return; }
    out.push(kid("ownedLiteral", [xat("type", "uml:EnumerationLiteral"), xat("id", ctx.guid(id)), at("name", name)]));
  });
  return out;
}

/** Ordered generalizations: one generalization per projected supertype, both
 * identifiers resolved through pivot keys, so a bound pair keeps its GUIDs. */
export function generalizationKids(ctx: XmiDeclContext, element: PivotElement, path: string, known: ReadonlySet<string>, diag: DiagFn): XmlElement[] {
  const out: XmlElement[] = [];
  entriesOf(attrsOfElement(element).generalizations, `${path}.attributes.generalizations`, diag).forEach((item, i) => {
    const id = keyOf(item.id, `${path}.attributes.generalizations[${i}].id`, diag), general = keyOf(item.general, `${path}.attributes.generalizations[${i}].general`, diag);
    if (id === undefined || general === undefined) return;
    if (!known.has(general)) { diag(`${path}.attributes.generalizations[${i}].general`, "generalization names no exported element"); return; }
    out.push(kid("generalization", [xat("type", "uml:Generalization"), xat("id", ctx.guid(id)), at("general", ctx.guid(general))]));
  });
  return out;
}

export interface XmiDatatypeDeclarations {
  readonly idOf: (name: string, ref: string | undefined) => string;
  readonly decls: () => XmlElement[];
}
/** One uml:DataType per referenced datatype, in first-reference order; an
 * identifier already emitted as an element (an enumeration declaration) is
 * never redeclared. */
export function datatypeDeclarations(ctx: XmiDeclContext, declared: ReadonlySet<string>): XmiDatatypeDeclarations {
  const names = new Map<string, string>();
  const idOf = (name: string, ref: string | undefined): string => {
    const id = ref !== undefined && ref.trim() !== "" ? ctx.guid(ref.trim()) : deriveSourceId(DIALECT, ["datatype", name]);
    if (!declared.has(id) && !names.has(id)) names.set(id, name);
    ctx.sourceIds.add(id);
    return id;
  };
  return { idOf, decls: () => [...names].map(([id, name]) => kid("packagedElement", [xat("type", "uml:DataType"), xat("id", id), at("name", name)])) };
}
