import { expect, it } from "vitest";
import { adaptTables } from "../src/table-adapter/index.js";
import { B1, S1, R3, R8, book, mapping, pin, row, service, links, components, services } from "./helpers/table-adapter.js";

const profile = "assets@1";
const endpoints = [{ role: "implementation", target: B1 }, { role: "service", target: S1 }];
const realized = { profile, type: "Realizes", endpoints, attributes: {} };

it("registers objects before joining, with byte-identical output across 20 shuffled tabs and rows", () => {
  const extra = Array.from({ length: 17 }, (_, i) => ({
    name: "Inventory " + i, headers: ["Code"], rows: [row(2, "I1"), row(7, "I2")],
  }));
  const tabs = [...book.tabs, ...extra];
  const rules = Object.fromEntries(extra.map(({ name }) => [name, { ...service, domain: name }]));
  const descriptor = { ...mapping, tabs: { ...mapping.tabs, ...rules } };
  const before = JSON.stringify(tabs);
  const out = adaptTables(descriptor, { ...pin, tabs });
  expect(JSON.stringify(tabs)).toBe(before);
  expect(out.diagnostics).toStrictEqual([]);
  expect(Object.keys(out.inventory)).toHaveLength(20);
  expect(out.inventory.Realizations).toStrictEqual({ state: "mapped", rows: 2, accepted: 2 });
  expect(Object.keys(out.entities)).toHaveLength(39);
  expect(out.relations).toStrictEqual({ [R3]: { ...realized, id: R3 }, [R8]: { ...realized, id: R8 } });
  const shuffled = tabs.map((_, i) => tabs[(i * 7 + 3) % 20]!).map(t => ({ ...t, rows: [...t.rows].reverse() }));
  expect(JSON.stringify(adaptTables(descriptor, { ...pin, tabs: shuffled }))).toBe(JSON.stringify(out));
});

it("preserves text keys, typed attributes, false and null with non-positional headers", () => {
  const out = adaptTables(mapping, book);
  const padded = "entity:d52c941226b61e5097fb8b18caa2dd1b2d490e1ce2356d680d7ce747bcce3e70";
  const plain = "entity:f0565723e6d42ea66e1ebbdc9ff83ea0b36abdc3039b4576087af36d72c7a680";
  expect(out.entities[B1]).toStrictEqual({ id: B1, profile, type: "Component", attributes: {
    name: { kind: "text", value: "Store" }, active: { kind: "boolean", value: true },
  } });
  expect(out.entities[padded]?.attributes).toStrictEqual({ active: { kind: "boolean", value: false } });
  expect(out.entities[plain]?.attributes).toStrictEqual({ name: { kind: "text", value: "Remote" } });
  expect(out.observations[B1]?.cells).toStrictEqual({ key: "C3", attributes: { name: "B3", active: "A3" } });
});

it("retains both unscored assertions and rebinds only the moved assertion's evidence", () => {
  const out = adaptTables(mapping, book);
  const evidence = (nativeId: string, row: number) => ({
    ...pin, tab: "Realizations", row, nativeId, rawScore: null,
    cells: { key: "A" + row, source: "B" + row, target: "C" + row, score: "D" + row, attributes: {} },
  });
  expect(out.observations[R3]).toStrictEqual(evidence("R3", 12));
  expect(out.observations[R8]).toStrictEqual(evidence("R8", 17));
  const moved = { ...links, rows: [row(41, "R3", "B1", "S1", null), links.rows[1]!] };
  const next = { revision: "W2", digest: "b".repeat(64) };
  const result = adaptTables(mapping, { ...next, tabs: [components, moved, services] });
  expect(result.relations[R3]).toStrictEqual({ id: R3, ...realized });
  expect(result.observations[R3]).toStrictEqual({ ...evidence("R3", 41), ...next });
});

it("preserves a supplied zero, handles wide tables and never evaluates text", () => {
  const padding = Array.from({ length: 26 }, (_, i) => "field" + i);
  const tab = { ...links, headers: [...padding, ...links.headers], rows: [row(9, ...padding, "=1+1", "B1", "S1", 0)] };
  const result = adaptTables(mapping, { ...pin, tabs: [components, tab, services] });
  expect(Object.values(result.observations).find(o => o.tab === "Realizations")).toStrictEqual({
    ...pin, tab: "Realizations", row: 9, nativeId: "=1+1", rawScore: 0,
    cells: { key: "AA9", source: "AB9", target: "AC9", score: "AD9", attributes: {} },
  });
});

it("resolves the same text in separate domains and diagnoses cross-domain reversal", () => {
  const rule = mapping.tabs.Realizations;
  const config = { ...mapping, tabs: {
    ...mapping.tabs, Services: { ...mapping.tabs.Services, domain: "offers" },
    Realizations: { ...rule, target: { ...rule.target, domain: "offers" } },
  } };
  const rows = [row(2, "R3", "B1", "B1", 0.25), row(3, "R8", "S1", "001", null)];
  const result = adaptTables(config, { ...pin, tabs: [
    components, { ...services, rows: [...services.rows, row(4, "B1")] }, { ...links, rows },
  ] });
  expect(result.diagnostics).toStrictEqual([
    { code: "reversed-ends", tab: "Realizations", cells: ["B3", "C3"], nativeId: "R8" },
  ]);
  expect(result.relations[R3]?.endpoints).toStrictEqual([
    { role: "implementation", target: B1 },
    { role: "service", target: "entity:c3d3d4a2c106a6d609863f771b368e41f3fbee225b41d2a44e7f14cb7e62c28b" },
  ]);
  expect(result.observations[R3]?.rawScore).toBe(0.25);
});
