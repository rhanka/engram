// Particle expansion of lot N5b: compositors, group references and element
// particles, with the global element declarations they cite. An inline type is
// expanded through the builder the context carries, so this module never imports
// the type-body module.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import { spend } from "./xsd-budget.js";
import { xsdFail, type XsdResult } from "./xsd-load.js";
import { CONTENT_ROOTS, attr, childLocal, ctxOf, occurs, onlyChildren, qnameOf, refKey, strayAttrs, vocabChildren, type Ctx } from "./xsd-index.js";
import { typeOf } from "./xsd-simple.js";
import type { FlatBody, FlatCompositor, FlatElementParticle, FlatGlobal, FlatParticle } from "./xsd-flat.js";
import type { CompositorModel } from "./record-types.js";

export function compositor(
  element: XmlElement,
  model: CompositorModel,
  ctx: Ctx,
  stack: readonly string[],
): XsdResult<FlatCompositor> {
  const stray = strayAttrs(element, ["minOccurs", "maxOccurs", "id"]);
  if (stray !== null) return xsdFail("refstd-xsd-unsupported", `compositor carries an attribute outside the subset: ${stray}`, stray);
  const occ = occurs(element);
  if (!occ.ok) return occ;
  const children: FlatParticle[] = [];
  for (const child of vocabChildren(element)) {
    const built = particle(child, ctx, stack);
    if (!built.ok) return built;
    children.push(built.value);
  }
  return { ok: true, value: { kind: "compositor", model, min: occ.value.min, max: occ.value.max, children } };
}

