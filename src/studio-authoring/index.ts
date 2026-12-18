import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { EditExtension } from "./mirror.js";
import { decode, id, type Operation } from "./ops.js";
import { lower } from "./lower.js";
import { validateOntology } from "./validate.js";

export * from "./ops.js";
export * from "./identity.js";
export * from "./lower.js";
export * from "./validate.js";
export type * from "./mirror.js";
export type * from "./ontology.js";

// Only trusted composition roots supply verified pins.
export function extension(schemaDigest: string, buildDigest: string): EditExtension<Operation> {
  return { id, schemaDigest, buildDigest, decode, lower, validate: validateOntology };
}

// Compare raw asset digests computed independently by the trusted host.
export function verifyAsset(actual: string, expected: string): void {
  if (actual !== expected) throw new LinkedRefusal("integrity_failure");
}
