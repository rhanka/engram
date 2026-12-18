import { it, expect } from "vitest";
import { studioDataset } from "../../studio/src/host/reader.js";
import { bundle, proof, signal, meta, rejects, answer } from "./bundle.js";

const raw = bundle.reconciliation;
const queue = (reconciliation, hashes: Partial<typeof proof> = proof, offset = 0, limit = 1) =>
  studioDataset(meta, { ...bundle, reconciliation }, hashes).queue(offset, limit, signal);
it("preserves pair identity, score details, bounded paging and independent freshness", async () => {
  expect(await queue(raw)).toEqual({ revision: "001", coverage: "complete", freshness: "current",
    total: 1, offset: 0, limit: 1, rows: [{ rowId: "pair", leftId: "a", rightId: "b", score: 0.7, tier: "exact",
      status: "candidate", reasons: ["alias"], sharedTerms: ["name"], evidenceIds: ["e"],
      details: [{ label: "shared_neighbours", value: "2" }, { label: "shared_relation_types", value: "out:reports" }] }] });
  expect(await queue({ ...raw, schema: raw.schema.replace("engram", "graphify"), total: 2 }, {}))
    .toMatchObject({ coverage: "partial", freshness: "unknown" });
  expect(await queue({ items: [], total: 0 })).toBeNull();
  expect(await queue({ ...raw, items: [], total: 0 })).toMatchObject({ coverage: "complete", rows: [] });
  for (const change of [{ stale: true }, { graph_hash: "bad" }, { profile_hash: "bad" }])
    expect((await queue({ ...raw, ...change }))!.freshness).toBe("stale");
  const page = { ...raw, items: [...raw.items, { ...raw.items[0], id: "pair2" }], total: 2 };
  expect((await queue(page, proof, 1))!.rows.map(x => x.rowId)).toEqual(["pair2"]);
  expect((await queue(page))!.rows.map(x => x.rowId)).toEqual(["pair"]);
  expect(await queue({ ...raw, offset: 1, total: 2 }, proof, 1)).toMatchObject({ coverage: "partial", offset: 1 });
});
it("refuses producer schema, invalid joins, duplicate rows, malformed pages and counters", async () => {
  for (const change of [{ schema: raw.schema.replace("_response","") }, { schema: "wrong" }, { schema: undefined },
    { items: {} }, { limit: 0 }, { offset: -1 }, { total: 0 }, { stale: "no" }, { graph_hash: "" }, { profile_hash: "" },
    { total: 2, items: [...raw.items, ...raw.items] }, { total: 2 ** 53 }])
    await rejects(() => queue({ ...raw, ...change }));
  for (const change of [{ score: NaN }, { id: "" }, { candidate_id: "no" }, { canonical_id: "no" },
    { reasons: 1 }, { evidence_refs: [2] }, { shared_terms: null }, { status: "" }])
    await rejects(() => queue({ ...raw, items: [{ ...raw.items[0], ...change }] }));
  await rejects(() => queue(raw, proof, -1));
  await rejects(() => queue(raw, proof, 0, 0));
});
it("projects ranked evidence, nullable prose, refusal and unavailable independently", async () => {
  const search = (view, s = signal) => studioDataset(meta, bundle, proof, () => view).search!("Who?", s);
  expect(await search(answer)).toEqual({ question: "Who?", outcome: "results", answer: null, topId: "a",
    ranked: [{ entityId: "a", label: "Ada", rank: 1, score: 2, communityId: "0", quote: "Ada", evidenceIds: ["a#1"],
      metrics: [{ label: "specificity", value: 2 }, { label: "ppr", value: 0.1 }] }],
    details: [{ label: "Seed", value: "Ada" }, { label: "Community", value: "Group" }] });
  expect(await search({ ...answer, answer: "fabricated" })).toMatchObject({ answer: null });
  expect(await search({ ...answer, mode: "online", answer: "Hi" })).toMatchObject({ answer: "Hi" });
  expect(await search({ ...answer, refused: true })).toMatchObject({ outcome: "refused" });
  expect(await search({ ...answer, entities: [], top: null })).toMatchObject({ outcome: "empty", topId: null });
  expect(await search(null)).toMatchObject({ outcome: "unavailable" });
  for (const change of [{ graphSignature: "x" }, { groundingSignature: "x" }, { entities: [{ ...answer.top, score: NaN }] },
    { entities: [{ ...answer.top, nodeId: "unknown" }] }]) await rejects(() => search({ ...answer, ...change }));
  await rejects(() => search(answer, AbortSignal.abort()), "cancellation");
});
it("distinguishes incomplete verification, cancellation during search and repeated quotes", async () => {
  for (const hashes of [{ graphHash: "G" }, { profileHash: "P" }])
    expect((await queue(raw, hashes))!.freshness).toBe("unknown");
  for (const bad of [{ ...raw, limit: 1, total: 2, items: [raw.items[0], { ...raw.items[0], id: "p2" }] },
    { ...raw, limit: 1.1 }, { items: [], total: 0, extra: true }, { items: [], total: 1 }, { items: raw.items, total: 0 }])
    await rejects(() => queue(bad));
  await rejects(() => queue(raw, proof, 1, 1.5));
  const ctrl = new AbortController();
  const d = studioDataset(meta, bundle, proof, () => { ctrl.abort(); return null; });
  await rejects(() => d.search!("Who?", ctrl.signal), "cancellation");
  const dup = structuredClone(bundle);
  dup.entities.a.citations.citations[1].quote = "Ada";
  const result = await studioDataset(meta, dup, proof, () => answer).search!("Who?", signal);
  expect(result.ranked[0].evidenceIds).toEqual([]);
});
it("never treats a malformed empty envelope as the exact two-key fallback", async () => {
  await rejects(() => queue({ ...raw, items: [], total: 0, limit: 0 }));
  await rejects(() => queue({ items: "", total: 0 }));
});
it("requires real retrieval proofs and rejects invalid ranked results", async () => {
  const search = (change, stamps: Partial<typeof proof> = proof) =>
    studioDataset(meta, bundle, stamps, () => ({ ...answer, ...change })).search!("Who?", signal);
  await rejects(() => search({ graphSignature: undefined }, { groundingSignature: "T" }));
  await rejects(() => search({ groundingSignature: undefined }, { graphSignature: "S" }));
  await rejects(() => search({ top: { nodeId: "other" } }));
  await rejects(() => search({ entities: [{ ...answer.top, nodeId: "missing" }], top: { nodeId: "missing" } }));
  await rejects(() => search({ entities: [{ ...answer.top, rank: 0 }] }));
  await rejects(() => search({ entities: null }));
  for (const item of [null, { ...raw.items[0], tier: 1 }]) await rejects(() => queue({ ...raw, items: [item] }));
  expect((await queue({ ...raw, items: [{ ...raw.items[0], tier: undefined }] }))!.rows[0].rowId).toBe("pair");
});
