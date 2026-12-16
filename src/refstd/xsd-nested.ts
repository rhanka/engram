// Private copy of one flat body in lot N5b: a type, a particle, an attribute or
// a global handed in by a caller is validated and snapshotted once, before the
// record walk reads it, so a nested structure the lot never built is refused
// with a code instead of reaching the N5a layer half-checked. Every field is
// read once, each list is bounded, and a helper returns null instead of refusing.
import { ATTRIBUTE_USES, COMPOSITOR_MODELS, TYPE_CONTENTS, type AttributeUse, type CompositorModel, type TypeContent } from "./record-types.js";
import { fieldsOf, listOf } from "./xsd-input.js";
import type { FlatAttribute, FlatBody, FlatGlobal, FlatParticle, FlatType, Max } from "./xsd-flat.js";

const MAX_NODES = 1_000_000;
const MAX_DEPTH = 128;

interface Tally {
  nodes: number;
}

/** A string field, or null for an absent one: undefined means it is neither. */
function text(value: unknown): string | null | undefined {
  return value === null ? null : typeof value === "string" ? value : undefined;
}

function countOf(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function maxOf(value: unknown): Max | null {
  return value === "unbounded" ? "unbounded" : countOf(value);
}

function known<T extends string>(value: unknown, allowed: ReadonlySet<string>): T | null {
  return typeof value === "string" && allowed.has(value) ? (value as T) : null;
}

function bodyOf(value: unknown, tally: Tally, depth: number): FlatBody | null {
  if (depth > MAX_DEPTH) return null;
  const fields = fieldsOf(value);
  if (fields === null) return null;
  tally.nodes += 1;
  if (tally.nodes > MAX_NODES) return null;
  const content = known<TypeContent>(fields.get("content"), TYPE_CONTENTS);
  const datatype = fields.get("datatype");
  const attributes = listOf(fields.get("attributes"));
  const values = listOf(fields.get("enumValues"));
  if (content === null || typeof datatype !== "string" || attributes === null || values === null) return null;
  const held = fields.get("root");
  const root = held === null ? null : particleOf(held, tally, depth + 1);
  if (root === null && held !== null) return null;
  const list: FlatAttribute[] = [];
  for (const item of attributes) {
    const built = attributeOf(item, tally, depth + 1);
    if (built === null) return null;
    list.push(built);
  }
  const enums: string[] = [];
  for (const item of values) {
    if (typeof item !== "string") return null;
    enums.push(item);
  }
  return { content, datatype, root, attributes: list, enumValues: enums };
}

/** An anonymous body: null when absent, undefined when it is not one the lot built. */
function bodyField(value: unknown, tally: Tally, depth: number): FlatBody | null | undefined {
  if (value === null) return null;
  const body = bodyOf(value, tally, depth);
  return body === null ? undefined : body;
}

function particleOf(value: unknown, tally: Tally, depth: number): FlatParticle | null {
  if (depth > MAX_DEPTH) return null;
  const fields = fieldsOf(value);
  if (fields === null) return null;
  tally.nodes += 1;
  if (tally.nodes > MAX_NODES) return null;
  const min = countOf(fields.get("min"));
  const max = maxOf(fields.get("max"));
  if (min === null || max === null) return null;
  const kind = fields.get("kind");
  if (kind === "compositor") return compositorOf(fields, tally, depth, min, max);
  const name = fields.get("name");
  const type = fields.get("type");
  const nillable = fields.get("nillable");
  const absent = text(fields.get("default"));
  const fixed = text(fields.get("fixed"));
  if (kind !== "element" || typeof name !== "string" || typeof type !== "string") return null;
  if (typeof nillable !== "boolean" || absent === undefined || fixed === undefined) return null;
  const body = bodyField(fields.get("body"), tally, depth + 1);
  if (body === undefined) return null;
  return { kind: "element", name, min, max, type, nillable, default: absent, fixed, body };
}

function compositorOf(
  fields: Map<string, unknown>,
  tally: Tally,
  depth: number,
  min: number,
  max: Max,
): FlatParticle | null {
  const model = known<CompositorModel>(fields.get("model"), COMPOSITOR_MODELS);
  const children = listOf(fields.get("children"));
  if (model === null || children === null) return null;
  const nodes: FlatParticle[] = [];
  for (const child of children) {
    const built = particleOf(child, tally, depth + 1);
    if (built === null) return null;
    nodes.push(built);
  }
  return { kind: "compositor", model, min, max, children: nodes };
}

function attributeOf(value: unknown, tally: Tally, depth: number): FlatAttribute | null {
  if (depth > MAX_DEPTH) return null;
  const fields = fieldsOf(value);
  if (fields === null) return null;
  tally.nodes += 1;
  if (tally.nodes > MAX_NODES) return null;
  const name = fields.get("name");
  const use = known<AttributeUse>(fields.get("use"), ATTRIBUTE_USES);
  const type = fields.get("type");
  const absent = text(fields.get("default"));
  const fixed = text(fields.get("fixed"));
  if (typeof name !== "string" || use === null || typeof type !== "string") return null;
  if (absent === undefined || fixed === undefined) return null;
  const body = bodyField(fields.get("body"), tally, depth + 1);
  if (body === undefined) return null;
  return { name, use, type, default: absent, fixed, body };
}

/** A flat type, copied; null when it is not a body the lot could have produced. */
export function typeSnapshot(value: unknown): FlatType | null {
  const fields = fieldsOf(value);
  const owner = fields === null ? undefined : fields.get("owner");
  if (typeof owner !== "string") return null;
  const body = bodyOf(value, { nodes: 0 }, 0);
  return body === null ? null : { owner, ...body };
}

/** A flat global, copied; null when it is not a declaration the lot could have produced. */
export function globalSnapshot(value: unknown): FlatGlobal | null {
  const fields = fieldsOf(value);
  if (fields === null) return null;
  const owner = fields.get("owner");
  const kind = fields.get("kind");
  const name = fields.get("name");
  const type = fields.get("type");
  const nillable = fields.get("nillable");
  const absent = text(fields.get("default"));
  const fixed = text(fields.get("fixed"));
  if (typeof owner !== "string" || typeof name !== "string" || typeof type !== "string") return null;
  if ((kind !== "element" && kind !== "attribute") || typeof nillable !== "boolean") return null;
  if (absent === undefined || fixed === undefined) return null;
  const body = bodyField(fields.get("body"), { nodes: 0 }, 0);
  if (body === undefined) return null;
  return { owner, kind, name, type, nillable, default: absent, fixed, body };
}
