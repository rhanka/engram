// Pivot schema traversal for the corpus: recursive $ref chains and every reachable subschema.
import schemaJson from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };

export interface SchemaNode {
  $ref?: string;
  type?: string;
  const?: unknown;
  enum?: unknown[];
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: SchemaNode;
  anyOf?: SchemaNode[];
  oneOf?: SchemaNode[];
  allOf?: SchemaNode[];
  properties?: Record<string, SchemaNode>;
  propertyNames?: SchemaNode;
  required?: string[];
  additionalProperties?: boolean | SchemaNode;
  $defs?: Record<string, SchemaNode>;
}

/** A subschema and the JSON Pointer where the traversal reached it. */
export interface Step {
  readonly node: SchemaNode;
  readonly pointer: string;
}

const DOCUMENT = schemaJson as unknown as SchemaNode;
const DEFINITIONS = DOCUMENT.$defs ?? {};
const SINGLES = ["items", "propertyNames", "additionalProperties"] as const;
const LISTS = ["anyOf", "oneOf", "allOf"] as const;

export function isNode(value: unknown): value is SchemaNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** RFC 6901 pointer below `base`. */
export function at(base: string, ...segments: (string | number)[]): string {
  return base + segments.map((s) => `/${String(s).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

function targetOf(ref: string, definitions: Record<string, SchemaNode>): Step {
  const name = ref.split("/").at(-1)!;
  const target = definitions[name];
  if (!isNode(target)) throw new Error(`unresolved $ref: ${ref}`);
  return { node: target, pointer: at("", "$defs", name) };
}

/** Follows `$ref` chains to their end; a visited set stops a cycle or a repeated target. */
export function chainOf(schema: SchemaNode, definitions: Record<string, SchemaNode> = DEFINITIONS): Step[] {
  const steps: Step[] = [];
  const seen = new Set<SchemaNode>();
  let step: Step | undefined = { node: schema, pointer: "" };
  while (step !== undefined && !seen.has(step.node)) {
    seen.add(step.node);
    steps.push(step);
    const ref = step.node.$ref;
    step = ref === undefined ? undefined : targetOf(ref, definitions);
  }
  return steps;
}

/** The node a `$ref` chain settles on, its pointer, and the whole chain. */
export function settle(schema: SchemaNode, site: string): { node: SchemaNode; pointer: string; steps: Step[] } {
  const steps = chainOf(schema);
  const last = steps.at(-1)!;
  return { node: last.node, pointer: last.pointer || site, steps };
}

/** Structural subschemas of a node; `$defs` is excluded because definitions enter through `$ref`. */
export function childrenOf(node: SchemaNode, base: string): Step[] {
  const children: Step[] = [];
  for (const key of SINGLES) {
    const child = node[key];
    if (isNode(child)) children.push({ node: child, pointer: at(base, key) });
  }
  for (const key of LISTS) {
    for (const [index, child] of (node[key] ?? []).entries()) {
      if (isNode(child)) children.push({ node: child, pointer: at(base, key, index) });
    }
  }
  for (const [name, child] of Object.entries(node.properties ?? {})) {
    if (isNode(child)) children.push({ node: child, pointer: at(base, "properties", name) });
  }
  return children;
}

/** Every subschema the document declares: the root plus each `$defs` entry and its closure. */
export function declaredNodes(): Map<string, SchemaNode> {
  const declared = new Map<string, SchemaNode>();
  const add = (node: SchemaNode, pointer: string): void => {
    if (declared.has(pointer)) return;
    declared.set(pointer, node);
    for (const child of childrenOf(node, pointer)) add(child.node, child.pointer);
  };
  add(DOCUMENT, "");
  for (const [name, definition] of Object.entries(DEFINITIONS)) add(definition, at("", "$defs", name));
  return declared;
}

/** Every subschema reachable from the root through `$ref` chains and structural keywords. */
export function visitedPointers(): string[] {
  const visited = new Set<string>();
  const visit = (schema: SchemaNode, site: string): void => {
    for (const step of chainOf(schema)) {
      const pointer = step.pointer || site;
      if (visited.has(pointer)) continue;
      visited.add(pointer);
      for (const child of childrenOf(step.node, pointer)) visit(child.node, child.pointer);
    }
  };
  visit(DOCUMENT, "");
  return [...visited];
}

export function isStringNode(node: SchemaNode): boolean {
  return node.type === "string"
    || node.pattern !== undefined
    || node.minLength !== undefined
    || node.maxLength !== undefined
    || typeof node.const === "string"
    || (Array.isArray(node.enum) && node.enum.length > 0 && node.enum.every((value) => typeof value === "string"));
}

export const declaredPointers = (): string[] => [...declaredNodes().keys()];

/** Declared subschemas that constrain strings directly. */
export const stringPointers = (): string[] =>
  [...declaredNodes()].filter(([, node]) => isStringNode(node)).map(([pointer]) => pointer);
