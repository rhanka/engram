import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { buildFromJson } from "../src/build.js";
import { checkSemanticCache, saveSemanticCache } from "../src/cache.js";
import { runConfiguredDataprep, type ConfiguredDataprepResult } from "../src/configured-dataprep.js";
import { gitRevParse } from "../src/git.js";
import * as git from "../src/git.js";
import { serializeGraph } from "../src/graph.js";
import { mergeGraphsFromFiles } from "../src/merge-graphs.js";
import { validateTemplateAgainstMetamodel } from "../src/metamodel/validate.js";
import { compileOntologyOutputs } from "../src/ontology-output.js";
import { normalizeOntologyProfile, parseOntologyProfile } from "../src/ontology-profile.js";
import { scanPortableEngramArtifacts } from "../src/portable-artifacts.js";
import { buildProfileChunkPrompt } from "../src/profile-prompts.js";
import { validateProfileExtraction } from "../src/profile-validate.js";
import { main as runRuntime, mergeSemanticArtifacts } from "../src/skill-runtime.js";
import { readClaimDocuments } from "../src/annotation-authority/collection.js";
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

function copyFixture(name: string) {
  const root = join(scratch, name);
  cpSync(fixture, root, { recursive: true });
  return root;
}

function compileDigest(
  project: string,
  state: ConfiguredDataprepResult,
  extraction = state.registryExtraction,
) {
  const outputDir = join(project, ".engram/ontology");
  compileOntologyOutputs({
    outputDir, authorityRoot: project, extraction, profile: state.profile,
    registries: state.registries, config: state.profile.outputs.ontology,
  });
  return JSON.parse(readFileSync(join(outputDir, "manifest.json"), "utf8"));
}

describe("description profile digests and portability", () => {
  it("keeps the manifest hashes after relocation and a semantic cache hit", async () => {
    const first = join(copyFixture("digest-fresh"), "ordering");
    const second = join(copyFixture("digest-cached"), "ordering");
    const firstState = await runConfiguredDataprep(first);
    const secondState = await runConfiguredDataprep(second);
    const document = "documents/ordering.md";
    const semantic: Extraction = JSON.parse(readFileSync(join(first, "extraction.json"), "utf8"));
    expect(saveSemanticCache(semantic.nodes, semantic.edges, [], second)).toBe(1);
    const [nodes, edges, , misses] = checkSemanticCache([join(second, document)], second);
    expect(misses).toEqual([]);
    const fresh = structuredClone(semantic);
    for (const item of [...fresh.nodes, ...fresh.edges]) {
      item.source_file = join(first, item.source_file);
      for (const citation of item.citations ?? []) {
        citation.source_file = join(first, citation.source_file!);
      }
    }
    const extraction = {
      ...fresh,
      nodes: [...firstState.registryExtraction.nodes, ...fresh.nodes],
      edges: [...firstState.registryExtraction.edges, ...fresh.edges],
      input_tokens: 250, output_tokens: 50,
    };
    const expected = compileDigest(first, firstState, extraction);
    const cached = {
      ...semantic,
      nodes: [...secondState.registryExtraction.nodes, ...nodes as Extraction["nodes"]].reverse(),
      edges: [...secondState.registryExtraction.edges, ...edges as Extraction["edges"]].reverse(),
    };
    expect(compileDigest(second, secondState, cached)).toMatchObject({
      graph_hash: expected.graph_hash, profile_hash: expected.profile_hash,
    });
    cached.edges.find(({ relation }) => relation === "SequenceFlow")!.citations = [
      { source_file: document, paragraph_id: "a different passage" },
    ];
    expect(compileDigest(second, secondState, cached).graph_hash).not.toBe(expected.graph_hash);
  });

  it.each(folders)("passes portable-check for %s with shared registry paths", async (folder) => {
    const project = join(copyFixture(`portable-${folder}`), folder);
    const state = await runConfiguredDataprep(project);
    compileDigest(project, state);
    const stateDir = join(project, ".engram");
    const outputDir = join(stateDir, "ontology");
    const nodes = JSON.parse(readFileSync(join(outputDir, "nodes.json"), "utf8"));
    expect(nodes[0]?.source_refs[0]).toMatch(/^\.\.\/references\//);
    if (folder === "ordering") {
      expect(readFileSync(join(outputDir, "relations.json"), "utf8")).toContain("../references/processes.csv#row 2");
    }
    const result = scanPortableEngramArtifacts(stateDir);
    expect(result.checkedFiles).toContain("ontology/manifest.json");
    expect(result.issues).toEqual([]);
  });

  it("refuses a path that leaves the Git worktree", async () => {
    const project = join(copyFixture("portable-escape"), "ordering");
    const state = await runConfiguredDataprep(project);
    const gitRoot = gitRevParse(project, ["--show-toplevel"]);
    const escaped = relative(project, join(dirname(gitRoot), "outside.md"));
    const extraction = structuredClone(state.registryExtraction);
    const edge = extraction.edges[0]!;
    edge.source_file = escaped;
    compileDigest(project, state, extraction);
    expect(scanPortableEngramArtifacts(join(project, ".engram")).issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "ontology/relations.json", kind: "escaped_root_path" }),
    ]));
  });

  it("accepts shared registry paths when Git reports a symlinked worktree root", async () => {
    const project = join(copyFixture("portable-symlink"), "ordering");
    compileDigest(project, await runConfiguredDataprep(project));
    const alias = join(scratch, "worktree-alias");
    symlinkSync(gitRevParse(project, ["--show-toplevel"]), alias, "dir");
    const gitRoot = vi.spyOn(git, "safeGitRevParse").mockReturnValue(alias);
    try {
      expect(scanPortableEngramArtifacts(join(project, ".engram")).issues).toEqual([]);
    } finally {
      gitRoot.mockRestore();
    }
  });
});

