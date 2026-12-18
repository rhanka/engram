import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { openState, sealState } from "../../src/diagram-pivot/codecs.js";
import { KEY_ALT, RUN_ALT, baseline, body, EXPECT, refusalOf, codesOf, sha256Of, sealed, opened } from "./state-helpers.js";

describe("codec-state: what the payload holds", () => {
  it("round-trips record bindings beside the occurrence ledger", () => {
    const original = { ...body(), recordBindings: { "element-1": "ent-1", "element-2": "ent-2" } };
    expect(opened(sealed(original))).toEqual(original);
  });

  it("seals file state without a run", () => {
    const { run: _run, ...file } = body({ keys: [] });
    expect(opened(sealed(file))).toEqual(file);
  });

  it("requires a run for execution keys", () => {
    const { run: _run, ...file } = body();
    const result = sealState({ ...EXPECT, body: file });
    expect(refusalOf(result).diagnostics).toMatchObject([{ code: "codec-state-invalid", path: "state.payload.run" }]);
  });

  const conflicts = [
    ["contradictory live bindings", false, false, "f-2"],
    ["a retired key rebound", true, false, "f-2"],
    ["a retired key rebound and retired again", true, true, "f-2"],
    ["duplicate retired foreign IDs", true, true, "f-1"],
  ] as const;

  it.each(conflicts)("refuses %s on seal", (_name, firstRetired, secondRetired, foreignId) => {
    const entry = body().bindings[0]!;
    const invalidBody = body({
      bindings: [{ ...entry, retired: firstRetired }, { ...entry, foreignId, retired: secondRetired }],
    });
    expect(codesOf(sealState({ ...EXPECT, body: invalidBody }))).toEqual(["codec-binding-conflict"]);
  });

  it.each(conflicts)("propagates %s as a binding conflict on import", (_name, firstRetired, secondRetired, foreignId) => {
    const entry = body().bindings[0]!;
    const invalidBody = body({
      bindings: [{ ...entry, retired: firstRetired }, { ...entry, foreignId, retired: secondRetired }],
    });
    // Valid canonical bytes and digest isolate the semantic import check.
    const payload = canonicalBytes(invalidBody);
    const imported = openState({ ...EXPECT, payload, digest: sha256Of(payload) }, EXPECT);
    expect(codesOf(imported)).toEqual(["codec-binding-conflict"]);
  });

  it("refuses a lone surrogate in a foreign ID", () => {
    const entry = { ...body().bindings[0]!, foreignId: "\ud800" };
    expect(sealState({ ...EXPECT, body: body({ bindings: [entry] }) })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-state-invalid", path: "state.payload" }],
    });
  });

  it("seals the run, the sealed keys, the binding ledger and the baselines", () => {
    const state = sealed(body({ run: RUN_ALT, keys: [{ ...body().keys[0]!, idempotencyKey: KEY_ALT }] }));
    const read = opened(state);
    expect(read.run).toBe(RUN_ALT);
    expect(read.keys).toEqual([{ ...body().keys[0]!, idempotencyKey: KEY_ALT }]);
    expect(read.bindings).toEqual(body().bindings);
    expect(read.baselines).toEqual([baseline()]);
  });
});
