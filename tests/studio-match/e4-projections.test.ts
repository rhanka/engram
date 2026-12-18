import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildOfflineArchive, readOfflineArchive } from "../../src/studio-match/archive.js";
import { exportSheetTabsV2, importSheetTabsV2 } from "../../src/sheet-ontology/index.js";
import { multi } from "../helpers/sheet-v2.js";
import { fixture } from "./e4-fixtures.js";

it("projects both re-imported link identities and directed endpoints into Sheet 0.2.0", () => {
  const { ontology } = readOfflineArchive(buildOfflineArchive(fixture()));
  const tab = { ...multi, rows: [...multi.rows,
    ...ontology.entities.map(row => ["entity", "entity:" + row.id, "type: node\nattributes:\n  name: " + row.label]),
    ...ontology.links.map(row => [
      "relation", "relation:" + row.id,
      `type: link\nsource: entity:${row.ends[0]!.entity}\ntarget: entity:${row.ends[1]!.entity}\nattributes: {}`,
    ]),
  ] };
  const output = exportSheetTabsV2([tab]);
  if (!output.ok) throw output;
  expect(output.tabs[0]!.rows[1]![2]).toBe("format: engram.sheet-diagram/0.2.0");
  expect(output.tabs[0]!.rows.filter(row => row[0] === "relation").map(row => row.slice(1, 3))).toEqual([
    ["relation:R3", "type: link\nsource: entity:B1\ntarget: entity:S1\nattributes: {}"],
    ["relation:R8", "type: link\nsource: entity:B1\ntarget: entity:S1\nattributes: {}"],
  ]);
  const imported = importSheetTabsV2(output.tabs);
  expect(imported).toMatchObject({ ok: true });
});

const togafSource = new URL("../../src/togaf/", import.meta.url);
const togafPolicy = new URL("../../profiles/togaf/0.1.0/archimate.json", import.meta.url);
const togafGate = !existsSync(togafSource) ? "src/togaf absent" : !existsSync(togafPolicy) ? "profile 0.1.0 assets absent" : "";
it.skipIf(Boolean(togafGate))(togafGate
  ? `TOGAF projection requires its admitted profile in planned Engram 0.33.0 (${togafGate})`
  : "projects both archive link identities through the admitted TOGAF 0.1.0 matrix", async () => {
  const { createProjection } = await import("../../src/togaf/" + "matrix.ts");
  const { verifyArchimate } = await import("../../src/togaf/" + "carriers.ts");
  const policy = JSON.parse(readFileSync(togafPolicy, "utf8"));
  const project = createProjection(verifyArchimate(policy, policy.profilePin));
  const input = fixture();
  const archived = readOfflineArchive(buildOfflineArchive({ ...input, ontology: {
    ...input.ontology, profile: "togaf@0.1.0",
    predicates: [{ ...input.ontology.predicates[0]!, id: "realizes", roles: ["SBB", "ABB"] }],
    links: input.ontology.links.map(link => ({
      ...link, type: "realizes", ends: [{ role: "SBB", entity: "B1" }, { role: "ABB", entity: "S1" }],
    })),
  } }));
  const result = archived.ontology.links.map(link => {
    const [from, to] = link.ends;
    return [link.id, project("core", {
      predicate: link.type,
      from: { id: from!.entity, role: from!.role, type: "business-process", kind: "BusinessProcess" },
      to: { id: to!.entity, role: to!.role, type: "business-service", kind: "BusinessService" },
      claim: { type: "realization", directed: true, ends: [
        { role: "source", entity: from!.entity }, { role: "target", entity: to!.entity },
      ] },
    })];
  });
  expect(result).toEqual([
    ["R3", { report: { ok: true, diagnostics: [] }, omitted: false }],
    ["R8", { report: { ok: true, diagnostics: [] }, omitted: false }],
  ]);
});
