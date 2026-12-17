import { describe, expect, it } from "vitest";
import { buildAssertionIndex, type AssertionInput } from "../src/retrieval/linked/assertions.js";
import { formatKey, LinkedRefusal, parseKey, type EntryPin, type RefusalCode } from "../src/retrieval/linked/index.js";
import fixture from "./fixtures/linked/three-graphs.json";

const scope = { pins: fixture.entries.map(e => e.binding as EntryPin), stubs: [] };
const owner = fixture.entries[0]!.graph.key, beta = fixture.entries[1]!.graph.key;
const record = (localId: string) => formatKey({ ...parseKey(owner), kind: "record", localId });
const row = { owner, source: "seed", target: "bud", relation: "feeds", status: "candidate", evidence: "note/1" };
const claims = async (...rows: AssertionInput[]) => (await buildAssertionIndex(scope, rows)).assertions;

async function expectRefusal(result: Promise<unknown>, code: RefusalCode) {
  await expect(result).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(result).rejects.toHaveProperty("code", code);
}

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
      await expectRefusal(claims(explicit, { ...explicit, ...change }), "integrity_failure");
    }
  });

  it("hashes the owner and canonical claim independent of row and qualifier order", async () => {
    const first = { ...row, qualifiers: { zone: "é", season: "spring" } };
    const repeat = { ...row, qualifiers: { season: "spring", zone: "é" } };
    const other = { ...row, qualifiers: { season: "fall", zone: "é" } };
    const prefix = "engram:example-catalog/ALPHA/assertion/sha256%3A";
    const base = { owner, source: record("seed"), predicate: "feeds", target: record("bud"),
      status: "candidate", evidence: "note/1" };
    // SHA-256 of the v1 tuples with qualifier keys in canonical order.
    const expected = [
      { ...base, key: prefix + "0baee3d7fdd4a3b930436913054d7a9ef573d2a5c79ac8fabc4ddfa96de16cdb",
        qualifiers: { season: "spring", zone: "é" } },
      { ...base, key: prefix + "eb66e2cc681d0b96500803d04cd83ad47a5c6de6a0b1be35e3bc73ff447bfd5d",
        qualifiers: { season: "fall", zone: "é" } },
    ];
    for (const result of [await claims(first, other, repeat), await claims(other, repeat)]) {
      expect(result).toStrictEqual(expected);
      expect(result.map(a => Object.keys(a.qualifiers!))).toEqual([["season", "zone"], ["season", "zone"]]);
    }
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
    expect(results.map(a => parseKey(a.key).localId)).toEqual([
      "sha256:ef2d0feebb679d599a45f8dfaa15206d8ef3366cc81d901549072ced14813894",
      "sha256:dac74246270f356b9f3865eac5f7b2037aed30429b11fa32ce01bc01f690e8c4",
    ]);
    await expectRefusal(claims({ ...cross, source_ref: "ALPHA/seed" }), "invalid_input");
    await expectRefusal(claims({ ...cross, target_ref: "ALPHA/bud" }), "invalid_input");
  });

  it.each(["", 123])("refuses cross predicate %j", relation_type => {
    const cross = { owner, source_ref: record("seed"), target_ref: record("bud"), relation_type };
    return expectRefusal(claims(cross as AssertionInput), "invalid_input");
  });

  it.each([
    { source: 1 }, { target: 2 }, { _src: 3 }, { _tgt: 4 }, { _tgt: null, target: false },
    { id: "" }, { id: null }, { id: 1 }, { status: 1 }, { evidence: null }, { evidence: "\ud800" },
    { qualifiers: null }, { qualifiers: "x" }, { qualifiers: [] },
    { qualifiers: { nested: {} } }, { qualifiers: { list: [] } },
    { qualifiers: { k: undefined } }, { qualifiers: { score: NaN } },
  ])("refuses malformed identity material %o", change => {
    return expectRefusal(claims({ ...row, ...change } as AssertionInput), "invalid_input");
  });

  it("coalesces empty and omitted qualifiers and omits the field", async () => {
    const result = await claims({ ...row, qualifiers: {} }, row);
    expect(result).toHaveLength(1);
    expect(result[0]).not.toHaveProperty("qualifiers");
  });

  it("preserves null and other scalar qualifiers", async () => {
    const [claim] = await claims({ ...row, qualifiers: { note: null, count: 0, active: false } });
    expect(claim?.qualifiers).toStrictEqual({ active: false, count: 0, note: null });
  });

  it("keeps status as part of implicit identity", async () => {
    const statuses = ["candidate", "partial", "interpreted", "historical", "confirmed"];
    const result = await claims(...statuses.map(status => ({ ...row, status })));
    expect(result.map(a => a.status).sort()).toEqual([...statuses].sort());
  });
});
