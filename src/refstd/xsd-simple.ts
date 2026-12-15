// Datatype policy of lot N5b: which bases are inside the subset, how a chain of
// restrictions folds to one canonical `datatype`, and the body of a simple type.
// A base the subset does not carry is refused by name, never approximated. The
// facet list keeps every repeated pattern, and every name and value is escaped,
// so two different facet sets never share one canonical string.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import { spend } from "./xsd-budget.js";
import { xsdFail, type XsdResult } from "./xsd-load.js";
import { attr, childLocal, ctxOf, onlyChildren, qnameOf, refKey, vocabChildren, type Ctx } from "./xsd-index.js";
import type { FlatBody } from "./xsd-flat.js";
import { compareCodePoints } from "./record.js";

export interface Facet {
  readonly name: string;
  readonly value: string;
  /** The restriction step that declared it: 1 is nearest the base, the type's own step is highest. */
  readonly step: number;
}

/** A restriction chain folded: the first built-in reached, its effective facets
 * in step order (innermost wins, one group per step for `pattern`), and the
 * enumeration values its innermost step declares. */
export interface Chain {
  readonly base: string;
  readonly facets: readonly Facet[];
  readonly enums: readonly string[];
  readonly steps: number;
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

/** Facets a step may declare more than once: each keeps its own entry. */
const REPEATED = new Set(["pattern", "enumeration"]);

/** One facet of a restriction step, in document order: a repeated pattern or
 * enumeration is kept, a second single-valued facet of one step is refused.
 * Every facet is charged, and the seen set is indexed, so a flood of them is
 * ended by the budget in linear time rather than folded by a scan. */
export function facetList(elements: readonly XmlElement[], ctx: Ctx, stack: readonly string[]): XsdResult<readonly Facet[]> {
  const facets: Facet[] = [];
  const seen = new Map<string, Set<string>>();
  for (const child of elements) {
    const name = childLocal(child);
    if (!FACET_NAMES.has(name)) return xsdFail("refstd-xsd-unsupported", `facet is outside the subset: ${name}`, name);
    const held = spend(ctx.budget, stack, name);
    if (held !== null) return held;
    const value = attr(child, "value");
    if (value === null) return xsdFail("refstd-xsd-invalid", `facet without a value: ${name}`, name);
    const values = seen.get(name) ?? new Set<string>();
    if (values.has(value)) continue;
    if (values.size > 0 && !REPEATED.has(name)) return xsdFail("refstd-xsd-invalid", `facet declared twice in one step: ${name}`, name);
    seen.set(name, values.add(value));
    facets.push({ name, value, step: 0 });
  }
  return { ok: true, value: facets };
}

const DELIMITER = /[\\&|=+]/g;

/** One facet field, escaped so `\`, `=`, `&`, `|` and `+` never read as structure. */
export function escapeFacet(value: string): string {
  return value.replace(DELIMITER, (ch) => `\\${ch}`);
}

/** The canonical datatype: one part per single-valued facet, one part per step
 * that declares patterns, its values sorted, so distinct facet sets never share
 * one string. */
export function writeDatatype(base: string, facets: readonly Facet[]): string {
  if (facets.length === 0) return base;
  const parts: string[] = [];
  const groups = new Map<number, string[]>();
  for (const facet of facets) {
    if (facet.name === "pattern") {
      const group = groups.get(facet.step) ?? [];
      group.push(escapeFacet(facet.value));
      groups.set(facet.step, group);
      continue;
    }
    parts.push(`${escapeFacet(facet.name)}=${escapeFacet(facet.value)}`);
  }
  for (const [step, group] of groups) parts.push(`pattern@${step}=${group.sort(compareCodePoints).join("+")}`);
  return `${base}|${parts.sort(compareCodePoints).join("&")}`;
}

/** The effective facets of a step over its base: a single-valued facet is
 * replaced in place, a pattern adds its group, and an enumeration replaces the
 * outer one, so no declaring step is silently lost. */
function overlay(base: readonly Facet[], own: readonly Facet[]): Facet[] {
  const declared = new Set(own.map((facet) => facet.name));
  const facets = [...base].filter((facet) => !(facet.name === "enumeration" && declared.has("enumeration")));
  for (const facet of own) {
    if (REPEATED.has(facet.name)) facets.push(facet);
    else {
      const at = facets.findIndex((existing) => existing.name === facet.name);
      if (at >= 0) facets[at] = facet;
      else facets.push(facet);
    }
  }
  return facets;
}

/** The chain below a reference, with the referring step's own facets applied. */
export function chainFrom(ref: string, own: readonly Facet[], ctx: Ctx, stack: readonly string[]): XsdResult<Chain> {
  const held = spend(ctx.budget, stack, ref);
  if (held !== null) return held;
  const qname = qnameOf(ctx.namespace, ref);
  const declaration = ctx.index.types.get(qname);
  let outer: Chain;
  if (declaration === undefined) {
    if (BUILTINS.has(ref)) outer = { base: ref, facets: [], enums: [], steps: 0 };
    else if (REFUSED.has(ref)) return xsdFail("refstd-datatype-unsupported", `datatype is outside the subset: ${ref}`, ref);
    else return xsdFail("refstd-xsd-unresolved-ref", `type not found: ${ref}`, ref);
  } else {
    if (childLocal(declaration) !== "simpleType") return xsdFail("refstd-xsd-unsupported", `base is not a simple type: ${ref}`, ref);
    const key = refKey("type", qname);
    if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `type derivation cycle: ${ref}`, ref);
    const inherited = chainOf(declaration, ctxOf(ctx.index, qname, ctx.body, ctx.budget), [...stack, key]);
    if (!inherited.ok) return inherited;
    outer = inherited.value;
  }
  const step = outer.steps + 1;
  const stamped = own.map((facet) => ({ ...facet, step }));
  const enums = own.filter((facet) => facet.name === "enumeration").map((facet) => facet.value);
  return { ok: true, value: { base: outer.base, facets: overlay(outer.facets, stamped), enums: enums.length > 0 ? enums : outer.enums, steps: step } };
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
  const facets = facetList(vocabChildren(restriction), ctx, stack);
  if (!facets.ok) return facets;
  return chainFrom(base, facets.value, ctx, stack);
}

export function simpleBody(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatBody> {
  const chain = chainOf(element, ctx, stack);
  if (!chain.ok) return chain;
  const datatype = writeDatatype(chain.value.base, chain.value.facets);
  return { ok: true, value: { content: "simple", datatype, root: null, attributes: [], enumValues: chain.value.enums } };
}
