import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { checkDocument, checkVolumeFile } from "../src/long-document/checker.js";
import { registerDocumentCommands } from "../src/long-document/cli.js";

const directory = resolve("tests/fixtures/long-document");
const read = (name: string) => JSON.parse(readFileSync(resolve(directory, name), "utf8"));

function withVolumeFiles<T>(check: (folder: string) => T): T {
  const folder = mkdtempSync(resolve("tests", ".long-document-"));
  try {
    return check(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function writeJson(folder: string, name: string, data: unknown): string {
  const file = resolve(folder, name);
  writeFileSync(file, JSON.stringify(data));
  return file;
}

function fixture() {
  return {
    volume: read("volume.json"),
    parts: [read("chapter.json")],
    sources: read("sources.json"),
    originals: new Map([["previous.txt", [read("original.jsonl")]]]),
  };
}

function fixtureWithOptions(count: number) {
  const input = fixture();
  const point = input.parts[0].points[0];
  point.options = [point.options[0], ...Array.from({ length: count - 1 }, (_, index) => ({
    id: `bk-crate-${index}`,
    libelle: `Crate size ${index + 1}`,
    consequence: `Carry ${index + 1} trays per crate.`,
  }))];
  return input;
}

describe("document-long/0.1.0", () => {
  it("accepts the numbered format with an author-defined document version", () => {
    const input = fixture();
    input.volume.format = "document-long/0.1.0";
    input.volume.version = "Bakery winter edition";
    expect(checkDocument(input).errors).toEqual([]);
  });

  it("refuses the old format in a supplied related manifest", () => {
    withVolumeFiles((folder) => {
      const related = writeJson(folder, "related.json", { ...fixture().volume, id: "mix-f87", format: "document-long/1" });
      expect(checkVolumeFile(resolve(directory, "volume.json"), [related]).errors).toEqual([
        { id: "mix-f87", code: "schema", message: 'format: Expected "document-long/0.1.0". Set the manifest\'s "format" field to "document-long/0.1.0" and rerun document check.' },
      ]);
    });
  });

  it("checks a volume on disk and lists titles outside all paths", () => {
    expect(checkVolumeFile(resolve(directory, "volume.json"))).toEqual({
      errors: [],
      uncoveredSections: ["bk-u1"],
      inheritedTraces: 2,
      crossReferences: 1,
      unresolvedReferences: [{
        id: "bk-k4", code: "ref.unresolved", message: "Target mix-f87/mix-y03 could not be checked because its volume was not supplied",
      }],
      legacyOptionsWithoutIds: 0,
    });
  });

  it.each([
    ["wrong-volume", "volume", "volume.title-id", "bk-bakery-delivery-manual"],
    ["wrong-id", "part", "id.form", "bk-x8~origin"],
    ["wrong-path", "volume", "path.target", "bk-h9"],
    ["wrong-table", "part", "table.derived-key", "bk-y7"],
    ["wrong-figure-size", "part", "figure.size", "bk-q7"],
    ["wrong-figure-grande", "part", "figure.new-grande", "bk-q7"],
    ["wrong-reference", "part", "ref.words", "bk-x8"],
    ["wrong-text", "part", "text.markup", "bk-x8"],
    ["wrong-trace", "part", "trace.locator", "bk-x8"],
    ["wrong-point", "part", "point.recommendation", "bk-k4"],
    ["wrong-reader", "part", "reader.source", "bk-x8"],
  ])("refuses %s and identifies the object", (name, scope, code, id) => {
    const input = fixture();
    const wrong = read(name + ".json");
    if (scope === "volume") input.volume = wrong;
    else input.parts[0] = wrong;
    expect(checkDocument(input).errors).toContainEqual(expect.objectContaining({ code, id }));
  });

  it("refuses repeating and nesting steps within a path", () => {
    const input = fixture();
    input.volume.parcours[0].etapes = ["bk-a4", "bk-j5", "bk-j5"];
    expect(checkDocument(input).errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "path.overlap", id: "bk-h9" }),
      expect.objectContaining({ code: "path.duplicate", id: "bk-h9" }),
    ]));
  });

  it("accepts a legacy recommendation and reports old choices without ids", () => {
    const input = fixture();
    const point = input.parts[0].points[0];
    delete point.options;
    point.consequences = [{ id: "bk-c3", si: "Deep crate", alors: "Carry larger orders." }];
    expect(checkDocument(input).errors).toEqual([]);
    delete point.consequences[0].id;
    delete point.recommandee;
    expect(checkDocument(input)).toMatchObject({ errors: [], legacyOptionsWithoutIds: 1 });
  });

  it.each([
    ["texte", 200],
    ["options[0].libelle", 300],
    ["options[0].consequence", 2000],
    ["pourquoi", 2000],
    ["hypothese", 2000],
  ])("accepts %s at %i code points and refuses one more", (path, limit) => {
    const input = fixture();
    const point = input.parts[0].points[0];
    delete point.renvois;
    const optionField = path.split(".")[1];
    const record = optionField ? point.options[0] : point;
    const field = optionField ?? path;
    record[field] = "🍞".repeat(limit - 2) + "e\u0301";
    expect(checkDocument(input).errors).toEqual([]);

    record[field] += "🍞";
    expect(checkDocument(input).errors).toEqual([
      { id: "bk-k4", code: "point.text-length", message: `${path} has ${limit + 1} code points (maximum ${limit})` },
    ]);
  });

  it.each([2, 12])("accepts a question with %i options", (count) => {
    expect(checkDocument(fixtureWithOptions(count)).errors).toEqual([]);
  });

  it.each([[1, "minimum", 2], [13, "maximum", 12]])("refuses a question with %i options", (count, bound, limit) => {
    expect(checkDocument(fixtureWithOptions(count)).errors).toEqual([
      { id: "bk-k4", code: "point.option-count", message: `options count is ${count} (${bound} ${limit})` },
    ]);
  });

  it("checks recommendation membership and cross-volume targets on questions", () => {
    const input = fixture();
    const point = input.parts[0].points[0];
    point.recommandee = "bk-x8";
    expect(checkDocument({
      ...input, otherVolumes: new Map([["mix-f87", { ids: new Set(["mix-p88"]) }]]),
    }).errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "point.recommendation", id: "bk-k4" }),
      expect.objectContaining({ code: "ref.target", id: "bk-k4" }),
    ]));
  });

  it("registers document check and reports uncovered sections", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const previousExitCode = process.exitCode;
    try {
      process.exitCode = undefined;
      const program = new Command();
      registerDocumentCommands(program);
      await program.parseAsync(["document", "check", resolve(directory, "volume.json")], { from: "user" });
      expect(log.mock.calls.flat().join("\n")).toContain("bk-u1");
      expect(log.mock.calls).toEqual([
        ["Sections outside all reading paths: bk-u1"],
        ["Inherited trace entries: 2. Cross-references: 1."],
        ["Legacy choices without IDs: 0."],
        ["Document check: 0 error(s)."],
      ]);
      expect(error.mock.calls).toEqual([
        ["bk-k4 [ref.unresolved] Target mix-f87/mix-y03 could not be checked because its volume was not supplied"],
      ]);
      expect(process.exitCode).toBe(0);
    } finally {
      process.exitCode = previousExitCode;
      log.mockRestore();
      error.mockRestore();
    }
  });

  it("returns a failure status from the command for an invalid path", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const previousExitCode = process.exitCode;
    try {
      const program = new Command();
      registerDocumentCommands(program);
      await program.parseAsync(["document", "check", resolve(directory, "wrong-path.json")], { from: "user" });
      expect(process.exitCode).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("bk-h9 [path.target]"));
    } finally {
      process.exitCode = previousExitCode;
      log.mockRestore();
      error.mockRestore();
    }
  });
});

