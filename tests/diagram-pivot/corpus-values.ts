import { chainOf, isNode } from "./schema-walk.js";
import type { SchemaNode } from "./schema-walk.js";
import { stringBoundsOf, stringSample } from "./string-bounds.js";

export type Path = readonly (string | number)[];
export const kinds = { null: null, boolean: false, number: 1.5, string: "x", array: [], object: {} };
export const absent = Symbol("absent");

export function sample(schema: SchemaNode, definitions: Record<string, SchemaNode>): unknown {
  const steps = chainOf(schema, definitions);
  const bounds = stringBoundsOf(steps);
  if (bounds !== null) return stringSample(bounds);
  const { node } = steps.at(-1)!;
  const choice = (node.anyOf ?? node.oneOf ?? node.allOf)?.[0];
  if (choice !== undefined) return sample(choice, definitions);
  if (node.type === "object") {
    return Object.fromEntries(Object.entries(node.properties ?? {})
      .filter(([key]) => node.required?.includes(key))
      .map(([key, child]) => [key, sample(child, definitions)]));
  }
  if (node.items !== undefined && (node.minItems ?? 0) > 0) {
    return Array.from({ length: node.minItems! }, () => sample(node.items!, definitions));
  }
  if (Object.hasOwn(node, "const")) return node.const;
  return node.enum?.[0] ?? kinds[node.type as keyof typeof kinds];
}

export function replace(fixture: unknown, path: Path, value: unknown): unknown {
  if (path.length === 0) return value;
  const copy = structuredClone(fixture);
  let parent = copy as Record<string | number, unknown>;
  for (const part of path.slice(0, -1)) parent = parent[part] as typeof parent;
  const key = path.at(-1)!;
  if (value === absent) delete parent[key];
  else Object.defineProperty(parent, key, { value, writable: true, enumerable: true, configurable: true });
  return copy;
}

export function recordOf(value: unknown): Record<string, unknown> {
  return isNode(value) ? value as Record<string, unknown> : {};
}

export function renameKey(map: unknown, from: string, to: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(recordOf(map)).map(([key, value]) => [key === from ? to : key, value]));
}
