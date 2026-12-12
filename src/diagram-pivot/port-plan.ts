// engram.codec-port/0.1 — transport shapes: operations, plans, results.
// Design: NOTE-diagram-pivot.r4.md §4, r5 §4 (idempotencyKey required, resolved
// gains `after`), ERRATUM-r5.1 M1/M5.
import type { CodecReport, CodecState, Diags } from "./port.js";

/** Closed effect vocabulary; an effect outside it is refused by `plan-check`. */
export const EFFECTS = Object.freeze(["read", "create", "update", "delete"] as const);
export type Effect = (typeof EFFECTS)[number];

/** Closed method vocabulary; r3 §3 guarantee 5 fixes the pairs. */
export const HTTP_METHODS = Object.freeze(["GET", "POST", "PATCH", "DELETE"] as const);
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type Step = "create" | "update" | "delete" | "adopt" | "verify" | "pull";

/** r3 §3 guarantee 5: the closed method-to-effect table; no other pair is legal. */
export const EFFECT_METHOD = Object.freeze({
  read: "GET",
  create: "POST",
  update: "PATCH",
  delete: "DELETE",
} as const);

export interface CodecOperation {
  readonly opId: string;
  readonly effect: Effect;
  readonly method: HttpMethod;
  readonly path: string;
  readonly body?: unknown;
  readonly idempotencyKey: string;
  readonly dependsOn: readonly string[];
  readonly batchable: boolean;
}

/** Announced by the plan, issued complete by `applyResults.next` (G-EN-D). */
export type DeferredOperation = Pick<CodecOperation, "opId" | "effect" | "dependsOn">;

export interface Plan {
  readonly status: "ok";
  readonly operations: readonly CodecOperation[];
  readonly deferred: readonly DeferredOperation[];
  readonly state: CodecState;
  readonly report: CodecReport;
}

export type Outcome = "done" | "failed" | "unknown" | "resolved";
export const OUTCOMES = Object.freeze(["done", "failed", "unknown", "resolved"] as const);

export type Resolution = "read-again" | "abandon";
export const RESOLUTIONS = Object.freeze(["read-again", "abandon"] as const);

/** The exact field set of each outcome: a result carries no other field. The
 * table is frozen at every level, so no caller can retarget `checkResults` at run
 * time by pushing into one of the lists. */
export const RESULT_FIELDS = Object.freeze({
  done: Object.freeze(["idempotencyKey", "opId", "outcome", "response", "status"] as const),
  failed: Object.freeze(["idempotencyKey", "opId", "outcome", "status"] as const),
  unknown: Object.freeze(["idempotencyKey", "opId", "outcome"] as const),
  resolved: Object.freeze(["after", "decision", "idempotencyKey", "opId", "outcome"] as const),
} as const);

/** Each outcome is closed in the type as it is in `RESULT_FIELDS`: no other
 * field is assignable to it. */
export type OpResult = { readonly opId: string; readonly idempotencyKey: string } & (
  | {
    readonly outcome: "done";
    readonly status: number;
    readonly response: unknown;
    readonly decision?: never;
    readonly after?: never;
  }
  | { readonly outcome: "failed"; readonly status: number; readonly response?: never; readonly decision?: never; readonly after?: never }
  | { readonly outcome: "unknown"; readonly status?: never; readonly response?: never; readonly decision?: never; readonly after?: never }
  | { readonly outcome: "resolved"; readonly decision: Resolution; readonly after: number; readonly status?: never; readonly response?: never }
);

export interface ApplyBase {
  readonly state: CodecState;
  readonly next: readonly CodecOperation[];
  readonly blocked: Diags;
}

/** r5 §4: a completion carries its report; no other status carries one. */
export type ApplyResult =
  | (ApplyBase & { readonly status: "running" | "blocked"; readonly report?: never })
  | (ApplyBase & { readonly status: "done"; readonly report: CodecReport });
