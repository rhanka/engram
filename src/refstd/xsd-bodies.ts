// Type-body expansion of lot N5b: the content and attributes a type owns, the
// derivation step over its base, and the dispatch every other module calls. It
// reads particles and attributes; they never read it back.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import { spend } from "./xsd-budget.js";
import { xsdFail, type XsdResult } from "./xsd-load.js";
import { CONTENT_ROOTS, attr, childLocal, ctxOf, onlyChildren, qnameOf, refKey, strayAttrs, vocabChildren, type Ctx } from "./xsd-index.js";
import { FACET_NAMES, chainFrom, facetList, simpleBody, writeDatatype, type Facet } from "./xsd-simple.js";
import { attributeList, merge } from "./xsd-attributes.js";
import { particle } from "./xsd-particles.js";
import type { FlatBody, FlatParticle } from "./xsd-flat.js";

interface StepParts {
  readonly compositors: readonly XmlElement[];
  readonly attributes: readonly XmlElement[];
  readonly facets: readonly Facet[];
}

const OWN_CHILDREN = [...CONTENT_ROOTS, "attribute", "attributeGroup"];

function stepParts(step: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<StepParts> {
  const stray = strayAttrs(step, ["base", "id"]);
  if (stray !== null) return xsdFail("refstd-xsd-unsupported", `derivation step carries an attribute outside the subset: ${stray}`, stray);
  const compositors: XmlElement[] = [];
  const attributes: XmlElement[] = [];
  const facetElements: XmlElement[] = [];
  for (const child of vocabChildren(step)) {
    const local = childLocal(child);
    if (CONTENT_ROOTS.includes(local)) compositors.push(child);
    else if (local === "attribute" || local === "attributeGroup") attributes.push(child);
    else if (FACET_NAMES.has(local)) facetElements.push(child);
    else return xsdFail("refstd-xsd-unsupported", `derivation child is outside the subset: ${local}`, local);
  }
  const facets = facetList(facetElements, ctx, stack);
  if (!facets.ok) return facets;
  return { ok: true, value: { compositors, attributes, facets: facets.value } };
}

function derivedBody(derived: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatBody> {
  if (attr(derived, "mixed") !== null) return xsdFail("refstd-xsd-unsupported", "mixed content is outside the subset", childLocal(derived));
  const steps = vocabChildren(derived);
  const step = steps[0];
  if (steps.length !== 1 || step === undefined) {
    return xsdFail("refstd-xsd-invalid", "content without one derivation step", childLocal(derived));
  }
  const kind = childLocal(step);
  if (kind !== "extension" && kind !== "restriction") {
    return xsdFail("refstd-xsd-unsupported", `derivation is outside the subset: ${kind}`, kind);
  }
  const base = attr(step, "base");
  if (base === null || base.length === 0) return xsdFail("refstd-xsd-invalid", "derivation without a base", kind);
  const parts = stepParts(step, ctx, stack);
  if (!parts.ok) return parts;
  const added = attributeList(parts.value.attributes, ctx, stack);
  if (!added.ok) return added;
  if (childLocal(derived) === "simpleContent") {
    if (parts.value.compositors.length > 0) return xsdFail("refstd-xsd-unsupported", "simple content with a particle", kind);
    const chain = chainFrom(base, parts.value.facets, ctx, stack);
    if (!chain.ok) return chain;
    const datatype = writeDatatype(chain.value.base, chain.value.facets);
    const attributes = merge([], added.value);
    return { ok: true, value: { content: "simple-content", datatype, root: null, attributes, enumValues: chain.value.enums } };
  }
  const qname = qnameOf(ctx.namespace, base);
  if (parts.value.facets.length > 0) return xsdFail("refstd-xsd-unsupported", "facet outside a simple content", kind);
  const declaration = ctx.index.types.get(qname);
  if (declaration === undefined || childLocal(declaration) !== "complexType") {
    return xsdFail("refstd-xsd-unresolved-ref", `complex base not found: ${base}`, base);
  }
  const key = refKey("type", qname);
  if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `type derivation cycle: ${base}`, base);
  const inherited = chargedBody(declaration, ctxOf(ctx.index, qname, ctx.body, ctx.budget), [...stack, key]);
  if (!inherited.ok) return inherited;
  const baseBody = inherited.value;
  if (baseBody.content !== "element-only" && baseBody.content !== "empty") {
    return xsdFail("refstd-xsd-unsupported", `complex content over simple content: ${base}`, base);
  }
  if (parts.value.compositors.length > 1) return xsdFail("refstd-xsd-invalid", "two added content roots", kind);
  let own: FlatParticle | null = null;
  const ownRoot = parts.value.compositors[0];
  if (ownRoot !== undefined) {
    const built = particle(ownRoot, ctx, stack);
    if (!built.ok) return built;
    own = built.value;
  }
  const attributes = merge(baseBody.attributes, added.value);
  if (kind === "restriction") {
    const content = own === null ? "empty" : "element-only";
    return { ok: true, value: { content, datatype: "", root: own, attributes, enumValues: [] } };
  }
  const children = [baseBody.root, own].filter((node): node is FlatParticle => node !== null);
  const root: FlatParticle | null =
    children.length === 0
      ? null
      : children.length === 1
        ? children[0]!
        : { kind: "compositor", model: "sequence", min: 1, max: 1, children };
  const content = root === null ? "empty" : "element-only";
  return { ok: true, value: { content, datatype: "", root, attributes, enumValues: [] } };
}

function complexBody(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatBody> {
  if (attr(element, "mixed") !== null) return xsdFail("refstd-xsd-unsupported", "mixed content is outside the subset", "complexType");
  const children = vocabChildren(element);
  const derived = children.find((child) => {
    const local = childLocal(child);
    return local === "complexContent" || local === "simpleContent";
  });
  if (derived !== undefined) {
    if (children.length !== 1) return xsdFail("refstd-xsd-invalid", "complexType with two content declarations", "complexType");
    return derivedBody(derived, ctx, stack);
  }
  const checked = onlyChildren(element, OWN_CHILDREN);
  if (!checked.ok) return checked;
  const roots = children.filter((child) => CONTENT_ROOTS.includes(childLocal(child)));
  if (roots.length > 1) return xsdFail("refstd-xsd-invalid", "complexType with two content roots", "complexType");
  let root: FlatParticle | null = null;
  const ownRoot = roots[0];
  if (ownRoot !== undefined) {
    const built = particle(ownRoot, ctx, stack);
    if (!built.ok) return built;
    root = built.value;
  }
  const declared = children.filter((child) => {
    const local = childLocal(child);
    return local === "attribute" || local === "attributeGroup";
  });
  const attributes = attributeList(declared, ctx, stack);
  if (!attributes.ok) return attributes;
  const content = root === null ? "empty" : "element-only";
  return { ok: true, value: { content, datatype: "", root, attributes: merge([], attributes.value), enumValues: [] } };
}

/** Every type body, charged once: the entry and each derivation step go through it. */
function chargedBody(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatBody> {
  const held = spend(ctx.budget, stack, childLocal(element));
  if (held !== null) return held;
  const local = childLocal(element);
  if (local === "simpleType") return simpleBody(element, ctx, stack);
  if (local === "complexType") return complexBody(element, ctx, stack);
  return xsdFail("refstd-xsd-unsupported", `type is outside the subset: ${local}`, local);
}

export function bodyOf(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatBody> {
  return chargedBody(element, ctx, stack);
}
