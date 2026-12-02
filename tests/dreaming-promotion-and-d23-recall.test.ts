import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FORGOTTEN_DELIVERY_WINDOW_V1,
  invalidateRecalledMarksV1,
  selectForgottenPermanentFactsV1,
  verifyPromotionEligibilityV1,
  verifyPromotionOverwriteGuardV1,
} from "../engram-memory/dreaming-promotion.js";

const CLOCK_ISO = "2026-11-20T02:00:00.000Z";
const PASS_KEY = `idem:dream:v1:${"a".repeat(64)}`;
const dg = (ch: string): `sha256:${string}` => `sha256:${ch.repeat(64)}`;

function freeze<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
  return Object.freeze(value);
}

function clockAt(iso: string): { now: () => string } {
  return { now: () => iso };
}

function record(overrides: Record<string, unknown> = {}): unknown {
  return {
    record_id: "rec-a",
    state: "accepted_current",
    retention_expires_at: null,
    valid_time_t_end: null,
    source_digest_sha256: dg("0"),
    ...overrides,
  };
}

function request(request_id: string, delivered_record_ids: string[]): unknown {
  return { request_id, delivered_record_ids };
}

function selectInput(overrides: Record<string, unknown> = {}): unknown {
  return freeze({
    session_id: "session-a",
    memory_identity: "mem-a",
    pass_idempotency_key: PASS_KEY,
    stored_requests: [],
    candidate_records: [],
    ...overrides,
  });
}

