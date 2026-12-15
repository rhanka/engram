// RED SH1: sparx bindings are bound for reuse across requests of one lineage.
// A second request of the same lineage reuses the bindings of the first and
// creates none; a binding offered for another lineage is refused (plan SH1).
import { describe, expect, it } from "vitest";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { Baseline } from "../../src/diagram-pivot/port.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import { bindSparxBindings } from "../../src/diagram-pivot/sparx-bind.js";
import type { SparxLineage } from "../../src/diagram-pivot/sparx-bind.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";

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
    const again = bindSparxBindings(firstBind.body, lineage, [first, second], [baseline()]);
    expect(again).toMatchObject({ status: "ok", created: 0, reused: 2 });
    if (again.status !== "ok") throw new Error("second bind refused");
    const seal = (b: typeof again.body) => sealSparxState({ codec: "oef", version: "0.1.0", bindings: b.bindings, baselines: b.baselines });
    const firstSealed = seal(firstBind.body);
    const secondSealed = seal(again.body);
    if (firstSealed.status !== "ok" || secondSealed.status !== "ok") throw new Error("reuse seal refused");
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
    const other: SparxLineage = { codec: "oef", sectionId: "s1", viewId: "v2" };
    expect(bindSparxBindings(firstBind.body, other, [foreign], [baseline("v2")])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-conflict" }],
    });
  });
});
