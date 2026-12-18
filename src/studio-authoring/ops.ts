import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { PlanContext, EditDiagnostic } from "./mirror.js";
import type { Ends, Fields, Scalar } from "./ontology.js";

export const id = "engram.ontology-authoring@1";
type Create = { id: string; type: string; attributes: Fields };
export type Operation =
  | (Create & { op: "addEntity" })
  | (Create & Ends & { op: "connect" })
  | { op: "setAttribute" | "test"; id: string; field: string; value: Scalar };

export function diagnostic(c: PlanContext, code: string, path: string, refs: string[]): EditDiagnostic {
  return { opIndex: c.opIndex, code, path, refs, severity: "error",
    message: `Ontology check failed (${code}) at ${path}.`,
    recovery: "Refresh the binding and correct the indicated field before retrying." };
}

export class OntologyRefusal extends LinkedRefusal {
  readonly kind = "refused";
  constructor(readonly diagnostics: EditDiagnostic[]) { super("invalid_input"); }
}
export function refuse(c: PlanContext, code: string, path: string, ...refs: string[]) {
  return new OntologyRefusal([diagnostic(c, code, path, refs)]);
}

// Core has already checked JSON ingress, budgets and the closed batch envelope.
const text = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const entity = (x: unknown) => text(x) && /^entity:[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x);
const relation = (x: unknown) => text(x) && /^relation:[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x);
const scalar = (x: unknown) => typeof x === "string" || typeof x === "boolean" || Number.isFinite(x);
const record = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === "object" && !Array.isArray(x);

function operation(x: unknown): x is Operation {
  if (!record(x)) return false;
  const { op, id, type, attributes, field, value, source, target, sourceRole, targetRole } = x;
  const size = Object.keys(x).length;
  if (op === "setAttribute" || op === "test")
    return size === 4 && (entity(id) || relation(id)) && text(field) && scalar(value);
  if (!text(type) || !record(attributes) || !Object.values(attributes).every(scalar)) return false;
  if (op === "addEntity") return size === 4 && entity(id);
  return op === "connect" && size === 8 && relation(id) && entity(source) && entity(target)
    && text(sourceRole) && text(targetRole);
}

export function decode(value: unknown, c: PlanContext) {
  if (c.profile !== "generic@2") return refuse(c, "profile-mismatch", "profile");
  if (c.extensions?.length !== 1 || c.extensions[0] !== id) return refuse(c, "extension-mismatch", "extensions");
  return operation(value) ? value : refuse(c, "invalid-operation", "op");
}
