/** Minimal closed-object JSON Schema Draft 2020-12 validator scoped to catalogue and view schemas. */

export { classifyCatalogueDependencies } from "./dependency-check.js";
export type { ClassifiedDependency, DependencyCheckResult } from "./dependency-check.js";

export type JsonSchemaObject = Readonly<Record<string, unknown>>;
export type SchemaCheckResult = { readonly ok: true } | { readonly ok: false; readonly errors: readonly string[] };

const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const stableKey = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stableKey).join(",")}]`;
  if (isPlain(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableKey(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
};

const matchesType = (v: unknown, expected: string): boolean => {
  switch (expected) {
    case "null": return v === null;
    case "boolean": return typeof v === "boolean";
    case "string": return typeof v === "string";
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "integer": return typeof v === "number" && Number.isInteger(v);
    case "array": return Array.isArray(v);
    case "object": return isPlain(v);
    default: return false;
  }
};

function resolveRef(defs: Record<string, unknown>, ref: string, path: string): JsonSchemaObject | string {
  if (!ref.startsWith("#/$defs/")) return `${path}: external $ref "${ref}" is forbidden`;
  const name = ref.slice("#/$defs/".length);
  const target = Object.hasOwn(defs, name) ? defs[name] : undefined;
  return isPlain(target) ? target : `${path}: unknown $ref "${ref}"`;
}

function checkNode(schema: JsonSchemaObject, value: unknown, defs: Record<string, unknown>, path: string, errors: string[]): void {
  if (typeof schema.$ref === "string") {
    const resolved = resolveRef(defs, schema.$ref, path);
    if (typeof resolved === "string") return void errors.push(resolved);
    checkNode(resolved, value, defs, path, errors);
  }
  if (Object.hasOwn(schema, "const") && stableKey(value) !== stableKey(schema.const)) {
    errors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => stableKey(item) === stableKey(value))) {
    errors.push(`${path}: value not in enum ${JSON.stringify(schema.enum)}`);
  }
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) if (isPlain(branch)) checkNode(branch, value, defs, path, errors);
  }
  if (isPlain(schema.not)) {
    const sub: string[] = [];
    checkNode(schema.not, value, defs, path, sub);
    if (sub.length === 0) errors.push(`${path}: matched forbidden "not" schema`);
  }
  if (isPlain(schema.if)) {
    const cond: string[] = [];
    checkNode(schema.if, value, defs, path, cond);
    const branch = cond.length === 0 ? schema.then : schema.else;
    if (isPlain(branch)) checkNode(branch, value, defs, path, errors);
  }
  if (Array.isArray(schema.oneOf)) {
    const hits = schema.oneOf.filter((b) => {
      if (!isPlain(b)) return false;
      const sub: string[] = [];
      checkNode(b, value, defs, path, sub);
      return sub.length === 0;
    }).length;
    if (hits !== 1) errors.push(`${path}: expected 1 matching oneOf branch, got ${hits}`);
  }
  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => typeof t === "string" && matchesType(value, t))) {
      return void errors.push(`${path}: expected type ${allowed.join("|")}`);
    }
  }
  if (typeof value === "string") {
    const len = Array.from(value).length;
    if (typeof schema.minLength === "number" && len < schema.minLength) errors.push(`${path}: length < ${schema.minLength}`);
    if (typeof schema.maxLength === "number" && len > schema.maxLength) errors.push(`${path}: length > ${schema.maxLength}`);
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) errors.push(`${path}: failed pattern ${schema.pattern}`);
  } else if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) errors.push(`${path}: ${value} < ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum) errors.push(`${path}: ${value} > ${schema.maximum}`);
  } else if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) errors.push(`${path}: items < ${schema.minItems}`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) errors.push(`${path}: items > ${schema.maxItems}`);
    if (schema.uniqueItems === true) {
      const seen = new Set<string>();
      value.forEach((item, i) => {
        const key = stableKey(item);
        if (seen.has(key)) errors.push(`${path}[${i}]: duplicate item`);
        seen.add(key);
      });
    }
    if (isPlain(schema.items)) value.forEach((item, i) => checkNode(schema.items as JsonSchemaObject, item, defs, `${path}[${i}]`, errors));
  } else if (isPlain(value)) {
    const props = isPlain(schema.properties) ? schema.properties : {};
    for (const req of Array.isArray(schema.required) ? schema.required : []) {
      if (typeof req === "string" && (!Object.hasOwn(value, req) || value[req] === undefined)) errors.push(`${path}.${req}: missing required property`);
    }
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(props, key)) {
        if (isPlain(props[key])) checkNode(props[key] as JsonSchemaObject, value[key], defs, `${path}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key}: unexpected property`);
      } else if (isPlain(schema.additionalProperties)) {
        checkNode(schema.additionalProperties, value[key], defs, `${path}.${key}`, errors);
      }
    }
  }
}

export function validateAgainstSchema(schema: JsonSchemaObject, value: unknown): SchemaCheckResult {
  const defs = isPlain(schema.$defs) ? schema.$defs : {};
  const errors: string[] = [];
  checkNode(schema, value, defs, "$", errors);
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