describe("document review regressions", () => {
  it("reports off-folder block references and references to omitted parts of an extract", () => {
    const input = fixture();
    const [part] = input.parts;
    part.corps[2].renvois = [{ mots: "loaves", volume: "mix-f87", vers: "mix-y03" }];
    part.points[0].renvois[0] = { mots: "crate", volume: input.volume.id, vers: "bk-missing" };
    expect(checkDocument(input)).toMatchObject({
      errors: [],
      crossReferences: 2,
      unresolvedReferences: [
        { id: "bk-x8", code: "ref.unresolved", message: expect.stringContaining("mix-f87/mix-y03") },
        { id: "bk-k4", code: "ref.unresolved", message: expect.stringContaining("bk-z80/bk-missing") },
      ],
    });
  });

  it.each(["url", "lu_le"])("requires %s on public sources", (field) => {
    const input = fixture();
    const source = { id: "public-guide", genre: "public", titre: "Crate guide", diffusion: "public",
      url: "https://example.org/crates", lu_le: "2026-01-01" };
    input.sources.sources.push(source);
    expect(checkDocument(input).errors).toEqual([]);
    Reflect.deleteProperty(source, field);
    expect(checkDocument(input).errors).toEqual([
      { id: "public-guide", code: "source.public-metadata", message: expect.stringContaining(field) },
    ]);
  });

  it.each(["\u00A0", "\u202F", "\u2009"])("rejects body text containing a nonordinary space (%j)", (space) => {
    const input = fixture();
    input.parts[0].corps[3].lignes[0].cellules.m8 = `Early${space}round`;
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "bk-w6", code: "text.space" }),
    ]);
  });

  it("rejects the generated label in the figure caption", () => {
    const input = fixture();
    const figure = input.parts[0].corps[4];
    figure.legende = "Figure 1.1 – Loading sequence";
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "bk-q7", code: "figure.caption-label" }),
    ]);
  });

  it("reports each JSON load failure once and uses single-token diagnostic codes", () => {
    withVolumeFiles((folder) => {
      const file = resolve(folder, "volume.json");
      const input = fixture();
      const expectCode = (code: string, otherFiles: string[] = []) => {
        expect(checkVolumeFile(file, otherFiles).errors.map((error) => error.code)).toEqual([code]);
      };
      expectCode("file.volume");
      writeJson(folder, "volume.json", input.volume);
      writeJson(folder, "sources.json", input.sources);
      writeFileSync(resolve(folder, "original.jsonl"), JSON.stringify(read("original.jsonl")));
      expectCode("file.part");
      writeJson(folder, "chapter.json", input.parts[0]);
      expectCode("file.other-volume", [resolve(folder, "missing.json")]);
      writeFileSync(resolve(folder, "valeurs.json"), "{");
      expectCode("file.values");
      rmSync(resolve(folder, "valeurs.json"));
      rmSync(resolve(folder, "sources.json"));
      expectCode("file.sources");
    });
  });

  it("checks the title of a table only once", () => {
    const input = fixture();
    input.parts[0].corps[3].titre = "**Delivery rounds**";
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "bk-y7", code: "text.markup" }),
    ]);
  });

  it.each(["bk-k4", "bk-c3", "bk-l2"])("uses the question's enclosing numbers for %s", (vers) => {
    const input = fixture();
    const paragraph = input.parts[0].corps[2];
    paragraph.texte = "See the choices in section 1.1.1.";
    const trace = input.parts[0].trace[3];
    trace.etat = "adapté";
    trace.raison = "Direct readers to the choices.";
    paragraph.renvois = [{ mots: "section 1.1.1", vers }];
    expect(checkDocument(input).errors).toEqual([]);
    paragraph.texte = "See the choices in section 1.2.";
    paragraph.renvois[0].mots = "section 1.2";
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "bk-x8", code: "ref.number" }),
    ]);
  });

  it("detects a declared volume ID collision without loading that volume", () => {
    const input = fixture();
    input.volume.autresVolumes[0].id = "bk-k4";
    delete input.parts[0].points[0].renvois;
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "bk-k4", code: "id.duplicate" }),
    ]);
  });

  it("checks other volumes' reading path and retired IDs for collisions", () => {
    withVolumeFiles((folder) => {
      const input = fixture();
      const file = writeJson(folder, "volume.json", input.volume);
      writeJson(folder, "chapter.json", input.parts[0]);
      writeJson(folder, "sources.json", input.sources);
      writeFileSync(resolve(folder, "original.jsonl"), JSON.stringify(read("original.jsonl")));
      const related = resolve(folder, "related");
      mkdirSync(related);
      const other = writeJson(related, "volume.json", {
        ...input.volume, id: "mix-f87", prefixe: "mix-", autresVolumes: [],
        parties: [{ id: "mix-y03", fichier: "part.json" }],
        parcours: [{ id: "bk-h9", titre: "Mixing", etapes: ["mix-y03"] }],
      });
      writeJson(related, "part.json", {
        ...input.parts[0], id: "mix-y03", corps: [], points: [],
        trace: [{ bloc: "bk-c3", etat: "retiré", raison: "Removed.", dernierTexte: "Old mixer." }],
      });
      expect(checkVolumeFile(file, [other])).toMatchObject({
        errors: [
          expect.objectContaining({ id: "bk-h9", code: "id.duplicate" }),
          expect.objectContaining({ id: "bk-c3", code: "id.duplicate" }),
        ],
        unresolvedReferences: [],
      });
    });
  });

  it("rejects duplicate IDs in valeurs.json", () => {
    const value = { id: "crate-count", nom: "Crates", texte: "Four crates", valeur: 4, unite: "", sources: [] };
    expect(checkDocument({ ...fixture(), values: { valeurs: [value, value] } }).errors).toEqual([
      expect.objectContaining({ id: "crate-count", code: "value.duplicate" }),
    ]);
  });

  it.each(["bk-x8", "bk-old"])("reports a retired ID collision once for %s", (bloc) => {
    const input = fixture();
    const trace = { bloc, etat: "retiré", raison: "Removed.", dernierTexte: "Old packing step." };
    input.parts[0].trace.push(trace);
    if (bloc === "bk-old") input.parts[0].trace.push(trace);
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: bloc, code: "id.retired" }),
    ]);
  });

  it("requires a quotation when a retired entry has only blank last text", () => {
    const input = fixture();
    input.parts[0].trace.push({ bloc: "bk-old", etat: "retiré", raison: "Removed.", dernierTexte: "   " });
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "bk-old", code: "trace.origin" }),
    ]);
  });

  it.each(["", "  "])("rejects a blank figure link label (%j)", (mot) => {
    const input = fixture();
    const figure = input.parts[0].corps[4];
    figure.boites.push({ ...figure.boites[0], id: "bk-w4", colonne: 1 });
    figure.liens.push({ id: "bk-e1", de: "bk-v9", vers: "bk-w4", mot, relation: "flow", pointe: true });
    expect(checkDocument(input).errors).toContainEqual(expect.objectContaining({ id: "bk-e1", code: "schema" }));
  });

  it("accepts repeated single-manifest flags before the positional manifest", async () => {
    const program = new Command().exitOverride();
    registerDocumentCommands(program);
    const check = program.commands[0].commands[0].exitOverride();
    const action = vi.fn();
    check.action(action);
    await program.parseAsync([
      "document", "check", "--other-volume", "mixing.json", "--other-volume", "packing.json", "dispatch.json",
    ], { from: "user" });
    expect(action).toHaveBeenCalledWith("dispatch.json", { otherVolume: ["mixing.json", "packing.json"] }, check);
  });

  const spec = readFileSync(resolve("spec/SPEC_LONG_DOCUMENT_FORMAT.md"), "utf8");

  it("documents the exact French coverage exemptions", () => {
    expect(spec).toMatch(/exempt.*`trait`.*`en-tête de page`.*`pied de page`.*`table des matières`/);
  });

  it("documents the CLI exit codes and streams", () => {
    expect(spec).toContain("`<id> [<code>] <message>`");
    expect(spec).toMatch(/stderr.*stdout/s);
    expect(spec).toMatch(/exits with `0`.*`1`/);
  });

  it("documents the scope of the title-derived ID check and the author rules", () => {
    expect(spec).toContain("obvious title-derived volume IDs");
    expect(spec).toMatch(/Author rules.*column key.*overview.*measurement conditions/s);
  });
});

