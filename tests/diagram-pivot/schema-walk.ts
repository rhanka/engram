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

export interface Step {
  readonly node: SchemaNode;
  readonly pointer: string;
}

export const DOCUMENT = schemaJson as SchemaNode;
export const COMBINATORS = ["anyOf", "oneOf", "allOf"] as const;
export const STRING_KEYWORDS = ["minLength", "maxLength", "pattern", "const", "enum"] as const;
export type StringKeyword = typeof STRING_KEYWORDS[number];

export function isNode(value: unknown): value is SchemaNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** RFC 6901 pointer below `base`. */
export function at(base: string, ...segments: (string | number)[]): string {
  return base + segments.map((s) => `/${String(s).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

function targetOf(ref: string, definitions: Record<string, SchemaNode>): Step {
  const name = ref.slice("#/$defs/".length).replace(/~1/g, "/").replace(/~0/g, "~");
  const target = definitions[name];
  if (!ref.startsWith("#/$defs/") || !isNode(target)) throw new Error(`unresolved $ref: ${ref}`);
  return { node: target, pointer: at("", "$defs", name) };
}

export function chainOf(schema: SchemaNode, definitions = DOCUMENT.$defs ?? {}, site = ""): Step[] {
  const steps: Step[] = [];
  const seen = new Set<SchemaNode>();
  let step: Step | undefined = { node: schema, pointer: site };
  while (step !== undefined && !seen.has(step.node)) {
    seen.add(step.node);
    steps.push(step);
    const ref: string | undefined = step.node.$ref;
    step = ref === undefined ? undefined : targetOf(ref, definitions);
  }
  return steps;
}

export function isStringKeyword(node: SchemaNode, key: StringKeyword): boolean {
  if (key === "const") return typeof node.const === "string";
  if (key === "enum") return (node.enum?.length ?? 0) > 0 && node.enum!.every((value) => typeof value === "string");
  return Object.hasOwn(node, key);
}

export function isStringNode(node: SchemaNode): boolean {
  return node.type === "string" || STRING_KEYWORDS.some((key) => isStringKeyword(node, key));
}

/** Walk the raw JSON independently of subschema traversal and reference resolution. */
export function declaredNodes(schema: unknown = DOCUMENT): Map<string, SchemaNode> {
  const declared = new Map<string, SchemaNode>();
  function visit(value: unknown, pointer: string): void {
    if (isNode(value) && (typeof value.type === "string" || Array.isArray(value.type)
      || typeof value.$ref === "string" || [value.anyOf, value.oneOf, value.allOf].some(Array.isArray)
      || typeof value.pattern === "string" || typeof value.minLength === "number" || typeof value.maxLength === "number"
      || typeof value.const === "string"
      || (Array.isArray(value.enum) && value.enum.some((member) => typeof member === "string")))) {
      declared.set(pointer, value);
    }
    if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) visit(child, at(pointer, key));
    }
  }
  visit(schema, "");
  return declared;
}
