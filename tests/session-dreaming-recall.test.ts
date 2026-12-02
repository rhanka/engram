import { describe, expect, it } from "vitest";
import { DREAMING_RECALL_ELIGIBLE_GATE_STATE_V1 as ELIGIBLE, FORGOTTEN_DELIVERY_WINDOW_V1 as WINDOW, selectDreamingRecallForDeliveryV1 as selectRecall } from "../src/dreaming/index.js";
import { createSessionContextEngineV1 as makeEngineV1, type SessionContextEngineKeyV1 as Key } from "../src/session-context/engine.js";
import type { SessionFrontStoreV1 as Store } from "../src/session-front-contracts.js";
const CLOCK_ISO = "2026-11-20T02:00:00.000Z";
const PASS_KEY = `idem:dream:v1:${"a".repeat(64)}`;
const dg = (ch: string): string => `sha256:${ch.repeat(64)}`;
const TENANT = "tenant-sj13"; const WORKSPACE = "workspace-sj13";
const WORKTREE = `wt:${"c".repeat(64)}`; const SESSION = "session-sj13-a";
const ACTOR = "actor-sj13-a"; const CLONE = "clone-sj13";
function freeze<T>(v: T): T { if (typeof v !== "object" || v === null) return v; for (const c of Object.values(v as Record<string, unknown>)) freeze(c); return Object.freeze(v) as T; }
function request(id: string, delivered: string[]): unknown { return { request_id: id, delivered_record_ids: delivered }; }
function candidate(over: Record<string, unknown> = {}): unknown { return { record_id: "rec-new", state: "accepted_current", retention_expires_at: null, valid_time_t_end: null, source_digest_sha256: dg("1"), record_text: "permanent decision about src/retry.ts", record_files: ["src/retry.ts"], source_event_ids: ["raw-1"], ...over }; }
function recallInput(over: Record<string, unknown> = {}): unknown { return freeze({ session_id: SESSION, memory_identity: "mem-sj13", pass_idempotency_key: PASS_KEY, stored_requests: [request("req-1", []), request("req-2", [])], candidate_records: [candidate()], shadow_gate_state: ELIGIBLE, session_files: ["src/retry.ts"], ...over }); }
function makeStore(): Store { const events = new Map<string, unknown>(); let cursor = 0; return { async transact(_scope, apply) { const staged: { kind: string; receipt: { eventRecordId: string } }[] = []; const tx = { cursor: String(cursor), async readReplay() { return undefined as never; }, async readEvent(id: string) { return events.get(id) as never; }, async write(commit: never) { staged.push(commit as never); } }; const res = await apply(tx as never); if (res.ok) for (const c of staged as { kind: string; receipt: { eventRecordId: string } }[]) { cursor += 1; if (c.kind === "event") events.set(c.receipt.eventRecordId, { cursor: String(cursor) }); } return res; } } as unknown as Store; }
function makeKey(): Key { return { tenantId: TENANT, workspaceId: WORKSPACE, derivedWorktreeId: WORKTREE, sessionId: SESSION }; }
function makeEngine() { return makeEngineV1({ store: makeStore(), actorRef: ACTOR, cloneId: CLONE, now: () => CLOCK_ISO }); }
describe("session dreaming recall", () => {
it("t1: a permanent accepted record absent from the last 8 deliveries and within reach is marked and arrives in the next diff as dreaming", async () => {
expect(WINDOW).toBe(8);
const stored_requests = [request("req-1", ["rec-seen"]), request("req-2", []), request("req-3", []), request("req-4", []), request("req-5", ["rec-draft"]), request("req-6", ["rec-tomb"]), request("req-7", ["rec-exp", "rec-end"]), request("req-8", [])];
const input = recallInput({ stored_requests, candidate_records: [candidate({ record_id: "rec-new", source_digest_sha256: dg("1") }), candidate({ record_id: "rec-seen" }), candidate({ record_id: "rec-state-only", state: "pending" }), candidate({ record_id: "rec-exp-only", retention_expires_at: "2026-11-19T02:00:00.000Z" }), candidate({ record_id: "rec-end-only", valid_time_t_end: "2026-11-19T02:00:00.000Z" }), candidate({ record_id: "rec-far", record_files: ["src/other.ts"] })] });
const pure = selectRecall(input, { now: () => CLOCK_ISO });
expect(pure.ok).toBe(true); if (pure.ok !== true) return;
expect(pure.value.withheld).toBe(false); expect(pure.value.window_size).toBe(8);
expect(pure.value.recalls.map((r) => r.record_id)).toEqual(["rec-new"]);
expect(pure.value.recalls[0]).toEqual({ schema_version: 1, record_id: "rec-new", pass_idempotency_key: PASS_KEY, source_digest_sha256: dg("1"), created_at: CLOCK_ISO, authored_by: "dreaming", disclosure: "ref", record_text: "permanent decision about src/retry.ts", source_event_ids: ["raw-1"] });
const engine = makeEngine(); await engine.noteSessionEvent(makeKey());
const full = await engine.requestContext(makeKey(), { reset: "clear" }); expect(full.ok).toBe(true); if (full.ok !== true) return;
const noted = await engine.noteDreamingRecall({ key: makeKey(), memory_identity: "mem-sj13", pass_idempotency_key: PASS_KEY, stored_requests, candidate_records: [candidate({ record_id: "rec-new", source_digest_sha256: dg("1") }), candidate({ record_id: "rec-seen" }), candidate({ record_id: "rec-far", record_files: ["src/other.ts"] })], shadow_gate_state: ELIGIBLE, session_files: ["src/retry.ts"] });
expect(noted.ok).toBe(true); if (noted.ok !== true) return;
expect(noted.value.recalls.map((r) => r.ref)).toEqual(["rec-new"]);
const diff = await engine.requestContext(makeKey(), { held: full.value.watermark }); expect(diff.ok).toBe(true); if (diff.ok !== true) return;
expect(diff.value.items.find((item) => item.ref === "rec-new")).toEqual({ ref: "rec-new", digest: dg("1"), slice: "memory", change: "added", disclosure: "reference", authoredBy: "dreaming", sourceEventRecordIds: ["raw-1"] });
});
});
describe("session dreaming recall t2 t3 and guards", () => {
it("t2: a lesson drafted before its threshold never arrives", async () => {
const base = { stored_requests: [request("req-1", [])], candidate_records: [candidate({ record_id: "rec-lesson" })], session_files: ["src/retry.ts"] };
for (const gate of ["shadow_below_threshold", "shadow_circuit_broken"]) {
const pure = selectRecall(recallInput({ ...base, shadow_gate_state: gate }), { now: () => CLOCK_ISO });
expect(pure.ok).toBe(true); if (pure.ok !== true) return;
expect(pure.value.recalls).toEqual([]);
const engine = makeEngine(); await engine.noteSessionEvent(makeKey());
const full = await engine.requestContext(makeKey(), { reset: "clear" }); if (full.ok !== true) return;
const noted = await engine.noteDreamingRecall({ key: makeKey(), memory_identity: "mem-sj13", pass_idempotency_key: PASS_KEY, stored_requests: [request("req-1", [])], candidate_records: [candidate({ record_id: "rec-lesson" })], shadow_gate_state: gate, session_files: ["src/retry.ts"] });
expect(noted.ok).toBe(true); if (noted.ok !== true) return;
expect(noted.value.recalls).toEqual([]);
const diff = await engine.requestContext(makeKey(), { held: full.value.watermark }); if (diff.ok !== true) return;
expect(diff.value.items.some((i) => i.ref === "rec-lesson")).toBe(false);
}
});
it("t3: no memory identity means no recall", async () => {
const pure = selectRecall(recallInput({ memory_identity: null }), { now: () => CLOCK_ISO });
expect(pure.ok).toBe(true); if (pure.ok !== true) return;
expect(pure.value.withheld).toBe(true); expect(pure.value.recalls).toEqual([]);
const engine = makeEngine(); await engine.noteSessionEvent(makeKey());
const full = await engine.requestContext(makeKey(), { reset: "clear" }); if (full.ok !== true) return;
const noted = await engine.noteDreamingRecall({ key: makeKey(), memory_identity: null, pass_idempotency_key: PASS_KEY, stored_requests: [request("req-1", [])], candidate_records: [candidate()], shadow_gate_state: ELIGIBLE, session_files: ["src/retry.ts"] });
expect(noted.ok).toBe(true); if (noted.ok !== true) return; expect(noted.value.recalls).toEqual([]);
});
it("recomputes the last 8 from stored requests and enforces file reach", () => {
const stored = [request("req-1", ["rec-old-only"]), request("req-2", ["rec-old-only"]), request("req-3", ["rec-edge"]), request("req-4", []), request("req-5", []), request("req-6", []), request("req-7", []), request("req-8", []), request("req-9", []), request("req-10", [])];
const pure = selectRecall(recallInput({ stored_requests: stored, candidate_records: [candidate({ record_id: "rec-old-only" }), candidate({ record_id: "rec-edge" }), candidate({ record_id: "rec-fresh", record_files: ["src/retry.ts"] })] }), { now: () => CLOCK_ISO });
expect(pure.ok).toBe(true); if (pure.ok !== true) return;
expect(pure.value.recalls.map((r) => r.record_id)).toEqual(["rec-old-only", "rec-fresh"]);
});
it("refuses closed-schema violations and enforces floors", () => {
expect(selectRecall({ ...JSON.parse(JSON.stringify(recallInput())), extra: 1 }, { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ shadow_gate_state: "nope" }), { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ stored_requests: "x" }), { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ candidate_records: [candidate({ record_text: "" })] }), { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ candidate_records: [candidate({ record_text: "x".repeat(65537) })] }), { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ candidate_records: [candidate({ source_event_ids: [] })] }), { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ candidate_records: [candidate({ record_id: "rec-a" }), candidate({ record_id: "rec-a" })] }), { now: () => CLOCK_ISO }).ok).toBe(false);
expect(selectRecall(recallInput({ candidate_records: [candidate({ record_files: [""] })] }), { now: () => CLOCK_ISO }).ok).toBe(false);
const badClock = selectRecall(recallInput(), { now: () => { throw new Error("boom"); } });
expect(badClock.ok).toBe(false);
});
it("never throws past the entry on proxy, getter or revoked inputs", async () => {
const { proxy, revoke } = Proxy.revocable({ a: 1 }, {}); revoke();
expect(selectRecall(proxy, { now: () => CLOCK_ISO }).ok).toBe(false);
const getter: Record<string, unknown> = {}; Object.defineProperty(getter, "session_id", { enumerable: true, get() { throw new Error("hostile"); } });
expect(selectRecall(getter, { now: () => CLOCK_ISO }).ok).toBe(false);
let engineThrew = false; try { await makeEngine().noteDreamingRecall(proxy); } catch { engineThrew = true; } expect(engineThrew).toBe(false);
expect((await makeEngine().noteDreamingRecall({ key: { tenantId: "", workspaceId: WORKSPACE, derivedWorktreeId: WORKTREE, sessionId: SESSION } })).ok).toBe(false);
});
});
