import { expect, it } from "vitest";
import { admit } from "../../src/refstd/gate.js";
import { clearance, fixture, hash, list, nodes, registry, source } from "./gate-fixture.js";

const unrelatedList = (id: string, patch: Partial<typeof list>) => ({
  id, kind: "code-list" as const, standard: "std-a", release: "rel-1", scope: "family-x",
  contentDigest: hash(id), deps: [source.id], ...patch,
});
const registryFixture = (nodeSet: typeof nodes) => fixture({
  root: registry, nodeSet, clearances: [clearance(registry, true, nodeSet), clearance(list, true, nodeSet)],
});

it("r2_admits a std-a registry admission with an unrelated std-b code list present", () => {
  const nodeSet = [...nodes, unrelatedList("list-b", { standard: "std-b" })];
  expect(admit(registryFixture(nodeSet))).toMatchObject({ ok: true, root: registry.id });
});
it("r2_admits a std-a registry admission with an unrelated rel-2 code list present", () => {
  const nodeSet = [...nodes, unrelatedList("list-rel2", { release: "rel-2" })];
  expect(admit(registryFixture(nodeSet))).toMatchObject({ ok: true, root: registry.id });
});
it("r2_admits a std-a registry admission with an unrelated family-y code list present", () => {
  const nodeSet = [...nodes, unrelatedList("list-fam-y", { scope: "family-y" })];
  expect(admit(registryFixture(nodeSet))).toMatchObject({ ok: true, root: registry.id });
});
it("r2_refuses publish=no at the source with both clearances and admits the publish=yes control", () => {
  const noPublish = nodes.map((node) => node.kind === "source" ? { ...node, publish: "no" as const } : node);
  const refused = fixture({ root: registry, nodeSet: noPublish, clearances: [clearance(registry, true, noPublish), clearance(list, true, noPublish)] });
  expect(admit(refused)).toMatchObject({ ok: false, code: "refstd-closure-refused", node: source.id });
  expect(admit(registryFixture(nodes))).toMatchObject({ ok: true, root: registry.id });
});
