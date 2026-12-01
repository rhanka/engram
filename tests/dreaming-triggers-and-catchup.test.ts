import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  computeDreamingArtifactIdempotencyKeyV1,
  computeDreamingPassIdempotencyKeyV1,
  computeDreamingRefusalExtinctionDigestV1,
  computeDreamingScheduleJitterMsV1,
  evaluateDreamingCommitPreconditionV1,
  evaluateDreamingTriggersV1,
} from "../engram-memory/dreaming-triggers.js";
import {
  createDreamingSchedulePolicyV1,
  createGraphSyncBarrierReceiptV1,
} from "../engram-memory/dreaming-contracts.js";

function freeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value as Record<string, unknown>)) freeze(child, seen);
  return Object.freeze(value);
}

function clockAt(iso: string): { now: () => string } {
  return { now: () => iso };
}

const POLICY_BASE = {
  policy_profile_id: "test-profile",
  local_iana_timezone: "UTC",
};

function makePolicy(overrides: Record<string, unknown> = {}): unknown {
  const created = createDreamingSchedulePolicyV1({ ...POLICY_BASE, ...overrides });
  if (created.ok !== true) throw new Error("policy fixture must be valid");
  return JSON.parse(JSON.stringify(created.value));
}

function makeBarrier(overrides: Record<string, unknown> = {}): unknown {
  const base = {
    tenant_id: "tenant-a",
    synced_workspace_ids: ["workspace-a"],
    high_water_cursors: [
      {
        workspace_id: "workspace-a",
        through_cursor: "120",
        kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        synced_at: "2026-11-14T09:00:00.000Z",
      },
    ],
    lagging_replica_ids: [],
    kernel_fencing_epoch: 7,
  };
  const created = createGraphSyncBarrierReceiptV1({ ...base, ...overrides });
  if (created.ok !== true) throw new Error("barrier fixture must be valid");
  return JSON.parse(JSON.stringify(created.value));
}

function expectRefusal(
  result: { readonly ok: boolean; readonly refusal?: { readonly code: string; readonly path: string } },
  code: string,
  path: string,
): void {
  expect(result.ok).toBe(false);
  if (result.ok === false) {
    expect(result.refusal!.code).toBe(code);
    expect(result.refusal!.path).toBe(path);
  }
}

function localInput(overrides: Record<string, unknown> = {}): unknown {
  return freeze({
    plane: "embedded-local",
    tenant_id: "tenant-a",
    workspace_id: "workspace-a",
    policy: makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 900000,
    }),
    local_activity: {
      current_journal_cursor: "120",
      noted_turns_since_cursor: 0,
      noted_turn_text_bytes_since_cursor: 0,
      closed_sessions_since_cursor: 0,
      closed_sessions_today: 0,
      last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
    },
    watermarks: {
      nightly: {
        trigger: "nightly",
        deterministic_through_cursor: "100",
        model_synthesis_through_cursor: "100",
        last_completed_window_id: "local-day:2026-11-13",
      },
    },
    ...overrides,
  });
}

describe("dreaming triggers and catch-up", () => {
  it("placeholder", () => {
    expect(1).toBe(1);
  });
});
