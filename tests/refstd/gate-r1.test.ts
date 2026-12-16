import { expect, it } from "vitest";
import { admit } from "../../src/refstd/gate.js";
import { clearance, fixture, list, nodes, registry, source } from "./gate-fixture.js";

it("r1_refuses a registry admission whose pinned code list has no clearance", () => {
  const input = fixture({ root: registry, clearances: [clearance(registry)] });
  expect(admit(input)).toMatchObject({ ok: false, code: "refstd-gate-claim-mismatch" });
});
it("r1_refuses an external id adjacent to sentence punctuation in engine sources", () => {
  for (const text of ["// Implements std-a.", "// Implements (std-a).", "// Implements std-a, as specified."]) {
    expect(admit({ ...fixture(), engineSources: [{ path: "engine.ts", text }] }))
      .toMatchObject({ ok: false, code: "refstd-gate-external-id", node: "engine.ts" });
  }
});
it("r1_refuses publish=no with a valid clearance and freshly signed receipts", () => {
  const noPublish = nodes.map((node) => node.kind === "source" ? { ...node, publish: "no" as const } : node);
  const input = fixture({ root: registry, nodeSet: noPublish, clearances: [clearance(registry, true, noPublish), clearance(list, true, noPublish)] });
  expect(admit(input)).toMatchObject({ ok: false, code: "refstd-closure-refused", node: source.id });
  const control = fixture({ root: registry, clearances: [clearance(registry, true, nodes), clearance(list, true, nodes)] });
  expect(admit(control)).toMatchObject({ ok: true, root: registry.id });
});
