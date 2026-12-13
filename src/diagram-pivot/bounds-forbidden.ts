// engram.codec-port/0.1 — what a reader refuses on sight (r4 §7.2 guarantee 7).
// Nine constructs, each named: a document that carries one is refused with
// `codec-read-forbidden` and the construct's own name, never silently skipped.
import type { Refused } from "./port.js";
import { refuse } from "./check-internal.js";

export const READ_FORBIDDEN = Object.freeze([
  "doctype",
  "duplicate-entry",
  "encryption",
  "entity",
  "external-target",
  "multi-disk",
  "overlapping-entry",
  "unsafe-name",
  "xinclude",
] as const);

export type ForbiddenConstruct = (typeof READ_FORBIDDEN)[number];

/** A forbidden construct is `codec-read-forbidden`, naming the construct. */
export function forbiddenRefusal(name: ForbiddenConstruct): Refused {
  if (!(READ_FORBIDDEN as readonly string[]).includes(name)) {
    throw new Error(`unknown forbidden construct: ${String(name)}`);
  }
  return refuse([{
    kind: "refused",
    code: "codec-read-forbidden",
    message: `a reader refuses ${name}`,
    path: "read",
  }]);
}
