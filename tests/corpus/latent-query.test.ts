import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { latentQuery, type LatentBinding, type LatentEdge } from "../../src/corpus/latent-query.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";

const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
const { query, negatives } = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const { releases } = JSON.parse(asset("fixtures/graph/expected.json").toString("utf8"));
const { read, wrongScorer, laterPrefix, deadline, byteCapped } = query.messages;
const [lower, higher] = query.context.expectedSelection;
const validate = createWireValidator(asset);

function request(changes: Record<string, unknown> = {}, base: WireEnvelope = read.envelope): WireEnvelope {
  const body = { ...base.body, ...changes };
  const keys = new Set<string>();
  JSON.stringify(body, (key, value) => { keys.add(key); return value; });
  const preimage = JSON.stringify(body, [...keys].sort());
  const bodyDigest = "sha256:" + createHash("sha256").update(base.domain).update("\0").update(preimage).digest("hex");
  return { domain: base.domain, body, bodyDigest };
}

function fixture() {
  const [, primary, semantic, reverse] = releases.A.rows.assertions;
  const edge = (assertion: typeof primary, evidence: typeof lower.evidence): LatentEdge => ({
    next: assertion.object_entity_id, predicate: assertion.predicate, direction: "forward",
    prefix: 32n, logicalId: assertion.assertion_id, evidence, bytes: 8n,
  });
  const first = edge(semantic, higher.evidence);
  const second = edge(primary, lower.evidence);
  const loop = edge(reverse, []);
  const { kind, depth, scorerDigest, encoderDigest, prefixFence, limits, frontier, addressF32Le, relationBiases, ...view } =
    read.envelope.body;
  const adjacency = new Map<string, LatentEdge[]>([[primary.subject_id, [first, second]]]);
  const binding: LatentBinding = { view, prefixFence: BigInt(prefixFence), adjacency };
  const scorer = { scorerDigest, encoderDigest, score: vi.fn((_address: Readonly<Float32Array>) => 0.25) };
  const run = (envelope: unknown = read.envelope, nowMs = () => 0n) =>
    latentQuery(validate, envelope, binding, scorer, nowMs).envelope.body;
  return { run, adjacency, first, second, loop, scorer };
}

it("decodes the finite LE address and ranks ties by ascending logical digest", () => {
  const { run, scorer } = fixture();
  const bytes = Buffer.alloc(512);
  bytes.writeFloatLE(-1.25, 0);
  bytes.writeFloatLE(3.5, 508);
  const envelope = request({ addressF32Le: bytes.toString("base64url") });
  expect(run(envelope)).toMatchObject({
    requestDigest: envelope.bodyDigest, prefixFence: "32", depth: 2,
    selected: [lower, higher], visits: "2", bytes: "16", status: "ok", coverage: "complete",
    bindingLimit: null, revalidation: "eligible", error: null,
  });
  const address = scorer.score.mock.calls[0]?.[0];
  expect(address).toBeInstanceOf(Float32Array);
  expect(address).toHaveLength(128);
  expect(address?.[0]).toBe(-1.25);
  expect(address?.[127]).toBe(3.5);
});

it.each([0, 9])("rejects out-of-range depth %d before scoring", (depth) => {
  const { run, scorer } = fixture();
  expect(() => run(request({ depth }))).toThrow(/schema/i);
  expect(scorer.score).not.toHaveBeenCalled();
});

it("rejects the L04 nonfinite address before scoring", () => {
  const { run, scorer } = fixture();
  expect(() => run(negatives.query.nonfiniteAddress.envelope)).toThrow(/nonfinite.*f32/i);
  expect(scorer.score).not.toHaveBeenCalled();
});

it("respects depth and ignores changes after the prefix at every hop", () => {
  const { run, adjacency, first, second, loop } = fixture();
  adjacency.set("Blue", [loop]);
  const original = run();
  for (const suffix of query.context.suffixes) {
    adjacency.set("dispatch", [first, second, { ...loop, prefix: 33n, next: suffix }]);
    adjacency.set("Blue", [loop, { ...first, prefix: 34n, next: suffix }]);
    expect(run()).toEqual(original);
  }
  expect(original).toMatchObject({
    selected: [lower, higher, { logicalId: loop.logicalId, evidence: [], score: 0.75 }], visits: "3",
  });
  expect(run(request({ depth: 1 }))).toMatchObject({ selected: [lower, higher], visits: "2" });
  expect(run(request({ prefixFence: "31" }))).toMatchObject({ status: "empty", visits: "0", selected: [] });
  adjacency.set("dispatch", [{ ...first, prefix: 33n }]);
  expect(run()).toMatchObject({ status: "empty", visits: "0", selected: [] });
});