describe("document data boundaries", () => {
  it("checks figure provenance and accepts a kept oversized figure with a numbered source caption", () => {
    const input = fixture();
    const [part] = input.parts;
    const figure = part.corps[4];
    figure.grande = true;
    figure.boites[0].colonne = 4;
    const caption = { id: "old-cap", page: 2, section: "Loading", genre: "légende", mots: "Figure 1.1 – Loading sequence" };
    const card = { ...caption, id: "old-card", mots: "Load trays" };
    input.originals.get("previous.txt")!.push(caption, card);
    const citation = (source: typeof caption) => ({
      source_file: "previous.txt", page: source.page, section: source.section, paragraph_id: source.id, quote: source.mots,
    });
    const trace = part.trace.find(({ bloc }: { bloc: string }) => bloc === figure.id);
    Object.assign(trace, { etat: "gardé", origine: [citation(caption)] });
    part.trace.push({ bloc: "bk-v9", etat: "gardé", origine: [citation(card)] });
    expect(checkDocument(input).errors).toEqual([]);
    trace.etat = "remplacé";
    expect(checkDocument(input).errors).toContainEqual(expect.objectContaining({ id: "bk-q7", code: "figure.new-grande" }));
  });

  it("rejects gaps in quote coverage and verifies UTF-16 quote spans", () => {
    const input = fixture();
    const [part] = input.parts;
    part.trace[3].origine[0].quote = "Cool the loaves";
    part.trace[3].origine[0].quoteSpan = [0, 15];
    part.corps[2].texte = "Cool the loaves";
    expect(checkDocument(input).errors).toEqual([
      expect.objectContaining({ id: "packing-a", code: "trace.coverage" }),
    ]);
    part.trace[3].origine.push({
      ...part.trace[3].origine[0], quote: " before packing.", quoteSpan: [15, 31],
    });
    part.corps[2].texte = "Cool the loaves before packing.";
    expect(checkDocument(input).errors).toEqual([]);
  });

  it("rejects a live ID declared retired and rejects body diffusion", () => {
    const input = fixture();
    const [part] = input.parts;
    part.trace.push({ bloc: "bk-x8", etat: "retiré", raison: "Removed.", dernierTexte: "Cool the loaves." });
    expect(checkDocument(input).errors).toContainEqual(expect.objectContaining({ id: "bk-x8", code: "id.retired" }));
    part.corps[0].diffusion = "interne";
    expect(checkDocument(input).errors).toContainEqual(expect.objectContaining({ id: "bk-j5", code: "schema" }));
  });

  it("refuses frame or link errors and associates them with the relevant figure objects", () => {
    const input = fixture();
    const figure = input.parts[0].corps[4];
    figure.boites.push({ ...figure.boites[0], id: "bk-f2", forme: "cadre" });
    figure.liens.push({ id: "bk-e1", de: "bk-f2", vers: "bk-s0", mot: null, relation: "flow", pointe: true });
    expect(checkDocument(input).errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "bk-f2", code: "figure.frame" }),
      expect.objectContaining({ id: "bk-e1", code: "figure.endpoint" }),
    ]));
  });

  it("checks cross-reference numbers when the related volume is available", () => {
    const input = fixture();
    const point = input.parts[0].points[0];
    point.texte = "Use the crate from section 3.1?";
    point.renvois[0].mots = "section 3.1";
    const related = {
      ids: new Set(["mix-y03"]),
      numberLabels: new Map([["mix-y03", new Set(["2.1"])]]),
    };
    const otherVolumes = new Map([["mix-f87", related]]);
    expect(checkDocument({ ...input, otherVolumes }).errors).toContainEqual(
      expect.objectContaining({ id: "bk-k4", code: "ref.number" }),
    );
    related.numberLabels.set("mix-y03", new Set(["3.1"]));
    expect(checkDocument({ ...input, otherVolumes }).errors).toEqual([]);
  });

  it("rejects duplicate row names and a relative link without its target", () => {
    const input = fixture();
    const [part] = input.parts;
    const table = part.corps[3];
    table.lignes.push({ ...table.lignes[0], id: "bk-t9" });
    part.corps[2].texte = "Cool the loaves and consult the next table.";
    expect(checkDocument(input).errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "bk-t9", code: "table.row-name" }),
      expect.objectContaining({ id: "bk-x8", code: "ref.relative" }),
    ]));
  });
});
