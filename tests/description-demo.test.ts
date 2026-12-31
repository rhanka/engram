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
import { buildProfileChunkPrompt } from "../src/profile-prompts.js";
import { validateProfileExtraction } from "../src/profile-validate.js";
import { mergeSemanticArtifacts } from "../src/skill-runtime.js";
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
  it("carries a relation attribute through normalization, prompting and graph assembly", async () => {
    const state = await prepare("applications");
    expect(state.profile.relation_types.realization.attributes).toMatchObject({
      reality: { kind: "enum", values: ["existing", "planned", "proposed"] },
    });
    const prompt = buildProfileChunkPrompt(state, { filePath: "applications.md", fileType: "document" });
    expect(prompt).toContain("Function that an application offers.");
    expect(prompt).toMatch(/realization[^\n]*\n[^\n]*reality[^\n]*existing[^\n]*planned[^\n]*proposed/);
    expect(prompt).toContain("order screen");
    expect(prompt).toContain(orderDesk);
    expect(prompt).toMatch(/profile nodes[^\n]*attributes/);
    expect(prompt).toMatch(/profile edges[^\n]*attributes/);
    const graph = buildFromJson(extractionFor("applications"));
    const relation = graph.outboundEdges(orderDesk, "applications_order_capture")[0]!;
    expect(graph.getEdgeAttributes(relation)).toMatchObject({ attributes: { reality: "existing" } });
  });

  it("shows all small registry records and only matching records above the limit", async () => {
    const state = await prepare("ordering");
    const chunk = { filePath: "ordering.md", fileType: "document", text: "We handle RETAIL SALE." };
    const full = buildProfileChunkPrompt(state, chunk, { maxRegistrySamplesPerRegistry: 2 });
    expect(full).toMatch(/Counter Order[^\n]*catalogue=shop/);
    const filtered = buildProfileChunkPrompt(state, chunk, { maxRegistrySamplesPerRegistry: 1 });
    expect(filtered).toMatch(/Counter Sale[^\n]*catalogue=trade/);
    expect(filtered).not.toContain("Take a Counter Order");
  });

  it.each([true, false])("hashes relation attributes with metamodel v1 = %s", (v1) => {
    const profile = authoredProfile("applications");
    if (!v1) {
      delete profile.metamodel_version;
      delete profile.annotation_authority;
    }
    const before = normalizeOntologyProfile(profile);
    const relation = profile.relation_types!.realization;
    relation.attributes = { ...relation.attributes, observed: { kind: "timestamp" } };
    relation.description = "Provides a service.";
    const after = normalizeOntologyProfile(profile);
    expect(after.relation_types.realization.description).toBe("Provides a service.");
    expect(after.profile_hash).not.toBe(before.profile_hash);
    delete relation.description;
    expect(normalizeOntologyProfile(profile).profile_hash).not.toBe(before.profile_hash);
  });

  it("accepts omitted registry endpoints and rejects unknown IDs and invalid attributes", async () => {
    const state = await prepare("applications");
    const extraction = extractionFor("applications");
    const desk = extraction.nodes.shift()!;
    expect(check(extraction, state).issues.filter((issue) => issue.severity === "error")).toEqual([]);
    extraction.edges[0]!.source = "registry_applications_APP_99";
    expect(check(extraction, state).baseErrors[0]).toContain("APP_99");
    extraction.edges[0]!.source = orderDesk;
    extraction.nodes.push({ ...desk, registry_record_id: "APP-99", attributes: { hosting: "hybrid" } });
    extraction.edges[0]!.attributes = { reality: "imagined", extra: "unknown" };
    const issues = check(extraction, state).issues.map(({ message }) => message);
    expect(issues.join("\n")).toMatch(/unknown registry record applications:APP-99/);
    expect(issues.join("\n")).toMatch(/hosting must be enum/);
    expect(issues.join("\n")).toMatch(/reality must be enum/);
    expect(issues.join("\n")).toMatch(/extra is unknown/);
  });

  it("validates relation timestamps and rejects invalid dates", async () => {
    const state = await prepare("applications");
    const profile = authoredProfile("applications");
    const relation = profile.relation_types!.realization;
    relation.attributes = { ...relation.attributes, observed: { kind: "timestamp" } };
    const extraction = extractionFor("applications");
    const edge = extraction.edges[0]!;
    const context = { ...state, profile: normalizeOntologyProfile(profile) };
    edge.attributes = { observed: "2026-01-28T11:00:00-05:00" };
    expect(check(extraction, context).valid).toBe(true);
    edge.attributes = { observed: "2026-02-30T11:00:00Z" };
    expect(check(extraction, context).issues.map(({ message }) => message).join("\n")).toMatch(/observed must be timestamp/);
  });

  it("merges two Order Desk chunks and duplicate links without losing attributes or citations", async () => {
    const state = await prepare("applications");
    const desk = extractionFor("applications").nodes[0]!;
    const edge = extractionFor("applications").edges[0]!;
    const citations = [{ source_file: "other.md" }];
    const conflicts: string[] = [];
    const result = mergeSemanticArtifacts({
      nodes: [{ ...desk, label: "order screen", status: "candidate", attributes: { hosting: "on-site" } }],
      edges: [{ ...edge, attributes: { reality: "existing" } }],
    }, {
      nodes: [{ ...desk, citations, attributes: { reality: "existing", hosting: "online" } }],
      edges: [{ ...edge, citations, attributes: { period: "January 2026" } }],
    }, { registryExtraction: state.registryExtraction, warn: (message) => conflicts.push(message) });
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({ label: "Order Desk", status: "validated", attributes: { hosting: "on-site", reality: "existing" } });
    expect(result.nodes[0]!.citations).toHaveLength(2);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]!.attributes).toEqual({ reality: "existing", period: "January 2026" });
    expect(result.edges[0]!.citations).toHaveLength(2);
    expect(conflicts).toEqual([expect.stringMatching(/APP_01.*hosting.*online/)]);
  });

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
