import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parse, stringify } from "yaml";

import { main } from "../src/cli.js";
import { prepareSemanticDetection } from "../src/semantic-prepare.js";

vi.mock(import("../src/semantic-prepare.js"), async (load) => ({
  ...(await load()),
  prepareSemanticDetection: vi.fn(async (detection) => ({
    detection, transcriptPaths: [], pdfArtifacts: [], prompt: "",
  })),
}));

const fixture = resolve("tests/fixtures/description-demo");
let scratch: string;
let root: string;

beforeEach(() => {
  mkdirSync(".tmp", { recursive: true });
  scratch = mkdtempSync(resolve(".tmp/description-preflight-"));
  cpSync(fixture, scratch, { recursive: true });
  root = join(scratch, "ordering");
  writeFileSync(join(root, "documents", "sample.pdf"), "%PDF-1.4\n");
  vi.mocked(prepareSemanticDetection).mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(scratch, { recursive: true, force: true });
});

type Command = "validate" | "dataprep";

async function run(command: Command, project = root) {
  const args = command === "validate" ? ["--root", project] : [project, "--out-dir", join(project, "state")];
  const argv = process.argv;
  process.argv = ["node", "engram", "profile", command, ...args];
  try {
    await main();
  } finally {
    process.argv = argv;
  }
}

function change(path: string, transform: (text: string) => string) {
  writeFileSync(path, transform(readFileSync(path, "utf8")));
}

const invalid = [
  ["a deleted registry", (project: string) => rmSync(join(project, "../references/applications.csv")), /inputs\.registries.*applications\.csv/s],
  ["a deleted corpus folder", (project: string) => rmSync(join(project, "documents"), { recursive: true }), /inputs\.corpus.*documents/s],
  ["a wrong alias column", (project: string) => change(join(project, "ontology.yaml"), (text) => text.replace("alias_columns: [alias]", "alias_columns: [aka]")), /registries\.processes\.alias_columns.*aka/s],
  ["a wrong partition column", (project: string) => change(join(project, "ontology.yaml"), (text) => text.replace("partition_column: catalogue", "partition_column: catalog")), /registries\.processes\.partition_column.*catalog/s],
  ["an unknown dataprep key", (project: string) => change(join(project, "engram.yaml"), (text) => text.replace("pdf_ocr:", "pdf_orc:")), /dataprep\.pdf_orc/],
  ["an undeclared link relation", (project: string) => change(join(project, "engram.yaml"), (text) => text.replace("relation: access", "relation: unknown-relation")), /inputs\.links\[0\]\.relation.*unknown-relation/s],
  ["a link to an unknown record", (project: string) => change(join(project, "../references/process-objects.csv"), (text) => text.replace("BO-01", "BO-99")), /process-objects\.csv.*row 2.*BO-99/s],
  ["a link with a disallowed endpoint type", (project: string) => change(join(project, "engram.yaml"), (text) => text.replace("relation: access", "relation: uses-application")), /process-objects\.csv.*row 2.*uses-application/s],
  ["colliding seed ids", (project: string) => change(join(project, "../references/applications.csv"), (text) => text + "APP.01,Other Desk,other screen,applications\n"), /APP-01.*APP\.01.*registry_applications_APP_01/s],
  ["an unknown node key", (project: string) => change(join(project, "ontology.yaml"), (text) => text.replace("  Process:\n", "  Process:\n    atributes: {}\n")), /node_types\.Process\.atributes/],
  ["an unknown inputs key", (project: string) => change(join(project, "engram.yaml"), (text) => text.replace("  corpus: [documents]", "  corpora: [documents]")), /inputs\.corpora/],
  ["a deleted link table", (project: string) => rmSync(join(project, "../references/process-objects.csv")), /process-objects\.csv/],
  ["a missing link column", (project: string) => change(join(project, "../references/process-objects.csv"), (text) => text.replace("object_id", "wrong_id")), /inputs\.links\[0\]\.to\.column.*object_id/s],
  ["an undeclared link table", (project: string) => change(join(project, "engram.yaml"), (text) => text.replace("source: process-objects", "source: unknown-table")), /inputs\.links\[0\]\.source.*unknown-table/s],
] as const;

