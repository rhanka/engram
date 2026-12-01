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
  it(
    "the local triggers evaluate over an injected clock, keep the saturation " +
      "hysteresis and need no sync barrier",
    () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 60000,
      saturation_token_ratio_threshold: 0.8,
      saturation_min_turn_delta: 8,
      saturation_min_byte_delta: 16384,
    }) as { readonly policy_digest: string };
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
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
      context_saturation_event: {
        session_id: "session-a",
        event_recorded: true,
        extraction_sweep_scheduled: true,
        observed_token_ratio: 0.85,
        through_ordinal: 10,
        event_cursor: "110",
        turns_since_last_saturation: 7,
        bytes_since_last_saturation: 100,
        last_saturation_ordinal: 5,
      },
    });
    const first = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(first.ok).toBe(true);
    if (first.ok === true) {
      expect(first.value.scheduled_passes.length).toBe(1);
      expect(first.value.scheduled_passes[0]!.trigger).toBe("nightly");
      expect(first.value.empty_window_receipts).toEqual([]);
    }
    const below = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(below.ok).toBe(true);
    if (below.ok === true) {
      const sat = below.value.scheduled_passes.filter((p) => p.trigger === "context-saturation");
      expect(sat).toEqual([]);
    }
    const met = freeze({
      ...(input as Record<string, unknown>),
      context_saturation_event: {
        ...(input as Record<string, unknown>).context_saturation_event as Record<string, unknown>,
        turns_since_last_saturation: 8,
      },
    });
    const second = evaluateDreamingTriggersV1(met, clockAt("2026-11-14T09:00:00.000Z"));
    expect(second.ok).toBe(true);
    if (second.ok === true) {
      const sat = second.value.scheduled_passes.filter((p) => p.trigger === "context-saturation");
      expect(sat.length).toBe(1);
      expect(sat[0]!.canonical_window_id).toBe("sat:session-a:10");
    }
    const withBarrier = freeze({
      ...(input as Record<string, unknown>),
      sync_barrier: makeBarrier(),
    });
    expectRefusal(
      evaluateDreamingTriggersV1(withBarrier, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_PLANE_TRIGGER_MISMATCH",
      "trigger.sync_barrier",
    );
  });

  it(
    "mid-day fires on 24 noted turns, on 65,536 bytes of noted turn text, " +
      "or on one closed session since the cursor",
    () => {
    const basePolicy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      local_midday_window_hours: [12, 14],
      min_quiescence_before_scheduled_ms: 60000,
    });
    const baseActivity = {
      current_journal_cursor: "200",
      closed_sessions_today: 0,
      last_interactive_activity_at: "2026-11-14T12:00:00.000Z",
    };
    const watermarks = {
      nightly: {
        trigger: "nightly",
        deterministic_through_cursor: "200",
        model_synthesis_through_cursor: "200",
        last_completed_window_id: "local-day:2026-11-14",
      },
      midday: {
        trigger: "mid-day",
        deterministic_through_cursor: "190",
        model_synthesis_through_cursor: "190",
      },
    };
    const byTurns = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy: basePolicy,
      local_activity: {
        ...baseActivity,
        noted_turns_since_cursor: 24,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
      },
      watermarks,
    });
    const r1 = evaluateDreamingTriggersV1(byTurns, clockAt("2026-11-14T13:00:00.000Z"));
    expect(r1.ok).toBe(true);
    if (r1.ok === true) {
      expect(r1.value.scheduled_passes.map((p) => p.trigger)).toEqual(["mid-day"]);
    }
    const byBytes = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy: basePolicy,
      local_activity: {
        ...baseActivity,
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 65536,
        closed_sessions_since_cursor: 0,
      },
      watermarks,
    });
    const r2 = evaluateDreamingTriggersV1(byBytes, clockAt("2026-11-14T13:00:00.000Z"));
    expect(r2.ok).toBe(true);
    if (r2.ok === true) {
      expect(r2.value.scheduled_passes.map((p) => p.trigger)).toEqual(["mid-day"]);
    }
    const byClosed = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy: basePolicy,
      local_activity: {
        ...baseActivity,
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 1,
      },
      watermarks,
    });
    const r3 = evaluateDreamingTriggersV1(byClosed, clockAt("2026-11-14T13:00:00.000Z"));
    expect(r3.ok).toBe(true);
    if (r3.ok === true) {
      expect(r3.value.scheduled_passes.map((p) => p.trigger)).toEqual(["mid-day"]);
    }
    const below = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy: basePolicy,
      local_activity: {
        ...baseActivity,
        noted_turns_since_cursor: 23,
        noted_turn_text_bytes_since_cursor: 65535,
        closed_sessions_since_cursor: 0,
      },
      watermarks,
    });
    const r4 = evaluateDreamingTriggersV1(below, clockAt("2026-11-14T13:00:00.000Z"));
    expect(r4.ok).toBe(true);
    if (r4.ok === true) {
      expect(r4.value.scheduled_passes).toEqual([]);
    }
  });

  it("context-saturation fires once the event is recorded and the extraction sweep is scheduled", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      min_quiescence_before_scheduled_ms: 60000,
      saturation_token_ratio_threshold: 0.8,
      saturation_min_turn_delta: 8,
      saturation_min_byte_delta: 16384,
    });
    const base = {
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "130",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "130",
          model_synthesis_through_cursor: "130",
          last_completed_window_id: "local-day:2026-11-14",
        },
      },
    };
    const fired = freeze({
      ...base,
      context_saturation_event: {
        session_id: "session-a",
        event_recorded: true,
        extraction_sweep_scheduled: true,
        observed_token_ratio: 0.8,
        through_ordinal: 7,
        event_cursor: "120",
        turns_since_last_saturation: 8,
        bytes_since_last_saturation: 0,
      },
    });
    const r1 = evaluateDreamingTriggersV1(fired, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r1.ok).toBe(true);
    if (r1.ok === true) {
      expect(r1.value.scheduled_passes.map((p) => p.trigger)).toEqual(["context-saturation"]);
      expect(r1.value.scheduled_passes[0]!.canonical_window_id).toBe("sat:session-a:7");
    }
    const noEvent = freeze({ ...base });
    const r2 = evaluateDreamingTriggersV1(noEvent, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r2.ok).toBe(true);
    if (r2.ok === true) {
      expect(r2.value.scheduled_passes).toEqual([]);
    }
    const noSweep = freeze({
      ...base,
      context_saturation_event: {
        session_id: "session-a",
        event_recorded: true,
        extraction_sweep_scheduled: false,
        observed_token_ratio: 0.9,
        through_ordinal: 7,
        event_cursor: "120",
        turns_since_last_saturation: 50,
        bytes_since_last_saturation: 50000,
      },
    });
    const r3 = evaluateDreamingTriggersV1(noSweep, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r3.ok).toBe(true);
    if (r3.ok === true) {
      expect(r3.value.scheduled_passes).toEqual([]);
    }
  });

  it("the remote triggers fail closed without a valid barrier receipt", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const base = {
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
    };
    const absent = freeze({ ...base });
    expectRefusal(
      evaluateDreamingTriggersV1(absent, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "MISSING_GRAPH_SYNC_BARRIER",
      "trigger.sync_barrier",
    );
    const withNull = freeze({ ...base, sync_barrier: null });
    expectRefusal(
      evaluateDreamingTriggersV1(withNull, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "MISSING_GRAPH_SYNC_BARRIER",
      "trigger.sync_barrier",
    );
    const withUndef = { ...base, sync_barrier: undefined };
    expectRefusal(
      evaluateDreamingTriggersV1(withUndef, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.sync_barrier",
    );
    const withUnknown = freeze({ ...base, sync_barrier: "unknown" });
    expectRefusal(
      evaluateDreamingTriggersV1(withUnknown, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "MISSING_GRAPH_SYNC_BARRIER",
      "trigger.sync_barrier",
    );
    const tampered = makeBarrier() as Record<string, unknown>;
    const badDigest = freeze({
      ...base,
      sync_barrier: {
        ...tampered,
        barrier_digest:
          "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badDigest, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "MISSING_GRAPH_SYNC_BARRIER",
      "trigger.sync_barrier",
    );
  });

  it(
    "missed local and remote windows coalesce into one catch-up pass each, " +
      "and a span with no event gives an empty-window receipt with no model call",
    () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 60000,
    });
    const localCatchup = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "150",
        noted_turns_since_cursor: 5,
        noted_turn_text_bytes_since_cursor: 1000,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "local-day:2026-11-11",
        },
        midday: {
          trigger: "mid-day",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "local-midday:2026-11-12",
        },
      },
    });
    const lr = evaluateDreamingTriggersV1(localCatchup, clockAt("2026-11-14T09:00:00.000Z"));
    expect(lr.ok).toBe(true);
    if (lr.ok === true) {
      const nightly = lr.value.scheduled_passes.filter((p) => p.trigger === "nightly");
      expect(nightly.length).toBe(1);
      expect(nightly[0]!.is_catchup).toBe(true);
      expect(nightly[0]!.coalesced_window_ids.length).toBe(3);
      expect(lr.value.superseded_windows).toEqual([
        { trigger: "mid-day", window_id: "local-midday:2026-11-13", reason: "superseded_by_nightly" },
        { trigger: "mid-day", window_id: "local-midday:2026-11-14", reason: "superseded_by_nightly" },
      ]);
    }
    const localEmpty = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "100",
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
          last_completed_window_id: "local-day:2026-11-10",
        },
      },
    });
    const le = evaluateDreamingTriggersV1(localEmpty, clockAt("2026-11-14T09:00:00.000Z"));
    expect(le.ok).toBe(true);
    if (le.ok === true) {
      expect(le.value.scheduled_passes).toEqual([]);
      expect(le.value.empty_window_receipts.length).toBe(1);
      expect(le.value.empty_window_receipts[0]!.model_calls).toBe(0);
    }
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "200",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const remoteCatchup = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W40",
        },
      },
    });
    const rr = evaluateDreamingTriggersV1(remoteCatchup, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rr.ok).toBe(true);
    if (rr.ok === true) {
      expect(rr.value.scheduled_passes.length).toBe(1);
      expect(rr.value.scheduled_passes[0]!.is_catchup).toBe(true);
    }
  });

  it("each input is read once and never throws past the entry", () => {
    const valid = localInput();
    const throwingProxy = new Proxy(valid as Record<string, unknown>, {
      getOwnPropertyDescriptor() {
        throw new Error("proxy boom");
      },
      ownKeys() {
        throw new Error("proxy boom");
      },
      getPrototypeOf() {
        throw new Error("proxy boom");
      },
    });
    const r1 = evaluateDreamingTriggersV1(throwingProxy, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r1.ok).toBe(false);
    const withGetter = {
      ...(valid as Record<string, unknown>),
      tenant_id: undefined,
    };
    Object.defineProperty(withGetter, "tenant_id", {
      enumerable: true,
      configurable: true,
      get() {
        throw new Error("getter boom");
      },
    });
    const r2 = evaluateDreamingTriggersV1(withGetter, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r2.ok).toBe(false);
    const { proxy, revoke } = Proxy.revocable(valid, {});
    revoke();
    const r3 = evaluateDreamingTriggersV1(proxy, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r3.ok).toBe(false);
    const badClock = {
      now() {
        throw new Error("clock boom");
      },
    };
    const r4 = evaluateDreamingTriggersV1(valid, badClock);
    expect(r4.ok).toBe(false);
    if (r4.ok === false) {
      expect(r4.refusal.code).toBe("DREAMING_INVALID_CLOCK");
    }
  });

  it("absent, null, undefined and unknown tenant ids are four distinct inputs", () => {
    const base = localInput() as Record<string, unknown>;
    const tmpAbsent = { ...base };
    delete tmpAbsent.tenant_id;
    const absent = freeze(tmpAbsent);
    expectRefusal(
      evaluateDreamingTriggersV1(absent, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.tenant_id",
    );
    const withNull = freeze({ ...base, tenant_id: null });
    expectRefusal(
      evaluateDreamingTriggersV1(withNull, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.tenant_id",
    );
    const withUndef = freeze({ ...base, tenant_id: undefined });
    expectRefusal(
      evaluateDreamingTriggersV1(withUndef, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.tenant_id",
    );
    const withUnknown = freeze({ ...base, tenant_id: "unknown" });
    const okRes = evaluateDreamingTriggersV1(withUnknown, clockAt("2026-11-14T09:00:00.000Z"));
    expect(okRes.ok).toBe(true);
  });

  it("symmetric guards hold on both cursors and both fences", () => {
    const detAhead = freeze({
      ...(localInput() as Record<string, unknown>),
      local_activity: {
        current_journal_cursor: "100",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "120",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "local-day:2026-11-13",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(detAhead, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_WATERMARK_AHEAD_OF_CLOCK",
      "trigger.local_activity",
    );
    const synAhead = freeze({
      ...(localInput() as Record<string, unknown>),
      local_activity: {
        current_journal_cursor: "100",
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
          model_synthesis_through_cursor: "120",
          last_completed_window_id: "local-day:2026-11-13",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(synAhead, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_WATERMARK_AHEAD_OF_CLOCK",
      "trigger.local_activity",
    );
    const storageFence = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 8,
      targets: [],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(storageFence) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "FENCE_LOST",
      "commit.live_storage_fencing_epoch",
    );
    const schedFence = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      acquired_scheduler_fencing_epoch: 3,
      live_scheduler_fencing_epoch: 4,
      targets: [],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(schedFence) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "FENCE_LOST",
      "commit.live_scheduler_fencing_epoch",
    );
  });

  it("idempotency keys, jitter and commit preconditions are deterministic and closed", () => {
    const passBody = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_scope_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      trigger: "nightly",
      canonical_window_id: "local-day:2026-11-14",
      from_journal_cursor: "100",
      through_journal_cursor: "120",
      policy_digest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    });
    const k1 = computeDreamingPassIdempotencyKeyV1(passBody);
    const k2 = computeDreamingPassIdempotencyKeyV1(passBody);
    expect(k1).toEqual(k2);
    expect(k1.ok).toBe(true);
    if (k1.ok === true) {
      expect(k1.value).toBe("idem:dream:v1:3b1910f3265d323c1a496131e5f85963cea2b89e2c4a52173e0eaf1e1258c316");
    }
    const artifactBody = freeze({
      pass_idempotency_key: "idem:dream:v1:3b1910f3265d323c1a496131e5f85963cea2b89e2c4a52173e0eaf1e1258c316",
      artifact_kind: "recall-boost",
      canonical_subject_key: "c0",
      sorted_citation_digests: [
        "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      ],
    });
    const a1 = computeDreamingArtifactIdempotencyKeyV1(artifactBody);
    expect(a1.ok).toBe(true);
    if (a1.ok === true) {
      expect(a1.value).toBe("idem:dream-item:v1:9b2b1f3296cba2a9056a775ab52e0856d623190eb39310674261d6c444e3d38a");
    }
    const extinctionBody = freeze({
      target_domain: "d",
      canonical_subject_key: "c0",
      sorted_citation_digests: [
        "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      ],
      track_template_version: "v1",
    });
    const e1 = computeDreamingRefusalExtinctionDigestV1(extinctionBody);
    expect(e1.ok).toBe(true);
    if (e1.ok === true) {
      expect(e1.value).toBe("sha256:3f6915b430ba6cc70363287f4f5d44d6bf3ce47852774e083804ad6c90c4be85");
    }
    const badFrom = freeze({ ...passBody, from_journal_cursor: "130", through_journal_cursor: "120" });
    expectRefusal(
      computeDreamingPassIdempotencyKeyV1(badFrom) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_CURSOR_REGRESSION",
      "pass_key.from_journal_cursor",
    );
    const jitterIn = freeze({
      tenant_id: "tenant-a",
      workspace_scope_key: "workspace-a",
      trigger: "weekly",
      max_schedule_jitter_ms: 3600000,
    });
    const j1 = computeDreamingScheduleJitterMsV1(jitterIn);
    const j2 = computeDreamingScheduleJitterMsV1(jitterIn);
    expect(j1).toEqual(j2);
    expect(j1.ok).toBe(true);
    if (j1.ok === true) expect(j1.value.jitter_ms).toBe(175980);
    const trackBad = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      targets: [{ record_id: "r1", operation: "mutate", track_controlled: true }],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(trackBad) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "TRACK_CONTROLLED_IMMUTABLE",
      "commit.targets[0].operation",
    );
    const dropCase = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      targets: [],
      candidates: [
        {
          candidate_id: "c1",
          citations: [
            { source_record_id: "s1", live_status: "tombstoned", deny_list_matched: false },
            { source_record_id: "s2", live_status: "active", deny_list_matched: true },
          ],
        },
        {
          candidate_id: "c2",
          citations: [{ source_record_id: "s3", live_status: "active", deny_list_matched: false }],
        },
      ],
    });
    const dc = evaluateDreamingCommitPreconditionV1(dropCase);
    expect(dc.ok).toBe(true);
    if (dc.ok === true) {
      expect(dc.value).toEqual({
        admitted_candidate_ids: ["c2"],
        dropped_candidates: [
          {
            candidate_id: "c1",
            reason: "omitted_source_invalidated",
            invalidated_source_record_ids: ["s1", "s2"],
          },
        ],
      });
    }
  });

  it("absent and undefined barriers fail closed with distinct reasons", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const base = {
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
    };
    const absent = freeze({ ...base });
    const rAbsent = evaluateDreamingTriggersV1(absent, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rAbsent.ok).toBe(false);
    if (rAbsent.ok === false) {
      expect(rAbsent.refusal).toEqual({
        code: "MISSING_GRAPH_SYNC_BARRIER",
        path: "trigger.sync_barrier",
        message: "barrier absent",
      });
    }
    const undef = { ...base, sync_barrier: undefined };
    const rUndef = evaluateDreamingTriggersV1(undef, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rUndef.ok).toBe(false);
    if (rUndef.ok === false) {
      expect(rUndef.refusal).toEqual({
        code: "DREAMING_INVALID_SCHEMA",
        path: "trigger.sync_barrier",
        message: "trigger.sync_barrier must be valid JSON data",
      });
    }
  });

  it("late-sync caps amended windows per cycle", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      max_late_sync_revisions_per_window: 3,
      max_amended_windows_per_cycle: 2,
    });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "500",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const slices = [40, 41, 42].map((w) => ({
      base_window_id: `iso-week:2026-W${w}`,
      previous_revision: 0,
      prior_through_cursor: "100",
      new_through_cursor: "150",
      admitted_record_count: 1,
      window_closed_at: `2026-10-${w - 30}T00:00:00.000Z`,
    }));
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["late-sync-amendment"],
      sync_barrier: barrier,
      late_sync_slices: slices,
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes.length).toBe(2);
      expect(res.value.absorbed_windows.length).toBe(1);
      expect(res.value.absorbed_windows[0]!.reason).toBe("cycle_window_cap_exceeded");
    }
  });

  it("quiescence uses the injected policy threshold, not a default", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 60000,
    });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "150",
        noted_turns_since_cursor: 5,
        noted_turn_text_bytes_since_cursor: 1000,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:58:20.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "local-day:2026-11-13",
        },
      },
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes.length).toBe(1);
    }
  });

  it("late-sync coalesces slices and caps windows, and time comes only from the clock", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      max_late_sync_revisions_per_window: 3,
      max_amended_windows_per_cycle: 2,
    });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "300",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const slices = [
      {
        base_window_id: "iso-week:2026-W40",
        previous_revision: 0,
        prior_through_cursor: "100",
        new_through_cursor: "150",
        admitted_record_count: 2,
        window_closed_at: "2026-10-12T00:00:00.000Z",
      },
      {
        base_window_id: "iso-week:2026-W40",
        previous_revision: 0,
        prior_through_cursor: "120",
        new_through_cursor: "160",
        admitted_record_count: 3,
        window_closed_at: "2026-10-12T01:00:00.000Z",
      },
    ];
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["late-sync-amendment"],
      sync_barrier: barrier,
      late_sync_slices: slices,
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes.length).toBe(1);
      expect(res.value.scheduled_passes[0]!.canonical_window_id).toBe("iso-week:2026-W40:rev1");
      expect(res.value.scheduled_passes[0]!.coalesced_slice_count).toBe(2);
      expect(res.value.scheduled_passes[0]!.total_admitted_records).toBe(5);
    }
    const early = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T08:00:00.000Z"));
    const late = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T10:00:00.000Z"));
    expect(early.ok).toBe(true);
    expect(late.ok).toBe(true);
    if (early.ok === true && late.ok === true) {
      expect(early.value.evaluated_at).toBe("2026-11-14T08:00:00.000Z");
      expect(late.value.evaluated_at).toBe("2026-11-14T10:00:00.000Z");
    }
  });

  it("mid-day burst is independent of the hit; absent last_pass_at never bursts (S3:269-270)", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      local_midday_window_hours: [12, 14],
      min_quiescence_before_scheduled_ms: 60000,
    });
    const baseActivity = {
      current_journal_cursor: "200",
      noted_turns_since_cursor: 0,
      noted_turn_text_bytes_since_cursor: 0,
      closed_sessions_since_cursor: 0,
      closed_sessions_today: 3,
      last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
    };
    const nightlyWin = {
      trigger: "nightly",
      deterministic_through_cursor: "200",
      model_synthesis_through_cursor: "200",
      last_completed_window_id: "local-day:2026-11-14",
    };
    const middayWin = {
      trigger: "mid-day",
      deterministic_through_cursor: "190",
      model_synthesis_through_cursor: "190",
      last_completed_window_id: "local-midday:2026-11-13",
    };
    const recent = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: baseActivity,
      watermarks: {
        nightly: { ...nightlyWin, last_pass_at: "2026-11-14T08:30:00.000Z" },
        midday: { ...middayWin, last_pass_at: "2026-11-14T08:30:00.000Z" },
      },
    });
    // Kills mutant `clockMs - 0`: 30 min since the stored pass is below the 4 h burst threshold,
    // and 09:00 UTC is outside the 12:00-14:00 window, so no mid-day pass may fire.
    const rRecent = evaluateDreamingTriggersV1(recent, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rRecent.ok).toBe(true);
    if (rRecent.ok === true) {
      expect(rRecent.value.scheduled_passes.filter((p) => p.trigger === "mid-day")).toEqual([]);
    }
    const absent = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: baseActivity,
      watermarks: { nightly: nightlyWin, midday: middayWin },
    });
    // Kills mutant that fires the burst when no stored pass exists: absent last_pass_at never bursts.
    const rAbsent = evaluateDreamingTriggersV1(absent, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rAbsent.ok).toBe(true);
    if (rAbsent.ok === true) {
      expect(rAbsent.value.scheduled_passes.filter((p) => p.trigger === "mid-day")).toEqual([]);
    }
    const old = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: baseActivity,
      watermarks: {
        nightly: { ...nightlyWin, last_pass_at: "2026-11-14T04:00:00.000Z" },
        midday: { ...middayWin, last_pass_at: "2026-11-14T04:00:00.000Z" },
      },
    });
    const rOld = evaluateDreamingTriggersV1(old, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rOld.ok).toBe(true);
    if (rOld.ok === true) {
      const burst = rOld.value.scheduled_passes.filter((p) => p.trigger === "mid-day");
      expect(burst.length).toBe(1);
      expect(burst[0]!.trigger_reason).toBe("inter_session_burst");
    }
    const inWindowBurst = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: baseActivity,
      watermarks: {
        nightly: { ...nightlyWin, last_pass_at: "2026-11-14T08:00:00.000Z" },
        midday: { ...middayWin, last_pass_at: "2026-11-14T08:00:00.000Z" },
      },
    });
    const rInWindow = evaluateDreamingTriggersV1(inWindowBurst, clockAt("2026-11-14T13:00:00.000Z"));
    expect(rInWindow.ok).toBe(true);
    if (rInWindow.ok === true) {
      const burst = rInWindow.value.scheduled_passes.filter((p) => p.trigger === "mid-day");
      expect(burst.length).toBe(1);
      expect(burst[0]!.trigger_reason).toBe("inter_session_burst");
    }
    const exact = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: baseActivity,
      watermarks: {
        nightly: { ...nightlyWin, last_pass_at: "2026-11-14T05:00:00.000Z" },
        midday: { ...middayWin, last_pass_at: "2026-11-14T05:00:00.000Z" },
      },
    });
    const rExact = evaluateDreamingTriggersV1(exact, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rExact.ok).toBe(true);
    if (rExact.ok === true) {
      const burst = rExact.value.scheduled_passes.filter((p) => p.trigger === "mid-day");
      expect(burst.length).toBe(1);
      expect(burst[0]!.trigger_reason).toBe("inter_session_burst");
    }
  });

  it("remote sync uses the selected workspace cursor and refuses an absent workspace", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a", "workspace-b"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "100",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
        {
          workspace_id: "workspace-b",
          through_cursor: "500",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W40",
        },
      },
    });
    // Kills mutant that takes max(100, 500) = 500: workspace-a syncs at 100, equal to the
    // watermark, so the span is empty with zero model calls instead of a catch-up pass.
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes).toEqual([]);
      expect(res.value.empty_window_receipts.length).toBe(1);
      expect(res.value.empty_window_receipts[0]!.through_cursor).toBe("100");
    }
    const absentWs = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-absent",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
    });
    expectRefusal(
      evaluateDreamingTriggersV1(absentWs, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "MISSING_GRAPH_SYNC_BARRIER",
      "trigger.sync_barrier",
    );
  });

  it("cross-repository respects the D9 cohort bounds of 3 to 30 workspaces", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const ids = Array.from({ length: 31 }, (_, i) => `workspace-${String(i).padStart(2, "0")}`).sort();
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ids,
      high_water_cursors: ids.map((id) => ({
        workspace_id: id,
        through_cursor: "200",
        kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        synced_at: "2026-11-14T09:00:00.000Z",
      })),
    });
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: ids[0],
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: barrier,
    });
    // Kills mutant that only checks `< 3`: 31 workspaces exceed the D9 `<= 30` bound,
    // so no cross-repository pass may be scheduled.
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes).toEqual([]);
      expect(res.value.empty_window_receipts).toEqual([]);
    }
  });

  it("watermark trigger values are validated, not silently ignored", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 60000,
    });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "200",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: null,
          deterministic_through_cursor: "200",
          model_synthesis_through_cursor: "200",
          last_completed_window_id: "local-day:2026-11-14",
        },
      },
    });
    // Kills mutant that never reads watermark trigger: a null trigger must be refused.
    expectRefusal(
      evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.nightly.trigger",
    );
  });

  it("remote weekly emits spec jitter, offset, not-before and barrier digest", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "200",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const jitterIn = freeze({
      tenant_id: "tenant-a",
      workspace_scope_key: "workspace-a",
      trigger: "weekly",
      max_schedule_jitter_ms: 3600000,
    });
    const j = computeDreamingScheduleJitterMsV1(jitterIn);
    expect(j.ok).toBe(true);
    if (j.ok === true) expect(j.value.jitter_ms).toBe(175980);
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W40",
        },
      },
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes.length).toBe(1);
      const pass = res.value.scheduled_passes[0]!;
      expect(pass.schedule_offset_ms).toBe(175980);
      expect(pass.not_before_at).toBe("2026-11-09T03:02:55.980Z");
      expect(pass.barrier_digest).toBe((barrier as { readonly barrier_digest: string }).barrier_digest);
      expect(pass.canonical_window_id.endsWith(":rev0")).toBe(true);
      expect(pass.idempotency_key).toBe(
        "idem:dream:v1:02761d40824507b4f3af9f36c77ec95fae460276711de647b820153e9eef3183",
      );
    }
  });

  it("invalid last_pass_at is refused instead of silently ignored", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 60000,
    });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "200",
        noted_turns_since_cursor: 24,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 3,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "200",
          model_synthesis_through_cursor: "200",
          last_completed_window_id: "local-day:2026-11-14",
          last_pass_at: "not-a-time",
        },
      },
    });
    // Kills mutant that drops last_pass_at: a malformed stored cursor must be refused.
    expectRefusal(
      evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.nightly.last_pass_at",
    );
  });

  it("context-saturation fires 10s after activity instead of deferring", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      min_quiescence_before_scheduled_ms: 900000,
    });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "130",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:59:50.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "130",
          model_synthesis_through_cursor: "130",
          last_completed_window_id: "local-day:2026-11-14",
        },
      },
      context_saturation_event: {
        session_id: "session-a",
        event_recorded: true,
        extraction_sweep_scheduled: true,
        observed_token_ratio: 0.9,
        through_ordinal: 10,
        event_cursor: "120",
        turns_since_last_saturation: 8,
        bytes_since_last_saturation: 0,
      },
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes.map((p) => p.trigger)).toEqual(["context-saturation"]);
      expect(res.value.deferred_triggers).toEqual([]);
    }
  });

  it("week 53 enumerates by Monday anchors with exact coalesced arrays", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "200",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const w50 = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W50",
        },
      },
    });
    const r50 = evaluateDreamingTriggersV1(w50, clockAt("2026-12-30T12:00:00.000Z"));
    expect(r50.ok).toBe(true);
    if (r50.ok === true) {
      expect(r50.value.scheduled_passes[0]!.canonical_window_id).toBe("iso-week:2026-W53:rev0");
      expect(r50.value.scheduled_passes[0]!.coalesced_window_ids).toEqual([
        "iso-week:2026-W51:rev0",
        "iso-week:2026-W52:rev0",
        "iso-week:2026-W53:rev0",
      ]);
    }
    const w52 = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W52",
        },
      },
    });
    const r52 = evaluateDreamingTriggersV1(w52, clockAt("2027-01-06T12:00:00.000Z"));
    expect(r52.ok).toBe(true);
    if (r52.ok === true) {
      expect(r52.value.scheduled_passes[0]!.canonical_window_id).toBe("iso-week:2027-W01:rev0");
      expect(r52.value.scheduled_passes[0]!.coalesced_window_ids).toEqual([
        "iso-week:2026-W53:rev0",
        "iso-week:2027-W01:rev0",
      ]);
    }
  });

  it("mismatched watermark trigger, bad record_id and saturation watermark are refused", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const badTrigger = freeze({
      ...(localInput() as Record<string, unknown>),
      watermarks: {
        nightly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badTrigger, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.nightly.trigger",
    );
    const badRecord = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      targets: [{ record_id: 123, operation: "mutate", track_controlled: false }],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(badRecord) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "commit.targets[0].record_id",
    );
    const badSatWm = freeze({
      ...(localInput() as Record<string, unknown>),
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
        },
        context_saturation: {
          trigger: "nightly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badSatWm, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.context_saturation.trigger",
    );
  });

  it("duplicate remote triggers are refused at the duplicate index", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly", "weekly"],
      sync_barrier: makeBarrier(),
    });
    expectRefusal(
      evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.remote_triggers[1]",
    );
  });

  it("monthly fires and empties, cross-repository respects 3 and 30 with dormant 2", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "200",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const monthlyFire = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["monthly"],
      sync_barrier: barrier,
      watermarks: {
        monthly: {
          trigger: "monthly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "utc-month:2026-09",
        },
      },
    });
    const rf = evaluateDreamingTriggersV1(monthlyFire, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rf.ok).toBe(true);
    if (rf.ok === true) {
      expect(rf.value.scheduled_passes[0]!.canonical_window_id).toBe("utc-month:2026-11:rev0");
      expect(rf.value.scheduled_passes[0]!.coalesced_window_ids).toEqual([
        "utc-month:2026-10:rev0",
        "utc-month:2026-11:rev0",
      ]);
    }
    const monthlyEmpty = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["monthly"],
      sync_barrier: barrier,
      watermarks: {
        monthly: {
          trigger: "monthly",
          deterministic_through_cursor: "200",
          model_synthesis_through_cursor: "200",
          last_completed_window_id: "utc-month:2026-10",
        },
      },
    });
    const re = evaluateDreamingTriggersV1(monthlyEmpty, clockAt("2026-11-14T09:00:00.000Z"));
    expect(re.ok).toBe(true);
    if (re.ok === true) {
      expect(re.value.scheduled_passes).toEqual([]);
      expect(re.value.empty_window_receipts.length).toBe(1);
      expect(re.value.empty_window_receipts[0]!.canonical_window_id).toBe("utc-month:2026-11:rev0");
    }
    const threeIds = ["workspace-a", "workspace-b", "workspace-c"].sort();
    const threeBarrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: threeIds,
      high_water_cursors: threeIds.map((id) => ({
        workspace_id: id,
        through_cursor: "200",
        kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        synced_at: "2026-11-14T09:00:00.000Z",
      })),
    });
    const cross3 = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: threeBarrier,
    });
    const r3 = evaluateDreamingTriggersV1(cross3, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r3.ok).toBe(true);
    if (r3.ok === true) expect(r3.value.scheduled_passes.length).toBe(1);
    const thirtyIds = Array.from({ length: 30 }, (_, i) => `workspace-${String(i).padStart(2, "0")}`).sort();
    const thirtyBarrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: thirtyIds,
      high_water_cursors: thirtyIds.map((id) => ({
        workspace_id: id,
        through_cursor: "200",
        kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        synced_at: "2026-11-14T09:00:00.000Z",
      })),
    });
    const cross30 = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: thirtyBarrier,
    });
    const r30 = evaluateDreamingTriggersV1(cross30, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r30.ok).toBe(true);
    if (r30.ok === true) expect(r30.value.scheduled_passes.length).toBe(1);
    const twoBarrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a", "workspace-b"],
      high_water_cursors: ["workspace-a", "workspace-b"].map((id) => ({
        workspace_id: id,
        through_cursor: "200",
        kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        synced_at: "2026-11-14T09:00:00.000Z",
      })),
    });
    const cross2 = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: twoBarrier,
    });
    const r2 = evaluateDreamingTriggersV1(cross2, clockAt("2026-11-14T09:00:00.000Z"));
    expect(r2.ok).toBe(true);
    if (r2.ok === true) {
      expect(r2.value.scheduled_passes).toEqual([]);
      expect(r2.value.empty_window_receipts).toEqual([]);
    }
  });

  it("cross-repository uses the cohort minimum and allows an absent workspace", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a", "workspace-b", "workspace-c"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "900",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
        {
          workspace_id: "workspace-b",
          through_cursor: "100",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
        {
          workspace_id: "workspace-c",
          through_cursor: "100",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const skewed = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: barrier,
      watermarks: {
        cross_repository: {
          trigger: "cross-repository",
          deterministic_through_cursor: "50",
          model_synthesis_through_cursor: "50",
          last_completed_window_id: "cross-repo:2026-W40",
        },
      },
    });
    const rs = evaluateDreamingTriggersV1(skewed, clockAt("2026-11-14T09:00:00.000Z"));
    expect(rs.ok).toBe(true);
    if (rs.ok === true) {
      expect(rs.value.scheduled_passes.length).toBe(1);
      expect(rs.value.scheduled_passes[0]!.through_journal_cursor).toBe("100");
      expect(rs.value.scheduled_passes[0]!.schedule_offset_ms).toBe(3483386);
    }
    const absentWs = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: barrier,
    });
    const ra = evaluateDreamingTriggersV1(absentWs, clockAt("2026-11-14T09:00:00.000Z"));
    expect(ra.ok).toBe(true);
    if (ra.ok === true) expect(ra.value.scheduled_passes.length).toBe(1);
    const absentWeekly = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: makeBarrier(),
    });
    expectRefusal(
      evaluateDreamingTriggersV1(absentWeekly, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "MISSING_GRAPH_SYNC_BARRIER",
      "trigger.workspace_id",
    );
  });

  it("commit requires scheduler epochs on external-host and refuses supersede on track control", () => {
    const supersede = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      targets: [{ record_id: "r1", operation: "supersede", track_controlled: true }],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(supersede) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "TRACK_CONTROLLED_IMMUTABLE",
      "commit.targets[0].operation",
    );
    const extAbsent = freeze({
      plane: "external-host",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      targets: [],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(extAbsent) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "commit.live_scheduler_fencing_epoch",
    );
    const extOk = freeze({
      plane: "external-host",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      acquired_scheduler_fencing_epoch: 3,
      live_scheduler_fencing_epoch: 3,
      targets: [],
      candidates: [],
    });
    expect(evaluateDreamingCommitPreconditionV1(extOk).ok).toBe(true);
    const extMoved = freeze({
      plane: "external-host",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      acquired_scheduler_fencing_epoch: 3,
      live_scheduler_fencing_epoch: 4,
      targets: [],
      candidates: [],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(extMoved) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "FENCE_LOST",
      "commit.live_scheduler_fencing_epoch",
    );
  });

  it("remote watermarks refuse when either cursor exceeds the barrier", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "50",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const detAhead = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "50",
          last_completed_window_id: "iso-week:2026-W40",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(detAhead, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_WATERMARK_AHEAD_OF_CLOCK",
      "trigger.watermarks",
    );
    const synAhead = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "50",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W40",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(synAhead, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_WATERMARK_AHEAD_OF_CLOCK",
      "trigger.watermarks",
    );
  });

  it("null, undefined and unknown saturation events are refused while absent is empty", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const base = {
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "130",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "130",
          model_synthesis_through_cursor: "130",
          last_completed_window_id: "local-day:2026-11-14",
        },
      },
    };
    const absent = evaluateDreamingTriggersV1(freeze({ ...base }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(absent.ok).toBe(true);
    for (const bad of [null, undefined, "unknown"]) {
      const input = freeze({ ...base, context_saturation_event: bad });
      expectRefusal(
        evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z")) as {
          readonly ok: boolean;
          readonly refusal?: { readonly code: string; readonly path: string };
        },
        "DREAMING_INVALID_SCHEMA",
        "trigger.context_saturation_event",
      );
    }
  });

  it("short idempotency keys and empty citations are refused", () => {
    const badKey = freeze({
      pass_idempotency_key: "idem:dreamXYZ",
      artifact_kind: "recall-boost",
      canonical_subject_key: "c0",
      sorted_citation_digests: [
        "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      ],
    });
    expectRefusal(
      computeDreamingArtifactIdempotencyKeyV1(badKey) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "artifact_key.pass_idempotency_key",
    );
    const emptyCits = freeze({
      plane: "embedded-local",
      acquired_storage_fencing_epoch: 7,
      live_storage_fencing_epoch: 7,
      targets: [],
      candidates: [{ candidate_id: "c0", citations: [] }],
    });
    expectRefusal(
      evaluateDreamingCommitPreconditionV1(emptyCits) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "commit.candidates[0].citations",
    );
  });

  it("a 400-window backlog is refused instead of silently truncated", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "9999",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "10",
          model_synthesis_through_cursor: "10",
          last_completed_window_id: "local-day:2024-01-01",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.nightly.last_completed_window_id",
    );
  });

  it("late-sync :rev0 base normalizes to a single :rev1 amendment (MAJOR-2)", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      max_late_sync_revisions_per_window: 3,
      max_amended_windows_per_cycle: 2,
    });
    const barrier = makeBarrier({
      tenant_id: "tenant-a",
      synced_workspace_ids: ["workspace-a"],
      high_water_cursors: [
        {
          workspace_id: "workspace-a",
          through_cursor: "500",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        },
      ],
    });
    const input = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["late-sync-amendment"],
      sync_barrier: barrier,
      late_sync_slices: [
        {
          base_window_id: "iso-week:2026-W40:rev0",
          previous_revision: 0,
          prior_through_cursor: "100",
          new_through_cursor: "150",
          admitted_record_count: 1,
          window_closed_at: "2026-10-10T00:00:00.000Z",
        },
      ],
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes.length).toBe(1);
      expect(res.value.scheduled_passes[0]!.canonical_window_id).toBe("iso-week:2026-W40:rev1");
      expect(res.value.scheduled_passes[0]!.coalesced_window_ids).toEqual(["iso-week:2026-W40"]);
    }
  });

  it("malformed nightly window id is refused (MINOR-2a)", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "200",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "200",
          model_synthesis_through_cursor: "200",
          last_completed_window_id: "banana",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.nightly.last_completed_window_id",
    );
  });

  it("malformed midday and weekly window ids are refused (MINOR-2b)", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({ tenant_id: "tenant-a" });
    const localBase = {
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "200",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:00:00.000Z",
      },
    };
    const badMidday = freeze({
      ...(localBase as Record<string, unknown>),
      watermarks: {
        midday: {
          trigger: "mid-day",
          deterministic_through_cursor: "200",
          model_synthesis_through_cursor: "200",
          last_completed_window_id: "local-midday:2026-13-99",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badMidday, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.midday.last_completed_window_id",
    );
    const badWeekly = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["weekly"],
      sync_barrier: barrier,
      watermarks: {
        weekly: {
          trigger: "weekly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "iso-week:2026-W99",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badWeekly, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.weekly.last_completed_window_id",
    );
  });

  it("malformed monthly and cross window ids are refused (MINOR-2c)", () => {
    const policy = makePolicy({ local_iana_timezone: "UTC" });
    const barrier = makeBarrier({ tenant_id: "tenant-a" });
    const badMonthly = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      remote_triggers: ["monthly"],
      sync_barrier: barrier,
      watermarks: {
        monthly: {
          trigger: "monthly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "utc-month:2026-13",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badMonthly, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.monthly.last_completed_window_id",
    );
    const badCross = freeze({
      plane: "external-host",
      tenant_id: "tenant-a",
      policy,
      remote_triggers: ["cross-repository"],
      sync_barrier: makeBarrier({
        tenant_id: "tenant-a",
        synced_workspace_ids: ["workspace-a", "workspace-b", "workspace-c"],
        high_water_cursors: ["workspace-a", "workspace-b", "workspace-c"].map((id) => ({
          workspace_id: id,
          through_cursor: "200",
          kernel_tx_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
          synced_at: "2026-11-14T09:00:00.000Z",
        })),
      }),
      watermarks: {
        cross_repository: {
          trigger: "cross-repository",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "cross-repo:2026-W99",
        },
      },
    });
    expectRefusal(
      evaluateDreamingTriggersV1(badCross, clockAt("2026-11-14T09:00:00.000Z")) as {
        readonly ok: boolean;
        readonly refusal?: { readonly code: string; readonly path: string };
      },
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.cross_repository.last_completed_window_id",
    );
  });

  it("quiescence-deferred nightly asserts the exact deferred entry", () => {
    const policy = makePolicy({
      local_iana_timezone: "UTC",
      local_nightly_hour: 2,
      min_quiescence_before_scheduled_ms: 60000,
    });
    const input = freeze({
      plane: "embedded-local",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      policy,
      local_activity: {
        current_journal_cursor: "150",
        noted_turns_since_cursor: 0,
        noted_turn_text_bytes_since_cursor: 0,
        closed_sessions_since_cursor: 0,
        closed_sessions_today: 0,
        last_interactive_activity_at: "2026-11-14T08:59:50.000Z",
      },
      watermarks: {
        nightly: {
          trigger: "nightly",
          deterministic_through_cursor: "100",
          model_synthesis_through_cursor: "100",
          last_completed_window_id: "local-day:2026-11-13",
        },
      },
    });
    const res = evaluateDreamingTriggersV1(input, clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.scheduled_passes).toEqual([]);
      expect(res.value.deferred_triggers).toEqual([
        { trigger: "nightly", reason: "quiescence_not_met", remaining_quiescence_ms: 50000 },
      ]);
    }
  });
});
