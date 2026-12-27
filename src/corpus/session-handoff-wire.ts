import { createHash } from "node:crypto";
import { canonicalBytes } from "../ontology-guardian/canonical-core.js";

export const sessionHeader = ["producer", "scope", "purpose", "policyDigest"] as const;
export const isDigest = (value: unknown): value is string => typeof value === "string" && value.length === 71 && /^sha256:[a-f0-9]{64}$/.test(value);
export const sha256 = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
export const same = (a: unknown, b: unknown) => canonicalBytes(a) === canonicalBytes(b);
export const matchFields = (a: Record<string, unknown>, b: Record<string, unknown>, fields: readonly string[]) =>
  fields.every((field) => same(a[field], b[field]));

export function requireMatch(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Session handoff: ${message}`);
}
