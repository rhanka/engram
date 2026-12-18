import { expect, it } from "vitest";
import { adaptTables } from "../src/table-adapter/index.js";
import { exportDiagramToSheetRows, importSheetRowsToDiagram, type MetamodelResolver,
  type ResolvedMetamodel } from "../src/sheet-ontology/index.js";
import { B1, S1, R3, R8, book, mapping } from "./helpers/table-adapter.js";

const model: ResolvedMetamodel = {
  metamodel: "assets", ref: "1.0.0", profileId: "assets@1", contentDigest: "b".repeat(64),
  sheetColumns: [], mapping: [], baseRef: null, nativeStatus: "custom-unlinked", pin: null,
  projection: {
    profile: "assets@1", completeness: "complete", portTypes: [], constraints: [], limits: {},
    entityTypes: [
      { id: "Component", label: "Component", attributes: [
        { name: "name", kind: "text", maxLength: 100 }, { name: "active", kind: "boolean" },
      ] },
      { id: "Service", label: "Service", attributes: [] },
    ],
    relationTypes: [{ id: "Realizes", label: "Realizes", direction: "directed", attributes: [],
      roles: ["implementation", "service"].map(role => ({ role, targets: ["entity"], cardinality: { min: 1, max: 1 } })),
    }],
  },
};
const resolver: MetamodelResolver = {
  resolve: (name, ref) => name === "assets" && ref === "1.0.0" ? model : null,
  resolveByProfileId: id => id === "assets@1" ? [model] : [],
  listPins: () => [],
};

it("passes both assertions through the native Sheet /1 writer and reader", () => {
  const { entities, relations } = adaptTables(mapping, book);
  const document = {
    documentId: "document:inventory", profileRefs: ["assets@1"], schemaVersion: { major: 1, minor: 1 },
    revision: 1, entities, relations, typeDefinitions: {}, ports: {}, resources: {}, extensions: [],
  };
  const result = exportDiagramToSheetRows({ document }, resolver);
  expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true);
  if (!result.ok) return;
  expect(result.rows[0]).toStrictEqual(["type", "key", "value"]);
  expect(result.rows[1]?.[2]).toContain("engram.sheet-diagram/1");
  expect(result.rows.filter(r => r[0] === "relation").map(r => r[1])).toStrictEqual([R8, R3]);
  const imported = importSheetRowsToDiagram(result.rows, resolver);
  expect(imported.ok, JSON.stringify(imported.diagnostics)).toBe(true);
  expect(imported.bundle?.document.relations[R3]?.endpoints).toStrictEqual([
    { role: "implementation", target: B1 }, { role: "service", target: S1 },
  ]);
  expect(imported.bundle?.document.relations).toStrictEqual(relations);
  expect(imported.bundle?.document.entities).toStrictEqual(entities);
});
