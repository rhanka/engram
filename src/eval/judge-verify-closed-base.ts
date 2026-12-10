// EM-J1b2 closed-input primitives (SPEC s5.2): coded refusals, plain-object
// checks and the closed-key checker shared by the verifier boundary checks.
import { isDigest } from "../ontology-guardian/types.js";

export type Rec = Record<string, unknown>;

function fail(code: string, msg: string): never {
  throw Object.assign(new Error(`eval-judge-verify: ${code}: ${msg}`), { code });
}

export function need(cond: unknown, code: string, msg: string): void {
  if (!cond) {
    fail(code, msg);
  }
}

export const isObj = (v: unknown): boolean =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
export const txt = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0 && v === v.trim();
export const dig = (v: unknown): boolean => isDigest(v);
export const digN = (v: unknown): boolean => v === null || isDigest(v);
export const nat = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;

export function checkKeys(value: unknown, required: readonly string[], optional: readonly string[], what: string): Rec {
  need(isObj(value), "closed_input_mismatch", `${what} must be an object`);
  const obj = value as Rec;
  const allowed = [...required, ...optional];
  for (const key of Object.keys(obj)) {
    need(allowed.includes(key), "closed_input_mismatch", `${what}.${key} is not closed`);
  }
  for (const key of required) {
    need(Object.hasOwn(obj, key), "closed_input_mismatch", `${what}.${key} is required`);
  }
  return obj;
}
