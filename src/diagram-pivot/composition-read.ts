import { FOCUS_COMPOSITION_PIN, FOCUS_COMPOSITION_SCHEMA } from "./composition-schema.js";
import { invalid, isRecord, missing, refuse } from "./check-internal.js";
import type { CodecDiagnostic, CompositionPin, Refused } from "./port.js";

export type { CompositionPin } from "./port.js";

export type CompositionRun =
  | { readonly kind: "plain" | "strong" | "emphasis"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly href: string };

export type CompositionBlock = {
  readonly sectionId: string;
  readonly splitPoints?: readonly number[];
} & (
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "paragraph"; readonly runs: readonly CompositionRun[] }
  | { readonly kind: "list"; readonly items: readonly string[] }
  | { readonly kind: "table"; readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: "diagram"; readonly frame: string }
  | { readonly kind: "references"; readonly citationRefs: readonly string[] }
);

export interface CompositionPage {
  readonly id: string;
  readonly role: "title" | "stakes" | "question" | "diagram" | "outcome" | "trace" | "references";
  readonly blocks: readonly CompositionBlock[];
}

export interface CheckedComposition {
  readonly status: "ok";
  readonly pages: readonly CompositionPage[];
}

// Only the vocabulary used by focus-composition/1. Both anyOfs discriminate
// on kind, every object is closed, and only integer arrays require uniqueness.
interface Rule {
  type?: string;
  properties?: Record<string, Rule | undefined>;
  required?: string[];
  anyOf?: Rule[];
  items?: Rule;
  uniqueItems?: boolean;
  const?: string;
  enum?: string[];
  minLength?: number;
  minimum?: number;
}

class Failure {
  constructor(readonly diagnostic: CodecDiagnostic) {}
}

function matches(rule: Rule, value: unknown): boolean {
  return typeof value === "string" && (rule.const === value || rule.enum?.includes(value) === true);
}

// Take only own data fields, so a getter cannot substitute an unchecked value.
function field(object: object, key: string, path: string, undefinedIsMissing = false): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor) throw new Failure(missing(path, `${key} is required`));
  if (!descriptor.enumerable || !("value" in descriptor)) throw new Failure(invalid(path, "expected a JSON field"));
  if (undefinedIsMissing && descriptor.value === undefined) throw new Failure(missing(path, key + " is required"));
  return descriptor.value;
}

function readObject(rule: Rule, value: unknown, path: string, request: boolean) {
  if (!isRecord(value)) throw new Failure(invalid(path, "expected an object"));
  if (rule.anyOf) {
    const kind = field(value, "kind", path + ".kind", request);
    const branch = rule.anyOf.find(option => matches(option.properties!.kind!, kind));
    if (!branch) throw new Failure(invalid(path + ".kind", "unknown composition kind"));
    rule = branch;
  }
  const result: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") throw new Failure(invalid(path, "expected a JSON property name"));
    const child = /^[a-zA-Z_]\w*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
    if (!Object.hasOwn(rule.properties!, key)) throw new Failure(invalid(child, "unknown composition field"));
    const input = field(value, key, child, request && rule.required!.includes(key));
    result[key] = read(rule.properties![key]!, input, child, request);
  }
  for (const key of rule.required!) {
    if (!Object.hasOwn(result, key)) throw new Failure(missing(`${path}.${key}`, `${key} is required`));
  }
  return Object.freeze(result);
}

function readArray(rule: Rule, value: unknown, path: string, request: boolean) {
  if (!Array.isArray(value)) throw new Failure(invalid(path, "expected an array"));
  const result: unknown[] = [];
  const seen = rule.uniqueItems ? new Set<unknown>() : undefined;
  for (let i = 0; i < value.length; i++) {
    const child = `${path}[${i}]`;
    const item = read(rule.items!, field(value, String(i), child), child, request);
    if (seen?.has(item)) throw new Failure(invalid(child, "duplicate split point"));
    seen?.add(item);
    result.push(item);
  }
  if (Reflect.ownKeys(value).length !== result.length + 1) throw new Failure(invalid(path, "extra array field"));
  return Object.freeze(result);
}

function read(rule: Rule, value: unknown, path: string, request: boolean): unknown {
  if (rule.anyOf || rule.type === "object") return readObject(rule, value, path, request);
  if (rule.type === "array") return readArray(rule, value, path, request);
  if (rule.type === "integer") {
    if (typeof value === "number" && Number.isInteger(value) && value >= rule.minimum!) return value;
    throw new Failure(invalid(path, "expected a positive integer"));
  }
  if (rule.type === "string") {
    if (typeof value === "string" && value.length >= (rule.minLength ?? 0)) return value;
    throw new Failure(invalid(path, rule.minLength ? "expected a non-empty string" : "expected a string"));
  }
  if (matches(rule, value)) return value;
  throw new Failure(invalid(path, "unknown composition role or kind"));
}

// Only the request contract treats explicitly undefined required inputs as missing.
// A forged checked composition still fails the planner's structural recheck as invalid.
export function readComposition(
  value: unknown, pin: CompositionPin, context: "request" | "standalone" = "standalone",
): CheckedComposition | Refused {
  try {
    for (const key of ["id", "version", "contentDigest"] as const) {
      if (!isRecord(pin) || Object.getOwnPropertyDescriptor(pin, key)?.value !== FOCUS_COMPOSITION_PIN[key]) {
        return refuse([{
          kind: "refused", code: "codec-contract-unsupported", path: `$.pin.${key}`,
          message: "expected the published focus-composition/1 pin",
        }]);
      }
    }
    const { pages } = readObject(FOCUS_COMPOSITION_SCHEMA, value, "$", context === "request");
    return Object.freeze({ status: "ok", pages: pages as readonly CompositionPage[] });
  } catch (error) {
    return refuse([error instanceof Failure ? error.diagnostic : invalid("$", "unreadable composition")]);
  }
}
