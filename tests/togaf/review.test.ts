import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { readReview, type GapKey } from "../../src/togaf/review.js";
import { coordinates, decisions, evidence, rows } from "../fixtures/togaf/reviews.json";

const bytes = (x: unknown) => Buffer.from(JSON.stringify(x));
const digest = (x: Buffer) => createHash("sha256").update(x).digest("hex");
const d = "review/decisions.json", e = "review/evidence.json";
function input(left = bytes(decisions), right = bytes(evidence)) {
  const header = { coordinates, decisionDigest: digest(left), evidenceDigest: digest(right) };
  const assets = { [d]: { coordinates, bytes: left }, [e]: { coordinates, bytes: right } };
  const read = vi.fn((_scope, path: string) => assets[path]);
  return { header, assets, read, run: () => readReview(header, read, rows) };
}
function invalid(run: () => unknown) {
  try { run(); } catch (err) {
    expect(err).toBeInstanceOf(LinkedRefusal);
    expect(err).toMatchObject({ code: "invalid_input", diagnostics: [
      { code: "togaf-evidence-invalid", severity: "error", path: "review", subjectRef: "snapshot" }] });
    return;
  }
  expect.fail("expected a private review refusal");
}
it("reads only the private revision paths and retains the verified snapshot", () => {
  const { read, run } = input(), result = run();
  expect(read.mock.calls).toEqual([[coordinates, d], [coordinates, e]]);
  expect(result).toMatchObject({ coordinates, decisions, links: [{ active: true }, { active: false }, { active: true }] });
  expect(Object.isFrozen(result.decisions[0])).toBe(true);
  expect(input(bytes([])).run().decisions).toEqual([]);
});
it("invalid review refuses either missing asset, missing pin, byte drift, read failure or different coordinates", () => {
  for (const [path, pin] of [[d, "decisionDigest"], [e, "evidenceDigest"]] as const) {
    const wrongType = input();
    Object.assign(wrongType.assets[path], { bytes: Array.from(wrongType.assets[path].bytes) }); invalid(wrongType.run);
    const missing = input(), unpinned = input(), drift = input(), error = input();
    Reflect.deleteProperty(missing.assets, path); Reflect.deleteProperty(unpinned.header, pin);
    drift.assets[path].bytes = Buffer.concat([drift.assets[path].bytes, Buffer.from(" ")]);
    error.read.mockImplementation(() => { throw Error("unavailable"); });
    for (const test of [missing, unpinned, drift, error]) invalid(test.run);
    for (const key of Object.keys(coordinates)) {
      const different = input();
      different.assets[path].coordinates = { ...coordinates, [key]: key === "revision" ? 6 : "another" };
      invalid(different.run);
    }
  }
});
it("refuses malformed or incomplete header coordinates before reading either file", () => {
  invalid(() => readReview(undefined as never, input().read, rows));
  for (const [key, bad] of [...Object.keys(coordinates).map(k => [k, ""] as const), ["revision", 0], ["revision", 1.5], ["extra", "key"]] as const) {
    const { header, read } = input();
    invalid(() => readReview({ ...header, coordinates: { ...coordinates, [key]: bad } }, read, rows));
    expect(read).not.toHaveBeenCalled();
  }
});
it("requires strict UTF-8, unique decoded keys, JSON and valid evidence despite freshly computed pins", () => {
  const unreadable = input(Buffer.from("broken")); unreadable.header.evidenceDigest = "wrong";
  const decode = vi.spyOn(TextDecoder.prototype, "decode");
  try { invalid(unreadable.run); expect(decode).not.toHaveBeenCalled(); } finally { decode.mockRestore(); }
  expect(unreadable.read.mock.calls.map(c => c[1])).toEqual([d, e]);
  const row = JSON.stringify(decisions[0]);
  for (const bad of [Buffer.from("["), Buffer.from('[{"ver\\u0064ict":"deny",' + row.slice(1) + "]"),
    Buffer.concat([Buffer.from('[{"baselineId":"'), Buffer.from([255]), Buffer.from('",' + row.slice(row.indexOf('"targetId"')) + "]")])])
    invalid(input(bad).run);
  invalid(input(undefined, Buffer.from('{"nodes":[],' + JSON.stringify(evidence).slice(1))).run);
  invalid(input(undefined, bytes({ ...evidence, relations: [] })).run);
});
const approval = decisions[0]!;
it("invalid review checks every required decision field and exact enum under a fresh pin", () => {
  for (const bad of [approval, {}, null, [null], [{ ...approval, extra: false }]]) invalid(input(bytes(bad)).run);
  for (const key of Object.keys(approval)) {
    for (const value of [undefined, "", 1, ...(["beforeId", "afterId"].includes(key) ? [] : [null])])
      invalid(input(bytes([{ ...approval, [key]: value }])).run);
  }
  for (const patch of [{ verdict: "yes" }, { kind: "edit" }, { status: "validated" }])
    invalid(input(bytes([approval, { ...approval, ...patch }])).run);
});
it("looks up all four positions exactly, ignoring repeats and superseded records before detecting conflicts", () => {
  const lookup = (records: unknown[], key: GapKey = approval) => input(bytes(records)).run().decisionFor(key);
  const yes = { conflict: false, replacementApproved: true }, no = { ...yes, replacementApproved: false };
  const deny = { ...approval, verdict: "deny" }, change = { ...approval, kind: "change" };
  expect(lookup([approval, approval, { ...deny, status: "superseded" }])).toEqual(yes);
  for (const patch of [{ baselineId: "b" }, { targetId: "t" }, { beforeId: null }, { afterId: null },
    { kind: "remove" }, { verdict: "deny" }, { status: "superseded" }]) expect(lookup([{ ...approval, ...patch }])).toEqual(no);
  for (const other of [[], [{ ...approval, beforeId: "s1", afterId: "s0" }]]) expect(lookup(other)).toEqual(no);
  expect(lookup([{ ...approval, beforeId: null }], { ...approval, beforeId: "null" })).toEqual(no);
  const add = { ...approval, kind: "add", beforeId: null };
  for (const [a, b] of [[approval, deny], [approval, change], [add, { ...add, verdict: "deny" }]] as const)
    expect(lookup([a, b], a)).toEqual({ ...no, conflict: true });
});
