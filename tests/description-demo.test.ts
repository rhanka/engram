import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { buildFromJson } from "../src/build.js";
import { runConfiguredDataprep, type ConfiguredDataprepResult } from "../src/configured-dataprep.js";
import { serializeGraph } from "../src/graph.js";
import { mergeGraphsFromFiles } from "../src/merge-graphs.js";
import { validateTemplateAgainstMetamodel } from "../src/metamodel/validate.js";
import { compileOntologyOutputs } from "../src/ontology-output.js";
import { normalizeOntologyProfile, parseOntologyProfile } from "../src/ontology-profile.js";
import { validateProfileExtraction } from "../src/profile-validate.js";
import type { Extraction } from "../src/types.js";

const fixture = resolve("tests/fixtures/description-demo");
const folders = ["ordering", "applications", "premises", "organisation", "data"];
const orderDesk = "registry_applications_APP_01";
const counterClerk = "registry_roles_ROLE_01";
const takeOrder = "ordering_take_order";
let scratch: string;

beforeAll(() => {
  mkdirSync(".tmp", { recursive: true });
  scratch = mkdtempSync(resolve(".tmp/description-demo-"));
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function prepare(folder: string, pass = "forward") {
  return runConfiguredDataprep(join(fixture, folder), { stateDir: join(scratch, pass, folder) });
}

function authoredProfile(folder: string) {
  const path = join(fixture, folder, "ontology.yaml");
  return parseOntologyProfile(readFileSync(path, "utf8"), path);
}

function extractionFor(folder: string): Extraction {
  const root = join(fixture, folder);
  const extraction = JSON.parse(readFileSync(join(root, "extraction.json"), "utf8")) as Extraction;
  for (const item of [...extraction.nodes, ...extraction.edges]) {
    item.source_file = join(root, item.source_file);
    for (const citation of item.citations ?? []) {
      if (citation.source_file) citation.source_file = join(root, citation.source_file);
    }
  }
  return extraction;
}

function check(extraction: Extraction, dataprep: ConfiguredDataprepResult) {
  return validateProfileExtraction(extraction, {
    profile: dataprep.profile, registryExtraction: dataprep.registryExtraction,
  });
}

describe("bakery description profiles", () => {
  it.each(folders)("loads %s and admits its engram lineage in the metamodel", async (folder) => {
    expect((await prepare(folder)).profile.id).toBe(`bakery.${folder}`);
    const result = validateTemplateAgainstMetamodel({ ...authoredProfile(folder), lineage: "engram" });
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("accepted");
  });

  it("keeps shared registry node ids across both run orders", async () => {
    const expectedOwners = {
      [orderDesk]: ["ordering", "applications"],
      [counterClerk]: ["applications", "premises", "organisation"],
      registry_business_objects_BO_01: ["ordering", "applications", "data"],
      registry_data_objects_DO_01: ["ordering", "applications", "data"],
    };
    const forward = new Map<string, string[]>();
    const reverse = new Map<string, string[]>();
    for (const [order, pass, result] of [
      [folders, "forward", forward],
      [[...folders].reverse(), "reverse", reverse],
    ] as const) {
      for (const folder of order) {
        result.set(folder, (await prepare(folder, pass)).registryExtraction.nodes.map(({ id }) => id).sort());
      }
    }
    expect(forward).toEqual(reverse);
    for (const [id, owners] of Object.entries(expectedOwners)) {
      expect(folders.filter((folder) => forward.get(folder)?.includes(id))).toEqual(owners);
    }
  });

  it.each(folders)("validates the unpaginated %s extraction using its citation policy", async (folder) => {
    const dataprep = await prepare(folder);
    const extraction = extractionFor(folder);
    const result = check(extraction, dataprep);
    expect(result.valid, JSON.stringify(result.issues)).toBe(true);
    const authored = authoredProfile(folder);
    delete authored.citation_policy;
    const withoutPolicy = check(extraction, { ...dataprep, profile: normalizeOntologyProfile(authored) });
    expect(withoutPolicy.valid).toBe(false);
    expect(withoutPolicy.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "error", message: expect.stringMatching(/page/i) }),
    ]));
  });

  it("refuses uses-application from a task to a data object", async () => {
    const extraction = extractionFor("ordering");
    const edge = extraction.edges.find(({ relation }) => relation === "uses-application")!;
    edge.target = "registry_data_objects_DO_01";
    const result = check(extraction, await prepare("ordering"));
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "error", message: expect.stringMatching(/uses-application.*data-object/i) }),
    ]));
  });

  it("merges five graphs and reaches a counter clerk through the one Order Desk node", async () => {
    const inputs = folders.map((folder) => {
      const path = join(scratch, `${folder}.json`);
      writeFileSync(path, JSON.stringify(serializeGraph(buildFromJson(extractionFor(folder)))));
      return path;
    });
    const { graph } = mergeGraphsFromFiles({ inputs, out: join(scratch, "merged.json") });
    expect(graph.filterNodes((_, node) => node.label === "Order Desk")).toEqual([orderDesk]);
    expect(graph.outboundEdges(takeOrder, orderDesk).some((edge) => graph.getEdgeAttribute(edge, "relation") === "uses-application")).toBe(true);
    expect(graph.outboundEdges(orderDesk, counterClerk).some((edge) => graph.getEdgeAttribute(edge, "relation") === "serving")).toBe(true);
  });

  it.each(folders)("exports every extracted node and relation in %s", async (folder) => {
    const { profile, registries } = await prepare(folder);
    const extraction = extractionFor(folder);
    const outputDir = join(scratch, "ontology", folder);
    compileOntologyOutputs({ outputDir, extraction, profile, registries, config: profile.outputs.ontology });
    const nodes = JSON.parse(readFileSync(join(outputDir, "nodes.json"), "utf8"));
    const relations = JSON.parse(readFileSync(join(outputDir, "relations.json"), "utf8"));
    expect(nodes.flatMap((node: { graph_node_ids: string[] }) => node.graph_node_ids).sort())
      .toEqual(extraction.nodes.map(({ id }) => id).sort());
    const canonical = new Map<string, string>(nodes.flatMap((node: { id: string; graph_node_ids: string[] }) =>
      node.graph_node_ids.map((id) => [id, node.id])));
    expect(relations.map((rel: { source_id: string; type: string; target_id: string }) =>
      [rel.source_id, rel.type, rel.target_id].join("|")).sort()).toEqual(
      extraction.edges.map(({ source, relation, target }) =>
        [canonical.get(source), relation, canonical.get(target)].join("|")).sort(),
    );
  });
});