it("applies direction-specific bias and orders by score before digest", () => {
  const { run, adjacency, first, second } = fixture();
  adjacency.set("dispatch", [first, { ...second, direction: "reverse" }]);
  expect(run().selected).toEqual([higher, { ...lower, score: 0.25 }]);
});

it("applies visit, selection and disclosure byte caps", () => {
  const { run, scorer } = fixture();
  const limits = read.envelope.body.limits;
  expect(run(request({ limits: { ...limits, visits: "1" } }))).toMatchObject({
    selected: [higher], visits: "1", bindingLimit: "visits", status: "truncated", coverage: "partial",
  });
  expect(scorer.score).toHaveBeenCalledTimes(1);
  expect(run(request({ limits: { ...limits, k: 1 } }))).toMatchObject({
    selected: [lower], visits: "2", bindingLimit: "candidates", status: "truncated", coverage: "partial",
  });
  expect(run(byteCapped.envelope)).toMatchObject({
    selected: [lower], bytes: "8", bindingLimit: "bytes", status: "truncated", coverage: "partial",
  });
  expect(run(request({ limits: { ...limits, visits: "2", bytes: "16", k: 2 } }))).toMatchObject({
    status: "ok", bindingLimit: null,
  });
});

it("distinguishes empty complete from truncation with no disclosure", () => {
  const { run } = fixture();
  expect(run(request({ frontier: ["unknown"] }))).toMatchObject({
    selected: [], bytes: "0", status: "empty", coverage: "complete", bindingLimit: null,
  });
  expect(run(request({ limits: { ...read.envelope.body.limits, bytes: "0" } }))).toMatchObject({
    selected: [], bytes: "0", status: "truncated", coverage: "partial", bindingLimit: "bytes",
  });
});

it.each([
  [wrongScorer.envelope, "wrong-scorer"],
  [request({ encoderDigest: wrongScorer.envelope.body.scorerDigest }), "wrong-scorer"],
  [laterPrefix.envelope, "later-prefix"],
  [deadline.envelope, "deadline"],
])("refuses an invalid binding or deadline before scoring (%#)", (envelope, error) => {
  const { run, scorer } = fixture();
  expect(run(envelope)).toMatchObject({
    requestDigest: envelope.bodyDigest, selected: [], visits: "0", bytes: "0",
    status: "error", error, coverage: "unknown", revalidation: "unchecked", bindingLimit: null,
  });
  expect(scorer.score).not.toHaveBeenCalled();
});

it("refuses another pinned view before reading", () => {
  const { run, scorer } = fixture();
  expect(() => run(request({ scope: "other" }))).toThrow(/view/i);
  expect(scorer.score).not.toHaveBeenCalled();
});

it("returns no disclosure if the deadline expires during scoring", () => {
  const { run, scorer } = fixture();
  let now = 0n;
  scorer.score.mockImplementation(() => { now = 200n; return 0.25; });
  expect(run(read.envelope, () => now)).toMatchObject({
    selected: [], bytes: "0", visits: "1", status: "error", error: "deadline",
    coverage: "unknown", revalidation: "unchecked",
  });
  expect(scorer.score).toHaveBeenCalledTimes(1);
});

it("replays the published wire receipts for refusals", () => {
  const { run } = fixture();
  for (const name of ["wrongScorer", "laterPrefix", "deadline"]) {
    expect(run(query.messages[name].envelope)).toEqual(query.messages[`${name}Reply`].envelope.body);
  }
});

it("rejects a nonfinite score before emitting a receipt", () => {
  const { run, scorer } = fixture();
  scorer.score.mockReturnValue(Infinity);
  expect(() => run()).toThrow(/nonfinite.*score/i);
});
