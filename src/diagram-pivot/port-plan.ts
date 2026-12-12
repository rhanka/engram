// engram.codec-port/0.1 — transport shapes: operations, plans, results.
// Design: NOTE-diagram-pivot.r4.md §4, r5 §4 (idempotencyKey required, resolved
// gains `after`), ERRATUM-r5.1 M1/M5.
import type { CodecReport, CodecState, Diags } from "./port.js";

export type Effect = "read" | "create" | "update" | "delete";
export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";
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
export type Resolution = "read-again" | "abandon";

export type OpResult = { readonly opId: string; readonly idempotencyKey: string } & (
  | { readonly outcome: "done"; readonly status: number; readonly response: unknown }
  | { readonly outcome: "failed"; readonly status: number }
  | { readonly outcome: "unknown" }
  | { readonly outcome: "resolved"; readonly decision: Resolution; readonly after: number }
);

export interface ApplyResult {
  readonly state: CodecState;
  readonly next: readonly CodecOperation[];
  readonly blocked: Diags;
  readonly status: "running" | "blocked" | "done";
  /** Present when a `done` result was read (r5 §4). */
  readonly report?: CodecReport;
}