/** A group definition on its own: one compositor, cited by a type or not. */
export function groupDeclaration(definition: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatParticle> {
  const stray = strayAttrs(definition, ["name", "id"]);
  if (stray !== null) return xsdFail("refstd-xsd-unsupported", `group definition carries an attribute outside the subset: ${stray}`, stray);
  const body = vocabChildren(definition);
  const root = body[0];
  if (body.length !== 1 || root === undefined || !CONTENT_ROOTS.includes(childLocal(root))) {
    return xsdFail("refstd-xsd-invalid", `group must hold one compositor: ${childLocal(definition)}`, childLocal(definition));
  }
  return particle(root, ctx, stack);
}

function groupParticle(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatParticle> {
  const ref = attr(element, "ref");
  if (ref === null) return xsdFail("refstd-xsd-invalid", "group without a reference", "group");
  const stray = strayAttrs(element, ["ref", "minOccurs", "maxOccurs", "id"]);
  if (stray !== null) return xsdFail("refstd-xsd-unsupported", `group reference carries an attribute outside the subset: ${stray}`, stray);
  const extra = onlyChildren(element, []);
  if (!extra.ok) return xsdFail("refstd-xsd-invalid", `group reference carries a child particle: ${ref}`, ref);
  const qname = qnameOf(ctx.namespace, ref);
  const key = refKey("group", qname);
  if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `group cycle: ${ref}`, ref);
  const definition = ctx.index.groups.get(qname);
  if (definition === undefined) return xsdFail("refstd-xsd-unresolved-ref", `group not found: ${ref}`, ref);
  const occ = occurs(element);
  if (!occ.ok) return occ;
  const tree = groupDeclaration(definition, ctxOf(ctx.index, qname, ctx.body, ctx.budget), [...stack, key]);
  if (!tree.ok) return tree;
  if (tree.value.kind !== "compositor") return xsdFail("refstd-xsd-invalid", `group body is not a compositor: ${ref}`, ref);
  return { ok: true, value: { ...tree.value, min: occ.value.min, max: occ.value.max } };
}

function elementParticle(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatElementParticle> {
  const occ = occurs(element);
  if (!occ.ok) return occ;
  const ref = attr(element, "ref");
  if (ref !== null) {
    const carried = strayAttrs(element, ["ref", "name", "type", "minOccurs", "maxOccurs", "id"]);
    if (carried !== null) return xsdFail("refstd-xsd-unsupported", `element reference carries an attribute outside the subset: ${carried}`, carried);
    if (attr(element, "name") !== null || attr(element, "type") !== null) {
      return xsdFail("refstd-xsd-invalid", "element reference carries a name or a type", ref);
    }
    const stray = onlyChildren(element, []);
    if (!stray.ok) return xsdFail("refstd-xsd-invalid", "element reference carries a type", ref);
    const target = globalOf(ref, ctx, stack);
    if (!target.ok) return target;
    const global = target.value;
    const value: FlatElementParticle = {
      kind: "element", name: global.name, min: occ.value.min, max: occ.value.max,
      type: global.type === "" ? `${global.owner}/type` : global.type,
      nillable: global.nillable, default: global.default, fixed: global.fixed, body: null,
    };
    return { ok: true, value };
  }
  const name = attr(element, "name");
  if (name === null || name.length === 0) return xsdFail("refstd-xsd-invalid", "element without a name", "element");
  if (attr(element, "substitutionGroup") !== null) {
    return xsdFail("refstd-xsd-unsupported", "substitution group is outside the subset", name);
  }
  const source = typeSource(element, ctx, stack);
  if (!source.ok) return source;
  const value: FlatElementParticle = {
    kind: "element", name: qnameOf(ctx.namespace, name), min: occ.value.min, max: occ.value.max,
    type: source.value.type, nillable: attr(element, "nillable") === "true",
    default: attr(element, "default"), fixed: attr(element, "fixed"), body: source.value.body,
  };
  return { ok: true, value };
}

export function particle(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatParticle> {
  const held = spend(ctx.budget, stack, childLocal(element));
  if (held !== null) return held;
  const local = childLocal(element);
  if (local === "element") return elementParticle(element, ctx, stack);
  if (CONTENT_ROOTS.includes(local)) return compositor(element, local as CompositorModel, ctx, stack);
  if (local === "group") return groupParticle(element, ctx, stack);
  return xsdFail("refstd-xsd-unsupported", `particle is outside the subset: ${local}`, local);
}

/** An element's type: a named one, or exactly one inline anonymous type. */
function typeSource(
  element: XmlElement,
  ctx: Ctx,
  stack: readonly string[],
): XsdResult<{ readonly type: string; readonly body: FlatBody | null }> {
  const children = onlyChildren(element, ["complexType", "simpleType"]);
  if (!children.ok) return children;
  const ref = attr(element, "type");
  if (children.value.length > 1 || (children.value.length === 1 && ref !== null)) {
    return xsdFail("refstd-xsd-invalid", "declaration with two type sources", childLocal(element));
  }
  if (ref !== null) {
    const type = typeOf(ref, ctx);
    return type.ok ? { ok: true, value: { type: type.value, body: null } } : type;
  }
  const inline = children.value[0];
  if (inline === undefined) {
    return xsdFail("refstd-xsd-unsupported", "declaration without a type is anyType", childLocal(element));
  }
  if (ctx.body === null) return xsdFail("refstd-xsd-invalid", "inline type without a body builder", childLocal(element));
  const body = ctx.body(inline, ctx, stack);
  return body.ok ? { ok: true, value: { type: "", body: body.value } } : body;
}

export function globalElement(declaration: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatGlobal> {
  const name = attr(declaration, "name");
  if (name === null || name.length === 0) return xsdFail("refstd-xsd-invalid", "global element without a name", "element");
  if (attr(declaration, "substitutionGroup") !== null) {
    return xsdFail("refstd-xsd-unsupported", "substitution group is outside the subset", name);
  }
  const qname = qnameOf(ctx.namespace, name);
  const source = typeSource(declaration, ctx, stack);
  if (!source.ok) return source;
  const value: FlatGlobal = {
    owner: `E${qname}`, kind: "element", name: qname, type: source.value.type,
    nillable: attr(declaration, "nillable") === "true",
    default: attr(declaration, "default"), fixed: attr(declaration, "fixed"), body: source.value.body,
  };
  return { ok: true, value };
}

function globalOf(ref: string, ctx: Ctx, stack: readonly string[]): XsdResult<FlatGlobal> {
  const qname = qnameOf(ctx.namespace, ref);
  const key = refKey("element", qname);
  if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `global element cycle: ${ref}`, ref);
  const held = spend(ctx.budget, stack, ref);
  if (held !== null) return held;
  const declaration = ctx.index.elements.get(qname);
  if (declaration === undefined) return xsdFail("refstd-xsd-unresolved-ref", `element not found: ${ref}`, ref);
  return globalElement(declaration, ctxOf(ctx.index, qname, ctx.body, ctx.budget), [...stack, key]);
}
