// Datatype policy of lot N5b: which bases are inside the subset, how a chain of
// restrictions folds to one canonical `datatype`, and the body of a simple type.
// A base the subset does not carry is refused by name, never approximated.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import { xsdFail, type XsdResult } from "./xsd-load.js";
import { attr, childLocal, ctxOf, onlyChildren, qnameOf, refKey, vocabChildren, type Ctx } from "./xsd-index.js";
import type { FlatBody } from "./xsd-flat.js";
import { compareCodePoints } from "./record.js";

export interface Facet {
  readonly name: string;
  readonly value: string;
}

/** A restriction chain folded: the first built-in reached, its effective facets
 * (innermost wins), and the enumeration values its innermost step declares. */
export interface Chain {
  readonly base: string;
  readonly facets: ReadonlyMap<string, string>;
  readonly enums: readonly string[];
}

const BUILTINS = new Set([
  "string", "normalizedString", "token", "language", "NMTOKEN", "Name", "NCName", "anyURI",
  "boolean", "decimal", "integer", "nonPositiveInteger", "negativeInteger", "nonNegativeInteger",
  "positiveInteger", "long", "int", "short", "byte", "unsignedLong", "unsignedInt",
  "unsignedShort", "unsignedByte", "QName", "date", "time", "dateTime",
]);

const REFUSED = new Set([
  "float", "double", "duration", "gYear", "gYearMonth", "gMonth", "gMonthDay", "gDay", "hexBinary",
  "base64Binary", "NOTATION", "ID", "IDREF", "IDREFS", "ENTITY", "ENTITIES", "anySimpleType", "anyType",
]);

export const FACET_NAMES = new Set([
  "length", "minLength", "maxLength", "pattern", "enumeration", "whiteSpace", "minInclusive",
  "maxInclusive", "minExclusive", "maxExclusive", "totalDigits", "fractionDigits",
]);

/** The `type` field of a record: an owner path, or a built-in name. */
export function typeOf(ref: string, ctx: Ctx): XsdResult<string> {
  const qname = qnameOf(ctx.namespace, ref);
  if (ctx.index.types.has(qname)) return { ok: true, value: `T${qname}` };
  if (BUILTINS.has(ref)) return { ok: true, value: ref };
  if (REFUSED.has(ref)) return xsdFail("refstd-datatype-unsupported", `datatype is outside the subset: ${ref}`, ref);
  return xsdFail("refstd-xsd-unresolved-ref", `type not found: ${ref}`, ref);
}

/** One facet of a restriction step, in document order. */
export function facetList(elements: readonly XmlElement[]): XsdResult<readonly Facet[]> {
  const facets: Facet[] = [];
  for (const child of elements) {
    const name = childLocal(child);
    if (!FACET_NAMES.has(name)) return xsdFail("refstd-xsd-unsupported", `facet is outside the subset: ${name}`, name);
    const value = attr(child, "value");
    if (value === null) return xsdFail("refstd-xsd-invalid", `facet without a value: ${name}`, name);
    facets.push({ name, value });
  }
  return { ok: true, value: facets };
}

export function writeDatatype(base: string, facets: ReadonlyMap<string, string>): string {
  if (facets.size === 0) return base;
  const parts = [...facets.entries()].map(([name, value]) => `${name}=${value}`).sort(compareCodePoints);
  return `${base}|${parts.join("&")}`;
}

/** The chain below a reference, with the referring step's own facets applied. */
export function chainFrom(ref: string, own: readonly Facet[], ctx: Ctx, stack: readonly string[]): XsdResult<Chain> {
  const qname = qnameOf(ctx.namespace, ref);
  const declaration = ctx.index.types.get(qname);
  let outer: Chain;
  if (declaration === undefined) {
    if (BUILTINS.has(ref)) outer = { base: ref, facets: new Map(), enums: [] };
    else if (REFUSED.has(ref)) return xsdFail("refstd-datatype-unsupported", `datatype is outside the subset: ${ref}`, ref);
    else return xsdFail("refstd-xsd-unresolved-ref", `type not found: ${ref}`, ref);
  } else {
    if (childLocal(declaration) !== "simpleType") return xsdFail("refstd-xsd-unsupported", `base is not a simple type: ${ref}`, ref);
    const key = refKey("type", qname);
    if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `type derivation cycle: ${ref}`, ref);
    const inherited = chainOf(declaration, ctxOf(ctx.index, qname, ctx.body), [...stack, key]);
    if (!inherited.ok) return inherited;
    outer = inherited.value;
  }
  const facets = new Map(outer.facets);
  for (const facet of own) facets.set(facet.name, facet.value);
  const enums = own.filter((facet) => facet.name === "enumeration").map((facet) => facet.value);
  return { ok: true, value: { base: outer.base, facets, enums: enums.length > 0 ? enums : outer.enums } };
}

/** The chain of one simple type: exactly one restriction step, or refused. */
export function chainOf(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<Chain> {
  const children = onlyChildren(element, ["restriction"]);
  if (!children.ok) return children;
  const restriction = children.value[0];
  if (children.value.length !== 1 || restriction === undefined) {
    return xsdFail("refstd-xsd-unsupported", "simpleType outside the subset", "simpleType");
  }
  const base = attr(restriction, "base");
  if (base === null || base.length === 0) return xsdFail("refstd-xsd-invalid", "restriction without a base", "restriction");
  const facets = facetList(vocabChildren(restriction));
  if (!facets.ok) return facets;
  return chainFrom(base, facets.value, ctx, stack);
}

export function simpleBody(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatBody> {
  const chain = chainOf(element, ctx, stack);
  if (!chain.ok) return chain;
  const datatype = writeDatatype(chain.value.base, chain.value.facets);
  return { ok: true, value: { content: "simple", datatype, root: null, attributes: [], enumValues: chain.value.enums } };
}
