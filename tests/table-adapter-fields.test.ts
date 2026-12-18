import { expect, it } from "vitest";
import { adaptTables } from "../src/table-adapter/index.js";
import { B1, R3, R8, component, components, links, mapping, pin, row, service, services } from "./helpers/table-adapter.js";

it("treats __proto__ as an ordinary tab, column, attribute and native key", () => {
  const name = "__proto__";
  const attributes = { [name]: { kind: "text", column: name } } as const;
  const config = { ...mapping, tabs: { [name]: { ...service, attributes } } };
  const sheet = { name, headers: ["Code", name], rows: [row(2, name, "Display")] };
  const out = adaptTables(config, { ...pin, tabs: [sheet] });
  expect(out.diagnostics).toStrictEqual([]);
  expect(Object.entries(out.inventory)).toStrictEqual([[name, { state: "mapped", rows: 1, accepted: 1 }]]);
  expect(Object.keys(out.observations)).toHaveLength(1);
  const [id, observation] = Object.entries(out.observations)[0]!;
  expect(observation).toMatchObject({ tab: name, nativeId: name });
  expect(Object.entries(observation.cells.attributes)).toStrictEqual([[name, "B2"]]);
  expect(Object.entries(out.entities[id]!.attributes)).toStrictEqual([[name, { kind: "text", value: "Display" }]]);
});

it("canonicalizes attribute values, cell addresses and first errors under descriptor permutations", () => {
  const { active, name } = component.attributes;
  const reordered = { ...mapping, tabs: {
    Realizations: mapping.tabs.Realizations, Services: service,
    Components: { ...component, attributes: { active, name } },
  } };
  const rows = [...components.rows, row(8, "bad", 42, "B2")];
  const snapshot = { ...pin, tabs: [services, links, { ...components, rows }] };
  const out = adaptTables(mapping, snapshot);
  expect(Object.keys(out.entities[B1]!.attributes)).toEqual(["active", "name"]);
  expect(Object.keys(out.observations[B1]!.cells.attributes)).toEqual(["active", "name"]);
  expect(out.diagnostics).toStrictEqual([{ code: "invalid-field", tab: "Components", cell: "A8" }]);
  expect(JSON.stringify(adaptTables(reordered, snapshot))).toBe(JSON.stringify(out));
  const changed = { ...pin, tabs: [services, links, { ...components, headers: ["Asset #"] }] };
  const expected = [
    { code: "changed-header", tab: "Components", column: "Live?" },
    { code: "dangling-end", tab: links.name, cell: "B12", nativeId: "R3", reference: "B1" },
    { code: "dangling-end", tab: links.name, cell: "B17", nativeId: "R8", reference: "B1" },
  ];
  expect(adaptTables(mapping, changed).diagnostics).toStrictEqual(expected);
  expect(adaptTables(reordered, changed).diagnostics).toStrictEqual(expected);
});

it("omits whitespace-only text while preserving its address and literal nonblank text", () => {
  const rows = [row(2, false, " \t ", "B1"), row(3, null, " Store ", "B2")];
  const out = adaptTables(mapping, { ...pin, tabs: [services, links, { ...components, rows }] });
  expect(out.diagnostics).toStrictEqual([]);
  expect(out.entities[B1]?.attributes).toStrictEqual({ active: { kind: "boolean", value: false } });
  expect(out.observations[B1]?.cells.attributes.name).toBe("B2");
  expect(Object.values(out.entities).map(e => e.attributes.name)).toContainEqual({ kind: "text", value: " Store " });
});

it("quarantines scores outside the closed probability interval and keeps both boundaries", () => {
  const rows = [row(2, "R1", "B1", "S1", -0.01), row(3, "R2", "B1", "S1", 1.01),
    row(4, "R3", "B1", "S1", 0), row(5, "R8", "B1", "S1", 1)];
  const out = adaptTables(mapping, { ...pin, tabs: [components, services, { ...links, rows }] });
  expect(out.diagnostics).toStrictEqual([
    { code: "invalid-field", tab: links.name, cell: "D2" },
    { code: "invalid-field", tab: links.name, cell: "D3" },
  ]);
  expect(Object.keys(out.relations)).toEqual([R3, R8]);
  expect(out.observations[R3]?.rawScore).toBe(0);
  expect(out.observations[R8]?.rawScore).toBe(1);
});
