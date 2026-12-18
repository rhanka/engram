import { describe, expect, it, onTestFinished, vi } from "vitest";
import { answerLinked, type AnswerBackend } from "../src/linked-answer.js";
import { buildLexicalShard } from "../src/linked-node.js";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { DatabaseSync, hasNodeSqlite, StatementSync } from "./linked-sqlite-engine.js";
import { alpha, beta, gamma, claim, source, target, input, original, refused } from "./linked-sqlite-fixture.js";

const entries = [alpha, beta, gamma];
const set = { partition: input.partition, selectionDigest: input.selectionDigest,
  snapshot: input.snapshot, generation: original, entries };

async function setup(data = input) {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  const projection = await buildProjection(data);
  await sqliteProjectionDriver(db).replace(projection);
  const backend = { store: "sqlite" as const, db, entries, currentFence: () => input.fence };
  return { backend, lock: { ...projection.header, entries } };
}

it("linked-answer refuses an unknown backend without falling back", async () => {
  await refused(answerLinked("seed", set, { store: "other" } as unknown as AnswerBackend), "invalid_input");
});

it("linked-answer cancels before PostgreSQL authorization or acquisition", async () => {
  const authorize = vi.fn(), query = vi.fn();
  await refused(answerLinked("seed", set, { store: "postgres", client: { query }, authorize },
    { signal: AbortSignal.abort() }), "cancellation");
  expect(authorize).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

describe.skipIf(!hasNodeSqlite)("linked-answer SQLite", () => {
  it("linked-answer batches both incident sides once per frontier with a third-party owner", async () => {
    const { backend } = await setup();
    const calls = vi.spyOn(StatementSync.prototype, "all");
    onTestFinished(() => calls.mockRestore());
    const pack = await answerLinked("seed", set, backend);
    expect(pack).toMatchObject({
      schema: "engram_linked_evidence_v1", answer: null, complete: true, snapshot: "2".repeat(64),
      reasons: [], warnings: [], direct: [], provenance: { roots: entries, overlays: [] },
      seeds: [{ nodeId: source, fusedRank: 1, destinationKeys: [source], fusedScore: 2 / 61 }],
      neighborhood: [{ key: target, distance: 1, seedRank: 1, score: 0.4096385056387013 }],
      coverage: { searchableRecords: 1, walkableSubjects: 2, stubs: [] },
      paths: [{ key: target, steps: [{ traversed: "out", reached: target,
        ownerPin: { pin: { id: "GAMMA" } }, assertion: claim }] }],
    });
    expect(pack.paths[0]!.steps[0]!.assertion).toStrictEqual(claim);
    const batches = calls.mock.calls.map(([args]) => args as { kind: string; keys: string });
    expect(batches.filter(b => b.kind === "assertions").map(b => JSON.parse(b.keys)))
      .toEqual([[source], [source], [target], [target]]);
  });

  it("linked-answer narrows the selected owners and forwards subqueries and budgets", async () => {
    const { backend } = await setup();
    const lock = { ...set, entries: [beta, alpha] };
    expect(await answerLinked("missing", lock, backend, { subqueries: ["seed"], hops: 1 })).toMatchObject({
      seeds: [{ nodeId: source }], paths: [], neighborhood: [], ranking: { hops: 1 },
      provenance: { roots: [beta, alpha], pins: [{ pin: { id: "ALPHA" } }, { pin: { id: "BETA" } }] },
    });
    expect(await answerLinked("seed", set, backend, { edges: 0 })).toMatchObject({
      complete: false, reasons: ["edges"], paths: [],
    });
  });

  it("linked-answer keeps presentation evidence direct and follows incoming records", async () => {
    const page = "engram:example-catalog/BETA/presentation/page";
    const shard = buildLexicalShard([page, target].map((key, i) => ({
      key, sourceOrdinal: i, name: i ? "Sprout" : "Leaflet", extra: "", kind: "plant",
    })));
    const { backend, lock } = await setup({ ...input, lexical: [{ entry: beta, block: "terms", shard }] });
    expect(await answerLinked("leaflet", lock, backend)).toMatchObject({
      direct: [page], reason: "no_seed", seeds: [], paths: [],
    });
    expect(await answerLinked("sprout", lock, backend)).toMatchObject({
      paths: [{ key: source, steps: [{ traversed: "in", assertion: claim }] }],
    });
  });

  it("linked-answer refuses a missing grant and a missing required lexical block", async () => {
    const { backend } = await setup();
    await refused(answerLinked("seed", set, { ...backend, entries: [alpha, beta] }), "unavailable_data");
    backend.db.exec("DELETE FROM linked_rows WHERE kind='lexical'");
    await refused(answerLinked("seed", set, backend), "unavailable_data");
  });

  it("linked-answer discards zero-hop hits when the final live fence changes", async () => {
    const { backend } = await setup();
    let checks = 0;
    backend.currentFence = () => ++checks > 4 ? "changed" : input.fence;
    await refused(answerLinked("seed", set, backend, { hops: 0 }), "stale_snapshot");
  });

  it("linked-answer rejects cancellation during an incident batch", async () => {
    const { backend } = await setup();
    let checks = 0;
    const cancel = new AbortController();
    backend.currentFence = () => {
      if (++checks === 5) cancel.abort();
      return input.fence;
    };
    await refused(answerLinked("seed", set, backend, { signal: cancel.signal }), "cancellation");
  });
});

it.each([
  { partition: "" }, { partition: 42 }, { generation: "bad" }, { selectionDigest: "bad" },
  { snapshot: "bad" }, { entries: [] }, { entries: [source] },
  { entries: { 0: alpha, length: 1 } }, { entries: ["bad"] }, { entries: Array(1) },
])("linked-answer rejects malformed ontology-set %# before accessing the host", async change => {
  const query = vi.fn(), authorize = vi.fn();
  await refused(answerLinked("seed", { ...set, ...change } as typeof set,
    { store: "postgres", client: { query }, authorize }), "invalid_input");
  expect(authorize).not.toHaveBeenCalled();
});

it.each([
  ["seed", { hops: 5 }], ["x".repeat(257), {}], [undefined, {}], ["seed", { signal: {} }],
] as const)("linked-answer validates request %# before authorization", async (question, options) => {
  const query = vi.fn(), authorize = vi.fn();
  await refused(answerLinked(question!, set, { store: "postgres", client: { query }, authorize },
    options as never), "invalid_input");
  expect(authorize).not.toHaveBeenCalled();
});

it.skipIf(!hasNodeSqlite)("linked-answer honors cancellation in the final SQLite fence callback", async () => {
  const { backend } = await setup();
  const cancel = new AbortController();
  let checks = 0;
  backend.currentFence = () => {
    if (++checks === 6) cancel.abort();
    return input.fence;
  };
  await refused(answerLinked("seed", set, backend, { hops: 0, signal: cancel.signal }), "cancellation");
});

it.each(["lock", "backend"])("linked-answer rejects a null %s", async field => {
  const backend = { store: "postgres" as const, client: { query: vi.fn() }, authorize: vi.fn() };
  await refused(answerLinked("seed", field === "lock" ? null! : set, field === "backend" ? null! : backend), "invalid_input");
});
