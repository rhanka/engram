import { LinkedRefusal } from "../../../src/retrieval/linked/refusal.ts";

export function check(ok) {
  if (!ok) throw new LinkedRefusal("invalid_input");
}
export function active(signal) {
  if (signal.aborted) throw new LinkedRefusal("cancellation");
}
export const text = v => typeof v === "string" && v.length > 0;
export const count = n => Number.isSafeInteger(n) && n >= 0;
export const strings = v => Array.isArray(v) && v.every(text);
export const schema = (value, name) => [`engram_${name}_v1`, `graphify_${name}_v1`].includes(value);
export const compact = data => Object.fromEntries(Object.entries(data).filter(([,v]) => v != null));
