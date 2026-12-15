// Attribute expansion of lot N5b: the fields one attribute record carries, its
// group references, and the merge a derivation step applies to its base. An
// attribute never holds a particle, so this module never calls the particle
// expansion: the dependency runs one way.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import { spend } from "./xsd-budget.js";
import { xsdFail, type XsdResult } from "./xsd-load.js";
import { attr, childLocal, ctxOf, onlyChildren, qnameOf, refKey, strayAttrs, vocabChildren, type Ctx } from "./xsd-index.js";
import { chainOf, typeOf, writeDatatype } from "./xsd-simple.js";
import type { FlatAttribute, FlatBody, FlatGlobal } from "./xsd-flat.js";
import type { AttributeUse } from "./record-types.js";

function useOf(element: XmlElement): XsdResult<AttributeUse> {
  const use = attr(element, "use");
  if (use === null || use === "optional") return { ok: true, value: "optional" };
  if (use === "required" || use === "prohibited") return { ok: true, value: use };
  return xsdFail("refstd-xsd-invalid", `invalid attribute use: ${use}`, "use");
}

/** An attribute's type is simple: a named type or one inline simpleType. */
function attributeType(
  element: XmlElement,
  ctx: Ctx,
  stack: readonly string[],
): XsdResult<{ readonly type: string; readonly body: FlatBody | null }> {
  const children = onlyChildren(element, ["simpleType"]);
  if (!children.ok) return children;
  const ref = attr(element, "type");
  if (children.value.length > 1 || (children.value.length === 1 && ref !== null)) {
    return xsdFail("refstd-xsd-invalid", "attribute with two type sources", "attribute");
  }
  if (ref !== null) {
    const type = typeOf(ref, ctx);
    return type.ok ? { ok: true, value: { type: type.value, body: null } } : type;
  }
  const inline = children.value[0];
  if (inline === undefined) return xsdFail("refstd-xsd-unsupported", "attribute without a type", "attribute");
  const chain = chainOf(inline, ctx, stack);
  if (!chain.ok) return chain;
  const datatype = writeDatatype(chain.value.base, chain.value.facets);
  const body: FlatBody = { content: "simple", datatype, root: null, attributes: [], enumValues: chain.value.enums };
  return { ok: true, value: { type: "", body } };
}

export function globalAttribute(declaration: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatGlobal> {
  const name = attr(declaration, "name");
  if (name === null || name.length === 0) return xsdFail("refstd-xsd-invalid", "global attribute without a name", "attribute");
  const qname = qnameOf(ctx.namespace, name);
  const source = attributeType(declaration, ctx, stack);
  if (!source.ok) return source;
  const value: FlatGlobal = {
    owner: `A${qname}`, kind: "attribute", name: qname, type: source.value.type, nillable: false,
    default: attr(declaration, "default"), fixed: attr(declaration, "fixed"), body: source.value.body,
  };
  return { ok: true, value };
}

function globalOf(ref: string, ctx: Ctx, stack: readonly string[]): XsdResult<FlatGlobal> {
  const qname = qnameOf(ctx.namespace, ref);
  const key = refKey("attribute", qname);
  if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `global attribute cycle: ${ref}`, ref);
  const held = spend(ctx.budget, stack, ref);
  if (held !== null) return held;
  const declaration = ctx.index.attributes.get(qname);
  if (declaration === undefined) return xsdFail("refstd-xsd-unresolved-ref", `attribute not found: ${ref}`, ref);
  return globalAttribute(declaration, ctxOf(ctx.index, qname, ctx.body, ctx.budget), [...stack, key]);
}