function edit(root: string, file: string, transform: (text: string) => string) {
  const path = join(root, file);
  writeFileSync(path, transform(readFileSync(path, "utf8")));
}

function linkKeys(extraction: Extraction) {
  return extraction.edges.map(({ source, relation, target }) => `${source}/${relation}/${target}`).sort();
}

describe("description profile lists", () => {
  it("retains registry aliases and IDs when extracted nodes leave them empty", async () => {
    const state = await prepare("applications");
    const seed = state.registryExtraction.nodes.find(({ id }) => id === orderDesk)!;
    const node = { ...seed, aliases: [], registry_id: undefined, registry_record_id: undefined };
    const result = mergeSemanticArtifacts(null, { nodes: [node], edges: [] }, state);
    expect(result.nodes).toMatchObject([{
      id: orderDesk, aliases: ["order screen"], registry_id: "applications", registry_record_id: "APP-01",
    }]);
  });

  it("leaves the external catalogue row unowned", async () => {
    const state = await prepare("ordering");
    expect(state.registries.processes.find(({ id }) => id === "T-07")?.raw.described_by).toBe("");
  });

  it.each([
    ["ordering", "internal"],
    ["  ordering  ", "shop"],
  ])("scopes process links for ontology %j and catalogue %j", async (name, catalogue) => {
    const project = join(copyFixture("process-owner"), "ordering");
    edit(project, "engram.yaml", (text) => text.replace("name: ordering", `name: ${JSON.stringify(name)}`));
    edit(project, "../references/processes.csv", (text) => text.replace(",shop,", `,${catalogue},`));
    const state = await runConfiguredDataprep(project);
    expect(linkKeys(state.registryExtraction)).toEqual([
      "registry_processes_P_01/access/registry_business_objects_BO_01",
      "registry_processes_P_01/corresponds-to/registry_processes_T_07",
    ]);
  });

  it("remaps cached and fresh nodes and their links before capturing conflicting hosting values", async () => {
    const root = join(copyFixture("claims"), "applications");
    const stateDir = join(root, "state");
    await runConfiguredDataprep(root, { stateDir });
    const [desk] = extractionFor("applications").nodes;
    const link = extractionFor("applications").edges.find(({ relation }) => relation === "access")!;
    const cached = join(stateDir, "cached.json");
    const fresh = join(stateDir, "fresh.json");
    const out = join(stateDir, "semantic.json");
    const makeNode = (id: string, label: string, file: string, hosting: string) => ({
      ...desk, id, label, source_file: file, citations: [{ source_file: file }],
      registry_id: undefined, registry_record_id: undefined, attributes: { hosting },
    });
    const oldFile = "documents/applications.md";
    const newFile = "documents/review.md";
    writeFileSync(cached, JSON.stringify({ nodes: [makeNode("old_desk", "Order Desk", oldFile, "on-site")], edges: [] }));
    writeFileSync(fresh, JSON.stringify({
      nodes: [makeNode("new_desk", "ORDER SCREEN", newFile, "online")],
      edges: [{ ...link, source: "new_desk", source_file: newFile }],
    }));
    const cwd = process.cwd();
    const extract = join(stateDir, "extract.json");
    const ast = join(stateDir, "ast.json");
    writeFileSync(ast, JSON.stringify({ nodes: [], edges: [] }));
    process.chdir(root);
    try {
      await runRuntime(["node", "skill-runtime", "merge-semantic", "--cached", cached, "--new", fresh, "--out", out]);
      await runRuntime(["node", "skill-runtime", "merge-extraction", "--ast", ast, "--semantic", out, "--out", extract]);
    } finally {
      process.chdir(cwd);
    }
    const merged: Extraction = JSON.parse(readFileSync(out, "utf8"));
    expect(merged.nodes).toEqual([expect.objectContaining({
      id: orderDesk, label: "Order Desk", status: "validated", attributes: { hosting: "on-site" },
      citations: expect.arrayContaining([{ source_file: oldFile }, { source_file: newFile }]),
    })]);
    expect(merged.edges[0]?.source).toBe(orderDesk);
    expect(readClaimDocuments(stateDir)).toMatchObject([
      { file: oldFile, nodes: [{ id: orderDesk, attributes: { hosting: "on-site" } }] },
      { file: newFile, nodes: [{ id: orderDesk, attributes: { hosting: "online" } }] },
    ]);
    const graph = buildFromJson(JSON.parse(readFileSync(extract, "utf8")));
    const edges = graph.edges(orderDesk, link.target);
    expect(edges).toHaveLength(1);
    expect(graph.getEdgeAttribute(edges[0]!, "evidence_observations")).toEqual(expect.arrayContaining([
      expect.objectContaining({ source_file: newFile }),
      expect.objectContaining({ derivation_method: "registry", source_location: "row 2" }),
    ]));
  });

  it("uses explicit record ids and leaves a name shared across catalogues unresolved", async () => {
    const state = await prepare("ordering");
    const [shop, trade] = state.registryExtraction.nodes.filter(({ node_type }) => node_type === "Process");
    shop!.aliases = trade!.aliases = ["Counter Process"];
    const nodes = [
      { ...shop!, id: "ambiguous", label: "counter process", registry_record_id: undefined, aliases: [] },
      { ...shop!, id: "shop", label: "counter process" },
      { ...trade!, id: "trade", label: "counter process" },
    ];
    const result = mergeSemanticArtifacts(null, { nodes, edges: [] }, { registryExtraction: state.registryExtraction });
    expect(result.nodes.map(({ id }) => id)).toEqual(["ambiguous", shop!.id, trade!.id]);
    expect(nodes.map(({ id }) => id)).toEqual(["ambiguous", "shop", "trade"]);
  });

  it("scopes shared access and corresponds-to tables to the owning process folder", async () => {
    const root = copyFixture("process-links");
    cpSync(join(root, "ordering"), join(root, "delivery"), { recursive: true });
    edit(root, "delivery/engram.yaml", (text) => text.replace("name: ordering", "name: delivery"));
    edit(root, "references/processes.csv", (text) => text + "P-02,Delivery,deliver,delivery,shop,T-07\nT-08,Trade Return,return,delivery,trade,T-07\n");
    edit(root, "references/process-objects.csv", (text) => text + "P-02,BO-02\nT-07,BO-02\n");
    for (const [folder, process, object] of [["ordering", "P_01", "BO_01"], ["delivery", "P_02", "BO_02"]] as const) {
      rmSync(join(root, folder, "documents/ordering.md"));
      const state = await runConfiguredDataprep(join(root, folder));
      const extraction = state.registryExtraction;
      const from = `registry_processes_${process}`;
      expect(linkKeys(extraction)).toEqual([
        `${from}/access/registry_business_objects_${object}`,
        `${from}/corresponds-to/registry_processes_T_07`,
      ]);
      const link = extraction.edges.find(({ relation }) => relation === "corresponds-to");
      expect(link).toMatchObject({
        confidence: "EXTRACTED", derivation_method: "registry",
        citations: [{ source_file: join(root, "references/processes.csv"), paragraph_id: folder === "ordering" ? "row 2" : "row 4" }],
      });
      expect(link).not.toHaveProperty("status");
      expect(check(extraction, state).issues.filter(({ severity }) => severity === "error")).toEqual([]);
      expect(extraction.nodes).toHaveLength(Object.values(state.registries).flat().length);
    }
  });

  it("adds a parent-to-child composition and changes graph topology when a list gains a row", async () => {
    const root = copyFixture("hierarchy-links");
    const first = await runConfiguredDataprep(join(root, "data"));
    expect(linkKeys(first.registryExtraction)).toEqual([
      "registry_business_objects_BO_01/composition/registry_business_objects_BO_02",
    ]);
    edit(root, "references/business-objects.csv", (text) => text + "BO-03,Order Header,header,data,BO-01\n");
    const second = await runConfiguredDataprep(join(root, "data"));
    expect(second.profile.profile_hash).toBe(first.profile.profile_hash);
    const project = join(root, "data");
    const before = compileDigest(project, first);
    const after = compileDigest(project, second);
    expect(after.graph_hash).not.toBe(before.graph_hash);
    expect(after.profile_hash).toBe(before.profile_hash);
  });

  it("merges cyclic references independently of folder order", async () => {
    const root = copyFixture("cyclic-links");
    edit(root, "data/ontology.yaml", (text) => text
      .replace("node_types:\n", "node_types:\n  application-component: {definition: Application reference., registry: applications}\n  Process: {definition: Process reference., registry: processes}\n")
      .replace("relation_types:\n", "relation_types:\n  serves: {source_types: [data-object], target_types: [application-component]}\n  used-by: {source_types: [business-object], target_types: [Process]}\n")
      .replace("registries:\n", "registries:\n  applications: {source: applications, id_column: id, label_column: name, alias_columns: [alias], node_type: application-component}\n  processes: {source: processes, id_column: id, label_column: name, alias_columns: [alias], partition_column: catalogue, node_type: Process}\n"));
    edit(root, "data/engram.yaml", (text) => text.replace("dataprep:", `    - ../references/applications.csv
    - ../references/processes.csv
    - ../references/application-objects.csv
    - ../references/process-objects.csv
  links:
    - {source: application-objects, relation: serves, from: {registry: data-objects, column: object_id}, to: {registry: applications, column: application_id}}
    - {source: process-objects, relation: used-by, from: {registry: business-objects, column: object_id}, to: {registry: processes, column: process_id}}
dataprep:`));
    async function build(order: string[], rename = false) {
      const inputs: string[] = [];
      for (const [index, folder] of order.entries()) {
        const state = await runConfiguredDataprep(join(root, folder));
        const path = join(root, rename ? `${index}-${folder}.json` : `${folder}.json`);
        const extraction = state.registryExtraction;
        const desk = extraction.nodes.find(({ id }) => id === orderDesk)!;
        desk.source_file = `documents/${folder}.md`;
        desk.citations = [{ source_file: desk.source_file }];
        desk.attributes = { hosting: folder === "applications" ? "on-site" : "online" };
        writeFileSync(path, JSON.stringify(serializeGraph(buildFromJson(extraction, { directed: true }))));
        inputs.push(path);
      }
      return mergeGraphsFromFiles({ inputs, out: join(root, "merged.json"), runner: () => "" });
    }
    const order = ["applications", "data", "ordering"];
    const { graph, out } = await build(order);
    const forward = graph.mapEdges((_key, { relation }, source, target) => `${source}/${relation}/${target}`);
    const serialized = readFileSync(out, "utf8");
    expect(forward).toContain(`${orderDesk}/access/registry_data_objects_DO_01`);
    expect(forward).toContain(`registry_data_objects_DO_01/serves/${orderDesk}`);
    expect(forward).toContain("registry_processes_P_01/access/registry_business_objects_BO_01");
    expect(forward).toContain("registry_business_objects_BO_01/used-by/registry_processes_P_01");
    expect(graph.getNodeAttributes(orderDesk)).toMatchObject({
      source_file: "documents/applications.md",
      citations: [{ source_file: "documents/applications.md" }],
      profile_id: "bakery.applications",
      attributes: { hosting: "on-site" },
    });
    await build([...order].reverse(), true);
    expect(readFileSync(out, "utf8")).toBe(serialized);
  });

  it("uses caller order for legacy graph overrides even when filenames sort the other way", () => {
    const inputs = ["z-base", "a-override"].map((name) => {
      const path = join(scratch, `${name}.json`);
      const extraction = extractionFor("applications");
      extraction.nodes.find(({ id }) => id === orderDesk)!.label = name;
      writeFileSync(path, JSON.stringify(serializeGraph(buildFromJson(extraction))));
      return path;
    });
    const { graph } = mergeGraphsFromFiles({ inputs, out: join(scratch, "legacy-merged.json") });
    expect(graph.getNodeAttribute(orderDesk, "label")).toBe("a-override");
  });
});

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
    relation.description = "Provides a service.";
    const after = normalizeOntologyProfile(profile);
    expect(after.relation_types.realization.description).toBe("Provides a service.");
    if (v1) expect(after.profile_hash).not.toBe(before.profile_hash);
    else expect(after.profile_hash).toBe(before.profile_hash);
    relation.attributes = { ...relation.attributes, observed: { kind: "timestamp" } };
    expect(normalizeOntologyProfile(profile).profile_hash).not.toBe(after.profile_hash);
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