function select(input: unknown): ReturnType<typeof selectForgottenPermanentFactsV1> {
  return selectForgottenPermanentFactsV1(input, clockAt(CLOCK_ISO));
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

describe("dreaming promotion and D23 recall", () => {
  it("marks only accepted_current permanent records absent from the last 8 deliveries", () => {
    expect(FORGOTTEN_DELIVERY_WINDOW_V1).toBe(8);
    const delivered = ["rec-seen", "rec-draft", "rec-tomb", "rec-exp", "rec-end"];
    const stored_requests = [
      request("req-1", ["rec-seen"]),
      request("req-2", []),
      request("req-3", []),
      request("req-4", []),
      request("req-5", ["rec-draft"]),
      request("req-6", ["rec-tomb"]),
      request("req-7", ["rec-exp", "rec-end"]),
      request("req-8", []),
    ];
    const result = select(selectInput({
      stored_requests,
      candidate_records: [
        record({ record_id: "rec-new", source_digest_sha256: dg("1") }),
        record({ record_id: "rec-seen" }),
        record({ record_id: "rec-draft", state: "pending" }),
        record({ record_id: "rec-tomb", state: "tombstoned" }),
        record({ record_id: "rec-exp", retention_expires_at: "2026-11-19T02:00:00.000Z" }),
        record({ record_id: "rec-end", valid_time_t_end: "2026-11-19T02:00:00.000Z" }),
      ],
    }));
    expect(result.ok).toBe(true);
    if (result.ok !== true) return;
    expect(result.value).toEqual({
      withheld: false,
      window_size: 8,
      marks: [
        {
          schema_version: 1,
          record_id: "rec-new",
          pass_idempotency_key: PASS_KEY,
          source_digest_sha256: dg("1"),
          created_at: CLOCK_ISO,
          authored_by: "dreaming",
          disclosure: "ref",
        },
      ],
    });
  });

  it("recomputes the 8-delivery window from the stored requests", () => {
    const stored_requests = [
      request("req-1", ["rec-old-only"]),
      request("req-2", ["rec-old-only"]),
      request("req-3", ["rec-edge"]),
      request("req-4", []),
      request("req-5", []),
      request("req-6", []),
      request("req-7", []),
      request("req-8", []),
      request("req-9", []),
      request("req-10", []),
    ];
    const result = select(selectInput({
      stored_requests,
      candidate_records: [
        record({ record_id: "rec-old-only" }),
        record({ record_id: "rec-edge" }),
        record({ record_id: "rec-fresh" }),
      ],
    }));
    expect(result.ok).toBe(true);
    if (result.ok !== true) return;
    expect(result.value.marks.map((mark) => mark.record_id)).toEqual(["rec-old-only", "rec-fresh"]);
  });

  it("withholds every mark without a memory identity", () => {
    const result = select(selectInput({
      memory_identity: null,
      stored_requests: [request("req-1", [])],
      candidate_records: [record({ record_id: "rec-a" })],
    }));
    expect(result.ok).toBe(true);
    if (result.ok !== true) return;
    expect(result.value).toEqual({ withheld: true, window_size: 8, marks: [] });
  });

  it("drops marks at once on tombstone or withdraw", () => {
    const live = select(selectInput({
      stored_requests: [request("req-1", [])],
      candidate_records: [
        record({ record_id: "rec-keep" }),
        record({ record_id: "rec-tomb" }),
        record({ record_id: "rec-drop" }),
      ],
    }));
    expect(live.ok).toBe(true);
    if (live.ok !== true) return;
    expect(live.value.marks.map((mark) => mark.record_id)).toEqual(
      ["rec-keep", "rec-tomb", "rec-drop"]);
    const pruned = invalidateRecalledMarksV1(freeze({
      marks: JSON.parse(JSON.stringify(live.value.marks)),
      record_states: [
        { record_id: "rec-keep", state: "accepted_current" },
        { record_id: "rec-tomb", state: "tombstoned" },
        { record_id: "rec-drop", state: "withdrawn" },
      ],
    }));
    expect(pruned.ok).toBe(true);
    if (pruned.ok !== true) return;
    expect(pruned.value.surviving.map((mark) => mark.record_id)).toEqual(["rec-keep"]);
  });

  it("refuses open schemas and never throws past the entry", () => {
    expectRefusal(
      select(selectInput({ stored_requests: [], candidate_records: [],
        extra_key: 1 } as unknown as Record<string, unknown>)),
      "DREAMING_INVALID_SCHEMA", "forgotten.extra_key");
    const revoked: { proxy: unknown; revoke: () => void } =
      Proxy.revocable({ session_id: "s" }, {}) as unknown as { proxy: unknown; revoke: () => void };
    revoked.revoke();
    let threw = false;
    let outcome: unknown;
    try {
      outcome = selectForgottenPermanentFactsV1(revoked.proxy, clockAt(CLOCK_ISO));
    } catch { threw = true; }
    expect(threw).toBe(false);
    expect((outcome as { readonly ok: boolean }).ok).toBe(false);
  });

  it("refuses any overwrite of a Track-controlled record", () => {
    const blocked = verifyPromotionOverwriteGuardV1(freeze({
      record: { record_id: "rec-t", track_controlled: true },
      proposal: { proposal_id: "prop-1" },
    }));
    expect(blocked.ok).toBe(false);
    if (blocked.ok === false) {
      expect(blocked.refusal.code).toBe("TRACK_CONTROLLED_IMMUTABLE");
      expect(blocked.refusal.path).toBe("record.track_controlled");
    }
    const clear = verifyPromotionOverwriteGuardV1(freeze({
      record: { record_id: "rec-f", track_controlled: false },
      proposal: { proposal_id: "prop-1" },
    }));
    expect(clear.ok).toBe(true);
    if (clear.ok !== true) return;
    expect(clear.value).toEqual({ record_id: "rec-f", proposal_id: "prop-1" });
  });

  it("reads promotion eligibility from the Track template with no kind list", () => {
    const eligible = verifyPromotionEligibilityV1(freeze({
      track_template_ref: {
        template_id: "tmpl-a",
        template_version: "1.0.0",
        promotion_eligible_kinds: ["fixture-alpha-kind"],
      },
      proposal_kind: "fixture-alpha-kind",
    }));
    expect(eligible.ok).toBe(true);
    const refused = verifyPromotionEligibilityV1(freeze({
      track_template_ref: {
        template_id: "tmpl-a",
        template_version: "1.0.0",
        promotion_eligible_kinds: ["fixture-alpha-kind"],
      },
      proposal_kind: "fixture-beta-kind",
    }));
    expect(refused.ok).toBe(false);
    if (refused.ok === false) {
      expect(refused.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(refused.refusal.path).toBe("proposal_kind");
    }
    const root = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(join(root, "..", "engram-memory",
      "dreaming-promotion.ts"), "utf8");
    expect(source.includes("fixture-alpha-kind")).toBe(false);
    expect(source.includes("fixture-beta-kind")).toBe(false);
  });
});
