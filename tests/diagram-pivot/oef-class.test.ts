// RED O3 (classification only, no export): stateless full on the declared subset
// through the SH2 derived-identifier path; rank above 0 and foreign identifiers
// need state and report partial; without state they refuse; outside both classes
// is graph-codec-out-of-scope. No round trip or exported file is required here:
// the round trip that proves each class is O4 acceptance (plan section O3).
import { describe, expect, it } from "vitest";
import { classifyOef, oefConnectionRefs, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefRelationshipRefs } from "../../src/diagram-pivot/oef/oef-map.js";
import { deriveSourceId, resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/", XSI = "http://www.w3.org/2001/XMLSchema-instance", EXT = "urn:sparx:ext:sheet", D = "exchange-3.1";
const enc = new TextEncoder(), EXPECT = { codec: "oef", version: "0.1.0" } as const;
const doc = (body: string): Uint8Array => enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="__MODELID__" version="1">${body}</model>`);
const emptyState = (): CodecState => { const r = resolveSparxIds({ expect: EXPECT, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
const derived = (refs: readonly string[]): string => deriveSourceId(D, refs);

/** A complete file whose every identifier is the derived value of its refs. */
function derivedFile(duplicate = false, extension = false): Uint8Array {
  const mR = oefModelRefs(), e1R = oefElementRefs("BusinessActor", 0), e2R = oefElementRefs("BusinessObject", 0);
  const rR = oefRelationshipRefs("Serving", e1R, e2R, 0), dR = oefDiagramRefs("Application", 0);
  const n1R = oefNodeRefs(dR, e1R, 0), n2R = oefNodeRefs(dR, e2R, 0), cR = oefConnectionRefs(dR, rR, n1R, n2R, 0);
  const e2Id = duplicate ? derived(e1R) : derived(e2R);
  const body = `<name>Model</name>`
    + `<element identifier="${derived(e1R)}" xsi:type="BusinessActor"><name>Actor</name></element>`
    + `<element identifier="${e2Id}" xsi:type="BusinessObject"><name>Object</name></element>`
    + `<relationship identifier="${derived(rR)}" xsi:type="Serving" source="${derived(e1R)}" target="${e2Id}"/>`
    + `<diagram identifier="${derived(dR)}" viewpoint="Application"><name>Main</name>`
    + `<node identifier="${derived(n1R)}" elementRef="${derived(e1R)}"/><node identifier="${derived(n2R)}" elementRef="${e2Id}"/>`
    + `<connection identifier="${derived(cR)}" relationshipRef="${derived(rR)}" source="${derived(n1R)}" target="${derived(n2R)}"/></diagram>`
    + (extension ? `<ext:sheet ext:row="1"/>` : "");
  return enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="${derived(mR)}" version="1">${body}</model>`);
}
/** The same shape with plain foreign identifiers (never the derived values). */
function foreignFile(): Uint8Array {
  const body = `<name>Model</name>`
    + `<element identifier="foreign-e1" xsi:type="BusinessActor"><name>Actor</name></element>`
    + `<element identifier="foreign-e2" xsi:type="BusinessObject"><name>Object</name></element>`
    + `<relationship identifier="foreign-r1" xsi:type="Serving" source="foreign-e1" target="foreign-e2"/>`
    + `<diagram identifier="foreign-d1" viewpoint="Application"><name>Main</name>`
    + `<node identifier="foreign-o1" elementRef="foreign-e1"/><node identifier="foreign-o2" elementRef="foreign-e2"/>`
    + `<connection identifier="foreign-c1" relationshipRef="foreign-r1" source="foreign-o1" target="foreign-o2"/></diagram>`;
  return doc(body.replace("__MODELID__", "foreign-m1"));
}
const SUBJECTS = 8; // model, 2 elements, 1 relationship, 1 diagram, 2 nodes, 1 connection

describe("oef fidelity classification (O3, classification only)", () => {
  it("classifies the declared subset stateless full through derived identifiers, writing no file", () => {
    const first = classifyOef(derivedFile());
    expect(first).toMatchObject({ status: "ok", fidelity: "full", bindings: { created: 0, reused: 0, derived: SUBJECTS } });
    if (first.status !== "ok") return;
    expect(first).not.toHaveProperty("bytes"); expect(first).not.toHaveProperty("pivot");
    const again = classifyOef(derivedFile(), { state: first.state });
    expect(again).toMatchObject({ status: "ok", fidelity: "full", bindings: { created: 0, reused: 0, derived: SUBJECTS } });
    if (again.status === "ok") expect(again.state.payload).toBe(first.state.payload);
  });

  it("refuses a rank above 0 without state as outside both classes, and classifies it partial with state", () => {
    expect(classifyOef(derivedFile(), { rank: 1 })).toMatchObject({
      status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope", kind: "refused", path: "rank" }],
    });
    expect(classifyOef(derivedFile(), { state: emptyState(), rank: 1 })).toMatchObject({ status: "ok", fidelity: "partial" });
  });

  it("refuses a foreign identifier without state and never names the tool identifier", () => {
    const refused = classifyOef(foreignFile());
    expect(refused.status).toBe("refused");
    if (refused.status !== "refused") return;
    expect(refused.diagnostics[0]).toMatchObject({ code: "codec-binding-missing", kind: "unverified" });
    expect(refused.diagnostics.map((d) => d.message).join(" ")).not.toContain("foreign-");
  });

  it("classifies foreign identifiers partial with state, creating then reusing their bindings", () => {
    const first = classifyOef(foreignFile(), { state: emptyState() });
    expect(first).toMatchObject({ status: "ok", fidelity: "partial", bindings: { created: SUBJECTS, reused: 0, derived: 0 } });
    if (first.status !== "ok") return;
    expect(classifyOef(foreignFile(), { state: first.state })).toMatchObject({
      status: "ok", fidelity: "partial", bindings: { created: 0, reused: SUBJECTS, derived: 0 },
    });
  });

  it("gives graph-codec-out-of-scope outside both classes and writes no file in any outcome", () => {
    const refused = classifyOef(foreignFile(), { rank: 2 });
    expect(refused).toMatchObject({ status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope", path: "rank" }] });
    expect(refused).not.toHaveProperty("bytes");
  });

  it("refuses two correctly derived but equal identifiers under the duplicate law (erratum E1)", () => {
    const refused = classifyOef(derivedFile(true), { state: emptyState() });
    expect(refused.status).toBe("refused");
    if (refused.status !== "refused") return;
    expect(refused.diagnostics[0]).toMatchObject({ code: "codec-duplicate-id", kind: "unverified" });
    expect((refused.diagnostics[0] as unknown as { locations: unknown[] }).locations.length).toBeGreaterThanOrEqual(2);
  });

  it("does not class full while a hash-pinned extension payload outside the subset is carried", () => {
    expect(classifyOef(derivedFile(false, true))).toMatchObject({ status: "ok", fidelity: "partial" });
  });
});
