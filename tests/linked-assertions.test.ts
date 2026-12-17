import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildAssertionIndex, type AssertionInput } from "../src/retrieval/linked/assertions.js";
import { formatKey, parseKey, type EntryPin } from "../src/retrieval/linked/index.js";
import fixture from "./fixtures/linked/three-graphs.json";

const scope = { pins: fixture.entries.map(e => e.binding as EntryPin), stubs: [] };
const owner = fixture.entries[0]!.graph.key, beta = fixture.entries[1]!.graph.key;
const record = (localId: string) => formatKey({ ...parseKey(owner), kind: "record", localId });
const row = { owner, source: "seed", target: "bud", relation: "feeds", status: "candidate", evidence: "note/1" };
const claims = async (...rows: AssertionInput[]) => (await buildAssertionIndex(scope, rows)).assertions;

describe("linked-assertions", () => {
  it("qualifies effective local endpoints and scopes explicit IDs to the declaring entry", async () => {
    const explicit = { ...row, id: "a/b", _src: "bud", _tgt: "seed", relation: "" };
    const result = await claims(explicit, { ...explicit }, { ...explicit, owner: beta });
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      key: "engram:example-catalog/ALPHA/assertion/a%2Fb", owner, source: record("bud"),
      target: record("seed"), predicate: "related_to", status: row.status, evidence: row.evidence,
    });
    expect(result[1]).toMatchObject({ owner: beta, key: "engram:example-catalog/BETA/assertion/a%2Fb" });
  });

  it("rejects any conflicting reuse even when only the evidence changed", async () => {
    const explicit = { ...row, id: "same" };
    for (const change of [
      { source: "root" }, { target: "root" }, { relation: "shades" },
      { qualifiers: { season: "spring" } }, { status: "confirmed" }, { evidence: "note/2" },
    ]) {
      await expect(claims(explicit, { ...explicit, ...change })).rejects.toThrow("integrity_failure");
    }
  });

  it("hashes the owner and canonical claim independent of row and qualifier order", async () => {
    const first = { ...row, qualifiers: { zone: "é", season: "spring" } };
    const repeat = { ...row, qualifiers: { season: "spring", zone: "é" } };
    const other = { ...row, qualifiers: { season: "fall", zone: "é" } };
    const result = await claims(first, other, repeat);
    expect(result).toHaveLength(2);
    expect(result).toEqual(await claims(other, repeat));
    expect(JSON.stringify(result)).toBe(JSON.stringify(await claims(repeat, other)));
    const bytes = JSON.stringify(["linked-assertion/v1", owner, record("seed"), "feeds", record("bud"),
      "candidate", repeat.qualifiers, "note/1"]);
    const hash = createHash("sha256").update(bytes).digest("hex");
    expect(result.map(a => a.key)).toContain("engram:example-catalog/ALPHA/assertion/sha256%3A" + hash);
    expect(result.map(a => a.qualifiers)).toContainEqual(first.qualifiers);
  });

  it("retains independent supporting claims even when only the evidence changes", async () => {
    const result = await claims(row, { ...row }, { ...row, evidence: "note/2" });
    expect(result.map(a => a.evidence).sort()).toEqual(["note/1", "note/2"]);
    expect(new Set(result.map(a => a.key)).size).toBe(2);
  });

  it("preserves parallel predicates, opposite arrows and separate explicit IDs", async () => {
    const result = await claims(row, { ...row, relation: "shades" }, { ...row, _src: "bud", _tgt: "seed" },
      { ...row, id: "a" }, { ...row, id: "b" });
    expect(result).toHaveLength(5);
    expect(result.filter(a => a.predicate === "shades")).toHaveLength(1);
    expect(result.filter(a => a.source === record("bud"))).toHaveLength(1);
  });

  it("coalesces a resolved cross row and its equivalent local arrow", async () => {
    const cross = { owner, source_ref: record("seed"), target_ref: record("bud"),
      relation_type: row.relation, status: row.status, evidence: row.evidence };
    const results = await claims(row, cross, { ...cross, owner: beta });
    expect(results).toHaveLength(2);
    expect(results.map(a => a.owner)).toEqual([owner, beta]);
    expect(parseKey(results[0]!.key).localId).not.toBe(parseKey(results[1]!.key).localId);
    await expect(claims({ ...cross, source_ref: "ALPHA/seed" })).rejects.toThrow("invalid_input");
  });

  it("refuses malformed identity material", async () => {
    for (const change of [{ id: "" }, { evidence: "\ud800" }, { qualifiers: { score: NaN } }]) {
      await expect(claims({ ...row, ...change })).rejects.toThrow("invalid_input");
    }
  });

  it("keeps status as part of implicit identity", async () => {
    const statuses = ["candidate", "partial", "interpreted", "historical", "confirmed"];
    const result = await claims(...statuses.map(status => ({ ...row, status })));
    expect(result.map(a => a.status).sort()).toEqual([...statuses].sort());
  });
});
