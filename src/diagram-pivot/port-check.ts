// engram.codec-port/0.1 — plan and result check shapes.
// r5 §5.1: an `opId` is `op1` + 26 base32 characters, an execution key `ik1` +
// 26; r4 §7.2 bounds a pull at 500 pages.
import type { Refused } from "./port.js";
import type { CodecOperation, DeferredOperation } from "./port-plan.js";

export const PULL_PAGE_BOUND = 500;
export const PLAN_ID_PATTERN = /^op1[a-z2-7]{26}$/;
export const IDEMPOTENCY_KEY_PATTERN = /^ik1[a-z2-7]{26}$/;

export interface PlanCheckInput {
  readonly operations: readonly CodecOperation[];
  readonly deferred: readonly DeferredOperation[];
}

export type CheckResult = { readonly status: "ok" } | Refused;
