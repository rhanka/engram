import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import {
  resolveFrameEvents,
  type FrameEvent,
  type FrameEventBinding,
  type FrameEventPort,
} from "../../src/corpus/frame-events.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";

const fixtures = resolve(import.meta.dirname, "../fixtures/corpus/l04");
const asset = (path: string) => readFileSync(resolve(fixtures, path));
const { frame } = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const genesis: WireEnvelope = frame.messages.genesis.envelope;
const artifact = Buffer.from(frame.artifactBytesBase64url, "base64url");
const range = frame.messages.genesis.envelope.body.delta.artifacts[0];
const validate = createWireValidator(asset);

const binding: FrameEventBinding = {
  producer: String(genesis.body.producer),
  scope: String(genesis.body.scope),
  purpose: String(genesis.body.purpose),
  policyDigest: String(genesis.body.policyDigest),
  task: String(genesis.body.task),
  branch: String(genesis.body.branch),
  journal: {
    tenantId: "tenant",
    workspaceId: "workspace",
    derivedWorktreeId: "worktree",
    sessionPseudoId: "session",
    mandateId: "mandate",
  },
};

const events: FrameEvent[] = [7n, 8n].map((cursor) => ({
  eventRecordId: `event:${cursor}`,
  recordDigest: `sha256:${"1".repeat(64)}`,
  journal: { ...binding.journal },
  cursor,
}));

function journalPort() {
  return {
    readVisibleThrough: vi.fn<FrameEventPort["readVisibleThrough"]>().mockResolvedValue(10n),
    readEvent: vi.fn<FrameEventPort["readEvent"]>().mockImplementation(async (_, id) =>
      events.find((event) => event.eventRecordId === id) ?? null),
    readArtifact: vi.fn<FrameEventPort["readArtifact"]>().mockResolvedValue(artifact),
  };
}

function request(changes: Record<string, unknown> = {}, deltaChanges: Record<string, unknown> = {}): WireEnvelope {
  const body = { ...genesis.body, ...changes, delta: { ...frame.messages.genesis.envelope.body.delta, ...deltaChanges } };
  const bodyDigest = "sha256:" + createHash("sha256")
    .update(genesis.domain).update("\0").update(canonicalBytes(body)).digest("hex");
  return { ...genesis, body, bodyDigest };
}

it("resolves authorized observations in wire order and checks both kinds of artifact ranges", async () => {
  const port = journalPort();
  const scoped = { scope: "repo/demo/dispatch", name: "backend", type: "backend", value: "Blue", range };
  const input = request({ observedEventIds: ["event:8", "event:7"] }, { bindings: [scoped] });

  const resolved = await resolveFrameEvents(validate, input, binding, port);

  expect(resolved.events).toEqual([events[1], events[0]]);
  expect(resolved.visibleThrough).toBe(8n);
  expect(resolved.wire.envelope).toEqual(input);
  expect(port.readVisibleThrough).toHaveBeenCalledWith(binding);
  expect(port.readEvent.mock.calls).toEqual([[binding, "event:8", 8n], [binding, "event:7", 8n]]);
  expect(port.readArtifact.mock.calls).toEqual([[binding, binding.scope, range, 8n], [binding, scoped.scope, range, 8n]]);
});

it("refuses a future event beyond the requested visibility fence", async () => {
  const port = journalPort();
  port.readEvent.mockResolvedValueOnce({ ...events[0]!, cursor: 9n });
  await expect(resolveFrameEvents(validate, genesis, binding, port)).rejects.toThrow(/event.*fence/i);
  expect(port.readArtifact).not.toHaveBeenCalled();
});

it("distinguishes adjacent cursors above the safe integer limit", async () => {
  const port = journalPort();
  port.readVisibleThrough.mockResolvedValue(9007199254740993n);
  port.readEvent.mockResolvedValueOnce({ ...events[0]!, cursor: 9007199254740993n });
  const input = request({ visibleThrough: "9007199254740992" });
  await expect(resolveFrameEvents(validate, input, binding, port)).rejects.toThrow(/event.*fence/i);
});

it("refuses a requested fence beyond the authorized journal cursor", async () => {
  const port = journalPort();
  await expect(resolveFrameEvents(validate, request({ visibleThrough: "11" }), binding, port)).rejects.toThrow(/journal.*fence/i);
  expect(port.readEvent).not.toHaveBeenCalled();
});

it.each(Object.keys(binding.journal) as (keyof typeof binding.journal)[])("refuses an event with foreign %s", async (field) => {
  const port = journalPort();
  port.readEvent.mockResolvedValueOnce({ ...events[0]!, journal: { ...binding.journal, [field]: "foreign" } });
  await expect(resolveFrameEvents(validate, genesis, binding, port)).rejects.toThrow(/event.*binding/i);
  expect(port.readArtifact).not.toHaveBeenCalled();
});

it.each([
  { label: "missing", event: null },
  { label: "substituted", event: { ...events[0]!, eventRecordId: "wrong-id" } },
])("refuses a $label event", async ({ event }) => {
  const port = journalPort();
  port.readEvent.mockResolvedValueOnce(event);
  await expect(resolveFrameEvents(validate, genesis, binding, port)).rejects.toThrow(/event.*binding/i);
});

it("refuses a slice digest mismatch even for an authorized, correctly hashed blob", async () => {
  const badRange = { ...range, sliceDigest: `sha256:${"0".repeat(64)}` };
  const input = request({}, { artifacts: [badRange] });
  await expect(resolveFrameEvents(validate, input, binding, journalPort())).rejects.toThrow(/slice digest/i);
});

it("refuses a blob digest mismatch even when the cited slice bytes match", async () => {
  const port = journalPort();
  const altered = Buffer.from(artifact);
  altered.writeUInt8(artifact.readUInt8(0) ^ 1, 0);
  port.readArtifact.mockResolvedValue(altered);
  await expect(resolveFrameEvents(validate, genesis, binding, port)).rejects.toThrow(/blob digest/i);
});

it("refuses a range past the end of the blob at the UInt64 limit", async () => {
  const input = request({}, { artifacts: [{ ...range, end: "18446744073709551615" }] });
  await expect(resolveFrameEvents(validate, input, binding, journalPort())).rejects.toThrow(/range.*bounds/i);
});

it("refuses an artifact unavailable under a nested binding scope", async () => {
  const port = journalPort();
  port.readArtifact.mockResolvedValueOnce(artifact).mockResolvedValueOnce(null);
  const scoped = { scope: "repo/foreign", name: "backend", type: "backend", value: "Blue", range };
  const input = request({}, { bindings: [scoped] });
  await expect(resolveFrameEvents(validate, input, binding, port)).rejects.toThrow(/artifact.*binding/i);
  expect(port.readArtifact).toHaveBeenLastCalledWith(binding, scoped.scope, range, 8n);
});

it.each([
  [{ ...genesis, bodyDigest: `sha256:${"0".repeat(64)}` }, /body digest/i],
  [request({ branch: "foreign" }), /frame.*binding/i],
])("refuses an invalid or unauthorized request before touching the port", async (input, error) => {
  const port = journalPort();
  await expect(resolveFrameEvents(validate, input, binding, port)).rejects.toThrow(error);
  expect(port.readVisibleThrough).not.toHaveBeenCalled();
  expect(port.readEvent).not.toHaveBeenCalled();
  expect(port.readArtifact).not.toHaveBeenCalled();
});
