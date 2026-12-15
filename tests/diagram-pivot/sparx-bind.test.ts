// RED SH1: sparx bindings are bound for reuse across requests of one lineage.
// A second request of the same lineage reuses the bindings of the first and
// creates none; a binding offered for another lineage is refused (plan SH1).
import { describe, expect, it } from "vitest";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { Baseline } from "../../src/diagram-pivot/port.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import { bindSparxBindings } from "../../src/diagram-pivot/sparx-bind.js";
import type { SparxLineage } from "../../src/diagram-pivot/sparx-bind.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { sealState } from "../../src/diagram-pivot/state.js";

const baseline = (viewId = "v1"): Baseline => ({
  sectionId: "s1", viewId, documentDigest: "a".repeat(64), projectionDigest: "b".repeat(64),
  semanticDigest: "c".repeat(64), viewDigest: "d".repeat(64),
});
function entry(foreignId: string, recordRef: string, viewId = "v1"): LedgerEntry {
  const key = occurrenceKey({ viewId, recordRef });
  if (key.status !== "ok") throw new Error("fixture key refused");
  return { foreignId, key: key.key, viewId, recordRef, n: 0, retired: false };
}
const lineage: SparxLineage = { codec: "oef", sectionId: "s1", viewId: "v1" };
const first = entry("tool-guid-1", "rec-1");
const second = entry("tool-guid-2", "rec-2");
const seal = (body: { bindings: readonly LedgerEntry[]; baselines: readonly Baseline[] }) =>
  sealSparxState({ codec: "oef", version: "0.1.0", bindings: body.bindings, baselines: body.baselines });

describe("sparx binding reuse (SH1)", () => {
  it("creates the bindings of a first request, sorted by foreign id", () => {
    const bound = bindSparxBindings(undefined, lineage, [second, first], [baseline()]);
    expect(bound).toMatchObject({ status: "ok", created: 2, reused: 0 });
    if (bound.status !== "ok") throw new Error("first bind refused");
    expect(bound.body.bindings.map((e) => e.foreignId)).toEqual(["tool-guid-1", "tool-guid-2"]);
    expect(bound.body.baselines).toEqual([baseline()]);
  });

  it("reuses every binding of the same lineage on a second request and creates none", () => {
    const firstBind = bindSparxBindings(undefined, lineage, [first, second], [baseline()]);
    if (firstBind.status !== "ok") throw new Error("first bind refused");
    const firstSealed = seal(firstBind.body);
    if (firstSealed.status !== "ok") throw new Error("first seal refused");
    const again = bindSparxBindings(firstSealed.state, lineage, [first, second], [baseline()]);
    expect(again).toMatchObject({ status: "ok", created: 0, reused: 2 });
    if (again.status !== "ok") throw new Error("second bind refused");
    const secondSealed = seal(again.body);
    if (secondSealed.status !== "ok") throw new Error("reuse seal refused");
    expect(secondSealed.state.payload).toBe(firstSealed.state.payload);
    expect(secondSealed.state.digest).toBe(firstSealed.state.digest);
  });

  it("refuses a binding offered for another lineage", () => {
    const foreign = entry("tool-guid-9", "rec-9", "v2");
    expect(bindSparxBindings(undefined, lineage, [foreign], [baseline()])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-conflict" }],
    });
    const firstBind = bindSparxBindings(undefined, lineage, [first], [baseline()]);
    if (firstBind.status !== "ok") throw new Error("first bind refused");
    const prior = seal(firstBind.body);
    if (prior.status !== "ok") throw new Error("first seal refused");
    const other: SparxLineage = { codec: "oef", sectionId: "s1", viewId: "v2" };
    expect(bindSparxBindings(prior.state, other, [foreign], [baseline("v2")])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-conflict" }],
    });
  });

  it("r1_refuses an OEF prior under XMI with the same section and view", () => {
    const oef = bindSparxBindings(undefined, lineage, [first], [baseline()]);
    if (oef.status !== "ok") throw new Error("OEF bind refused");
    const prior = seal(oef.body);
    if (prior.status !== "ok") throw new Error("OEF seal refused");
    const xmi = { ...lineage, codec: "xmi" };
    expect(bindSparxBindings(prior.state, xmi, [first], [baseline()])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-state-invalid", path: "state.codec" }],
    });
  });

  it("r1_refuses two new entries sharing a foreign ID across different records", () => {
    const duplicate = entry(first.foreignId, second.recordRef);
    expect(bindSparxBindings(undefined, lineage, [first, duplicate], [baseline()])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-conflict" }],
    });
  });

  it("r1_refuses to carry s1/v1 bindings into s2/v2 through multiple baselines", () => {
    const next = { ...baseline("v2"), sectionId: "s2" };
    const baselines = [baseline(), next];
    expect(bindSparxBindings(undefined, lineage, [first], baselines)).toMatchObject({ status: "refused" });
    const prior = sealState({ codec: "oef", version: "0.1.0", body: {
      format: CODEC_STATE_FORMAT, keys: [], recordBindings: {}, bindings: [first], baselines,
    } });
    if (prior.status !== "ok") throw new Error("legacy state fixture refused");
    const secondLineage = { ...lineage, sectionId: next.sectionId, viewId: next.viewId };
    const result = bindSparxBindings(prior.state, secondLineage, [entry("tool-guid-9", "rec-9", "v2")], [next]);
    expect(result).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-state-invalid", path: "state.payload.baselines" }],
    });
  });
});
