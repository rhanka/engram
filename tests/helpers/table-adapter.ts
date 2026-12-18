import type { TableMapping, TableRow, TableTab, WorkbookSnapshot } from "../../src/table-adapter/index.js";

export const pin = { revision: "W1", digest: "a".repeat(64) };
export const component = {
  kind: "entity", domain: "assets", type: "Component", key: "Asset #",
  attributes: { name: { column: "Display name", kind: "text" }, active: { column: "Live?", kind: "boolean" } },
  nulls: ["n/a"],
} as const;
export const service = { kind: "entity", domain: "assets", type: "Service", key: "Code" } as const;
export const realization = {
  kind: "relation", domain: "links", type: "Realizes", key: "Claim", score: "Rating",
  source: { column: "Provider", role: "implementation", domain: "assets", type: "Component" },
  target: { column: "Offer", role: "service", domain: "assets", type: "Service" },
} as const;
export const mapping = {
  version: 1, namespace: "catalog", profile: "assets@1",
  tabs: { Components: component, Services: service, Realizations: realization },
} as const satisfies TableMapping;

export function row(row: number, ...values: TableRow["values"]): TableRow { return { row, values }; }
export const components: TableTab = {
  name: "Components", headers: ["Live?", "Display name", "Asset #"],
  rows: [row(3, true, "Store", "B1"), row(5, false, "n/a", "001"), row(6, null, "Remote", "1")],
};
export const services: TableTab = { name: "Services", headers: ["Code"], rows: [row(2, "S1"), row(3, "S2")] };
export const links: TableTab = {
  name: "Realizations", headers: ["Claim", "Provider", "Offer", "Rating"],
  rows: [row(12, "R3", "B1", "S1", null), row(17, "R8", "B1", "S1", "")],
};
export const book: WorkbookSnapshot = { ...pin, tabs: [links, services, components] };

// Literal SHA-256 vectors for the four-string tuples in the workbook decision.
export const B1 = "entity:2a1fd0a5406c2b3e973bf3f4cecba39c7d6140a6a95ab16ef1a965e3e1d71259";
export const S1 = "entity:9074b62cd5c0215d577df413ed062e3320903f3d26ac8887aa9eaf467ebe802e";
export const R3 = "relation:684c47b30b9e2cd14642847e1c2f8185bc1ff868f51c912e6ce8f61ff6272c5d";
export const R8 = "relation:363bf70e62e73b34a4b52000ee57e6a97cdc26119da4c2f39a6f9f48cda3a792";