function attribute(element: XmlElement, ctx: Ctx, stack: readonly string[]): XsdResult<FlatAttribute> {
  const use = useOf(element);
  if (!use.ok) return use;
  const ref = attr(element, "ref");
  if (ref !== null) {
    const carried = strayAttrs(element, ["ref", "use", "default", "fixed", "id", "type"]);
    if (carried !== null) {
      return xsdFail("refstd-xsd-unsupported", `attribute reference carries an attribute outside the subset: ${carried}`, carried);
    }
    const stray = onlyChildren(element, []);
    if (attr(element, "type") !== null || !stray.ok) {
      return xsdFail("refstd-xsd-invalid", "attribute reference carries a type", ref);
    }
    const target = globalOf(ref, ctx, stack);
    if (!target.ok) return target;
    const global = target.value;
    const value: FlatAttribute = {
      name: global.name, use: use.value, type: global.type === "" ? `${global.owner}/type` : global.type,
      default: attr(element, "default") ?? global.default, fixed: attr(element, "fixed") ?? global.fixed, body: null,
    };
    return { ok: true, value };
  }
  const name = attr(element, "name");
  if (name === null || name.length === 0) return xsdFail("refstd-xsd-invalid", "attribute without a name", "attribute");
  const source = attributeType(element, ctx, stack);
  if (!source.ok) return source;
  const value: FlatAttribute = {
    name: qnameOf(ctx.namespace, name), use: use.value, type: source.value.type,
    default: attr(element, "default"), fixed: attr(element, "fixed"), body: source.value.body,
  };
  return { ok: true, value };
}

/** The declared attributes of one owner, group references expanded in place. */
export function attributeList(
  elements: readonly XmlElement[],
  ctx: Ctx,
  stack: readonly string[],
): XsdResult<readonly FlatAttribute[]> {
  const list: FlatAttribute[] = [];
  const index = new Map<string, number>();
  for (const element of elements) {
    const held = spend(ctx.budget, stack, childLocal(element));
    if (held !== null) return held;
    const local = childLocal(element);
    if (local === "attribute") {
      const built = attribute(element, ctx, stack);
      if (!built.ok) return built;
      append(list, index, built.value);
    } else if (local === "attributeGroup") {
      const ref = attr(element, "ref");
      if (ref === null) return xsdFail("refstd-xsd-invalid", "attributeGroup without a reference", "attributeGroup");
      const stray = strayAttrs(element, ["ref", "id"]);
      if (stray !== null) {
        return xsdFail("refstd-xsd-unsupported", `attributeGroup reference carries an attribute outside the subset: ${stray}`, stray);
      }
      const extra = onlyChildren(element, []);
      if (!extra.ok) return xsdFail("refstd-xsd-invalid", `attributeGroup reference carries a member: ${ref}`, ref);
      const qname = qnameOf(ctx.namespace, ref);
      const key = refKey("attributeGroup", qname);
      if (stack.includes(key)) return xsdFail("refstd-xsd-cycle", `attributeGroup cycle: ${ref}`, ref);
      const definition = ctx.index.attributeGroups.get(qname);
      if (definition === undefined) return xsdFail("refstd-xsd-unresolved-ref", `attributeGroup not found: ${ref}`, ref);
      const members = attributeList(vocabChildren(definition), ctxOf(ctx.index, qname, ctx.body, ctx.budget), [...stack, key]);
      if (!members.ok) return members;
      for (const member of members.value) append(list, index, member);
    } else {
      return xsdFail("refstd-xsd-unsupported", `attribute construct is outside the subset: ${local}`, local);
    }
  }
  return { ok: true, value: list };
}

/** One value by name: the first position is kept, a later one replaces in place. */
function append(list: FlatAttribute[], index: Map<string, number>, value: FlatAttribute): void {
  const at = index.get(value.name);
  if (at === undefined) {
    index.set(value.name, list.length);
    list.push(value);
  } else list[at] = value;
}

/** A derivation step over its base: same-name replaces, `prohibited` removes. */
export function merge(base: readonly FlatAttribute[], added: readonly FlatAttribute[]): FlatAttribute[] {
  const merged = new Map<string, FlatAttribute>();
  for (const value of base) merged.set(value.name, value);
  for (const value of added) {
    if (value.use === "prohibited") merged.delete(value.name);
    else merged.set(value.name, value);
  }
  return [...merged.values()];
}
