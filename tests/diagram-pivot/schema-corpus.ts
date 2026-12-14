import { makeValidPivot } from "./fixtures.js";
import { absent, kinds, recordOf, renameKey, replace, sample } from "./corpus-values.js";
import type { Path } from "./corpus-values.js";
import { at, chainOf, COMBINATORS, DOCUMENT, isNode } from "./schema-walk.js";
import type { SchemaNode } from "./schema-walk.js";
import { stringBoundaries, stringBoundsOf, stringMutations } from "./string-bounds.js";
import type { StringBoundary } from "./string-bounds.js";

export type CorpusCase = { name: string; value: unknown; valid: boolean };
export type CorpusBoundary = StringBoundary & {
  name: string; instancePath: string; propertyName?: string; validDocument: unknown; invalidDocument: unknown;
};

export function generateCorpus(schema = DOCUMENT) {
  const fixture = makeValidPivot();
  const definitions = schema.$defs ?? {};
  const cases: CorpusCase[] = [{ name: "full document", value: fixture, valid: true }];
  const visited = new Set<string>();
  const stringSites = new Set<string>();
  const boundaries: CorpusBoundary[] = [];
  const active = new Set<string>();
  const sampleValue = (node: SchemaNode) => sample(node, definitions);

  function scan(base: unknown, seed: unknown, schema: SchemaNode, path: Path, site: string,
    alternative = false, key?: string): void {
    const steps = chainOf(schema, definitions, site);
    for (const { pointer } of steps) visited.add(pointer);
    if (active.has(site)) return;
    active.add(site);
    const { node } = steps.at(-1)!;
    const title = path.join(".") || "root";
    function add(label: string, value: unknown, valid: boolean, target: Path = path): void {
      cases.push({ name: `${target.join(".") || "root"} ${label}`, value: replace(base, target, value), valid });
    }

    const bounds = stringBoundsOf(steps);
    if (bounds !== null) {
      const display = steps.map((step) => step.pointer).join("→");
      for (const step of steps) stringSites.add(step.pointer);
      const edit = (value: string) => replace(base, path, key === undefined ? value : renameKey(seed, key, value));
      for (const mutation of stringMutations(bounds)) {
        cases.push({ name: `${title} ${display} · ${mutation.label}`, value: edit(mutation.value), valid: mutation.valid });
      }
      for (const boundary of stringBoundaries(steps, key ?? (typeof seed === "string" ? seed : undefined))) {
        const name = `${title} ${display} · ${boundary.keyword} at ${boundary.pointer}`;
        boundaries.push({ ...boundary, name, instancePath: at("", ...path),
          propertyName: key === undefined ? undefined : boundary.past,
          validDocument: edit(boundary.at), invalidDocument: edit(boundary.past) });
      }
    }

    if (!alternative && key === undefined && (node.type !== undefined || bounds !== null)) {
      for (const [type, value] of Object.entries(kinds)) {
        if (type !== node.type && (bounds === null || type !== "string")) add(`as ${type}`, value, false);
      }
    }
    for (const step of steps) {
      for (const keyword of COMBINATORS) {
        for (const [index, branch] of (step.node[keyword] ?? []).entries()) {
          const value = keyword === "allOf" ? seed : sampleValue(branch);
          if (keyword !== "allOf") add(`${keyword}/${index} sample`, value, true);
          scan(replace(base, path, value), value, branch, path, at(step.pointer, keyword, index),
            alternative || keyword !== "allOf");
        }
      }
    }

    for (const { node, pointer } of steps) {
      if (node.type === "number") {
        const minimum = Math.max(...steps.map((step) => step.node.minimum ?? -Infinity));
        const maximum = Math.min(...steps.map((step) => step.node.maximum ?? Infinity));
        for (const value of [NaN, Infinity, -Infinity]) add(String(value), value, false);
        for (const value of [-Number.MAX_VALUE, -Number.MIN_VALUE, -0, 0, Number.MIN_VALUE, Number.MAX_VALUE]) {
          add(`finite ${Object.is(value, -0) ? "-0" : value}`, value, value >= minimum && value <= maximum);
        }
      }
      if (node.items !== undefined && Array.isArray(seed)) {
        const item = seed.length ? seed[0] : sampleValue(node.items);
        const lower = node.minItems ?? 0;
        for (const length of new Set([0, 1, 2, 3, lower - 1, lower, (node.maxItems ?? 2) + 1])) {
          if (length >= 0) add(`length ${length}`, Array.from({ length }, () => item),
            length >= lower && length <= (node.maxItems ?? Infinity));
        }
        const itemBase = seed.length ? base : replace(base, path, [item]);
        scan(itemBase, item, node.items, [...path, 0], at(pointer, "items"));
      }
      const record = recordOf(seed);
      if (node.properties !== undefined) {
        for (const [key, child] of Object.entries(node.properties)) {
          const where = [...path, key];
          const required = node.required?.includes(key) ?? false;
          add("absent", absent, !required, where);
          const value = Object.hasOwn(record, key) ? record[key] : sampleValue(child);
          if (!required) add("present", value, true, where);
          scan(replace(base, where, value), value, child, where, at(pointer, "properties", key));
        }
        if (node.additionalProperties === false) add("extra field", { ...record, unexpected: true }, false);
      }
      const additional = node.additionalProperties;
      if (node.propertyNames !== undefined || isNode(additional)) {
        const [name, item] = Object.entries(record)[0] ?? ["key", isNode(additional) ? sampleValue(additional) : true];
        const map = { ...record, [name]: item };
        const mapBase = replace(base, path, map);
        if (node.propertyNames !== undefined) {
          scan(mapBase, map, node.propertyNames, path, at(pointer, "propertyNames"), false, name);
        }
        if (isNode(additional)) {
          scan(mapBase, item, additional, [...path, name], at(pointer, "additionalProperties"));
          add("empty map", {}, true);
        }
      }
    }
    active.delete(site);
  }

  scan(fixture, fixture, schema, [], "");
  return { cases, visited: [...visited], stringSites: [...stringSites], boundaries };
}

export function schemaCorpus(): CorpusCase[] {
  return generateCorpus().cases;
}