describe.each(["validate", "dataprep"] as const)("profile %s preflight", (command) => {
  it("accepts existing project quality targets with a versioned profile", async () => {
    change(join(root, "engram.yaml"), (text) => text + "quality:\n  targets:\n    bakery:\n      bundle_path: dist/bakery\n");
    await expect(run(command)).resolves.toBeUndefined();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each(invalid)("stops on %s before preparing any PDF", async (_label, mutate, diagnostic) => {
    mutate(root);
    const failure = await run(command).then(() => undefined, (error: unknown) => error);
    expect(prepareSemanticDetection).not.toHaveBeenCalled();
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(diagnostic);
  });

  it("stops on a hierarchy column that is absent from the registry header", async () => {
    const project = join(scratch, "data");
    change(join(project, "ontology.yaml"), (text) => text.replace("parent_column: parent_id", "parent_column: parent"));
    await expect(run(command, project)).rejects.toThrow(/hierarchies\.object-parts\.parent_column.*parent/s);
    expect(prepareSemanticDetection).not.toHaveBeenCalled();
  });

  it("checks named columns even when a CSV contains only headers", async () => {
    writeFileSync(join(scratch, "references", "applications.csv"), "id,name,described_by\n");
    await expect(run(command)).rejects.toThrow(/registries\.applications\.alias_columns.*alias/s);
    expect(prepareSemanticDetection).not.toHaveBeenCalled();
  });

  it("warns about an unused citation minimum and accepts all bakery profiles", async () => {
    change(join(root, "engram.yaml"), (text) => text.replace("pdf_ocr: dry-run", "pdf_ocr: dry-run, citation_minimum: file"));
    for (const folder of ["ordering", "applications", "premises", "organisation", "data"]) {
      await expect(run(command, join(scratch, folder))).resolves.toBeUndefined();
    }
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/dataprep\.citation_minimum.*citation_policy/));
    expect(prepareSemanticDetection).toHaveBeenCalledTimes(command === "dataprep" ? 5 : 0);
    if (command === "dataprep") {
      expect(vi.mocked(prepareSemanticDetection).mock.calls[0][0].files.paper).toContain(join(root, "documents", "sample.pdf"));
    }
  });

  it("warns about unknown keys in both files for a profile without metamodel_version", async () => {
    change(join(root, "ontology.yaml"), (text) => text.replace("metamodel_version: engram.metamodel/v1\n", "").replace("  Process:\n", "  Process:\n    atributes: {}\n"));
    change(join(root, "engram.yaml"), (text) => text.replace("  corpus: [documents]", "  corpus: [documents]\n  corpora: []"));
    await expect(run(command)).resolves.toBeUndefined();
    const warnings = vi.mocked(console.warn).mock.calls.flat().join("\n");
    expect(warnings).toContain("node_types.Process.atributes");
    expect(warnings).toContain("inputs.corpora");
  });

  const shippedProfiles = readdirSync(resolve("profiles"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith("/profile.yaml")).sort();
  it.each(shippedProfiles)("accepts the shipped ontology %s", async (file) => {
    const profile = resolve("profiles", file);
    const authored = parse(readFileSync(profile, "utf8"));
    const bindings = new Map<string, Set<string>>();
    for (const registry of Object.values(authored.registries ?? {}) as Array<{
      source: string; id_column: string; label_column: string; alias_columns?: string[]; partition_column?: string;
    }>) {
      const columns = bindings.get(registry.source) ?? new Set<string>();
      for (const column of [registry.id_column, registry.label_column, ...registry.alias_columns ?? [], registry.partition_column]) {
        if (column) columns.add(column);
      }
      bindings.set(registry.source, columns);
    }
    const registries = [...bindings].map(([source, columns]) => {
      const path = join(scratch, source + ".csv");
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, [...columns].join(",") + "\n");
      return relative(root, path);
    });
    writeFileSync(join(root, "engram.yaml"), stringify({
      version: 1, profile: { path: profile }, inputs: { corpus: ["documents"], registries },
      dataprep: { pdf_ocr: "off" },
    }));
    await expect(run(command)).resolves.toBeUndefined();
    expect(console.warn).not.toHaveBeenCalled();
  });
});
