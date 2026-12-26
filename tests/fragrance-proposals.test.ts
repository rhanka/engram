import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";

import { digestOfPreimage } from "../src/authoring/index.js";
import { checkFragranceProposalDirectory, printFragranceProposalDirectory } from "../src/fragrance/proposal-batch.js";
import { loadFragranceProposal, parseFragranceProposal } from "../src/fragrance/proposal.js";
import { fragranceProposalJsonSchema, proposalOperations } from "../src/fragrance/proposal-schema.js";

const profileRoot = fileURLToPath(new URL("../profiles/fragrance/0.1.0/", import.meta.url));
const valid = join(profileRoot, "fixtures/proposals/valid");
const invalid = join(profileRoot, "fixtures/proposals/invalid");

function fixture(op: keyof typeof proposalOperations) {
  return parse(readFileSync(join(valid, `${op}.proposal.yaml`), "utf8"));
}

const temporary: string[] = [];
function batch() {
  const path = mkdtempSync(join(tmpdir(), "fragrance-proposal-test-"));
  temporary.push(path);
  return {
    path,
    write(file: string, value: unknown) {
      writeFileSync(join(path, `${file}.proposal.yaml`), stringify(value));
    },
  };
}
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe("fragrance proposal contract", () => {
  it("publishes the executable closed schema as draft 2020-12 JSON Schema", () => {
    const published = JSON.parse(readFileSync(join(profileRoot, "schemas/proposal.schema.json"), "utf8"));
    expect(published).toEqual(fragranceProposalJsonSchema());
    expect(published.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(published.additionalProperties).toBe(false);
  });

  it.each(Object.keys(proposalOperations))("loads a positive and refuses a negative fixture for %s", (op) => {
    const name = `${op}.proposal.yaml`;
    const positive = loadFragranceProposal(join(valid, name));
    expect(positive.ok).toBe(true);
    if (positive.ok) expect(positive.proposal.changes[0]?.op).toBe(op);
    const negative = loadFragranceProposal(join(invalid, name));
    expect(negative.ok).toBe(false);
    if (!negative.ok) expect(negative.reasons.join(" ")).toContain("$.changes[0]");
  });

  it("checks all fixtures as batches and reports in filename order", () => {
    const output: string[] = [];
    const positive = printFragranceProposalDirectory(valid, {}, (line) => output.push(line));
    expect(positive.map(({ file }) => file)).toEqual(readdirSync(valid).sort());
    expect(positive.filter(({ ok }) => ok)).toHaveLength(13);
    expect(output.at(-1)).toBe("13/13 passed");
    const negative = checkFragranceProposalDirectory(invalid);
    expect(negative).toHaveLength(13);
    expect(negative.filter(({ ok }) => ok)).toEqual([]);
  });

  it.each([
    ["duplicate key", "title: first\ntitle: second\n", "DUPLICATE_KEY"],
    ["multiple documents", "---\na: 1\n---\na: 2\n", "exactly one"],
    ["explicit tag", "a: !!str hello", "tags are forbidden"],
    ["alias", "a: &anchor hello\nb: *anchor", "anchors and aliases"],
    ["merge", "a: {<<: {b: c}}", "merge keys"],
    ["non-string key", "1: value", "keys must be strings"],
    ["unsafe integer", "key: 9007199254740992", "unsafe YAML number"],
    ["non-finite number", "key: .inf", "unsafe YAML number"],
    ["old YAML version", "%YAML 1.1\n---\na: 1", "YAML 1.2"],
    ["excess depth", "[".repeat(33) + "0" + "]".repeat(33), "depth 32"],
    ["excess bytes", "é".repeat(131073), "256 KiB"],
  ])("rejects %s before checking the envelope", (_label, raw, expected) => {
    const result = parseFragranceProposal(raw);
    expect(result).toMatchObject({ ok: false, reasons: [expect.stringContaining(expected)] });
  });

  it("rejects invalid UTF-8 and unknown envelope fields", () => {
    expect(parseFragranceProposal(Buffer.from([0xc3, 0x28]))).toEqual({ ok: false, reasons: ["invalid UTF-8"] });
    expect(parseFragranceProposal(stringify({ ...fixture("withdrawFact"), externalFacts: [] }))).toMatchObject({
      ok: false, reasons: [expect.stringContaining("externalFacts")],
    });
  });

  it("computes the canonical proposal digest over content and preserves array order", () => {
    const proposal = fixture("addConcept");
    const a = parseFragranceProposal(stringify(proposal));
    const b = parseFragranceProposal(stringify(Object.fromEntries(Object.entries(proposal).reverse())));
    expect(a).toMatchObject({ ok: true, proposalDigest: digestOfPreimage(proposal) });
    expect(b).toEqual(a);
    proposal.changes.reverse();
    const reversed = parseFragranceProposal(stringify(proposal));
    expect(reversed).toMatchObject({ ok: true, proposalDigest: digestOfPreimage(proposal) });
    expect(reversed).not.toEqual(a);
  });
});

describe("fragrance proposal batch cross-references", () => {
  it("reports duplicate proposal IDs, term declarations and frozen base collisions", () => {
    const run = batch();
    const first = fixture("addConcept");
    first.changes = [first.changes[0]];
    run.write("first", first);
    run.write("second", first);
    run.write("base", { ...first, proposalId: "FR-P-9300", changes: [{ ...first.changes[0], termId: "Substance" }] });
    const [base, left, right] = checkFragranceProposalDirectory(run.path);
    expect(base?.reasons).toEqual([expect.stringContaining("redefines a base term")]);
    for (const duplicate of [left, right]) {
      expect(duplicate?.reasons).toEqual([
        expect.stringContaining("duplicate FR-P-"), expect.stringContaining("duplicate term declaration"),
      ]);
    }
  });

  it("resolves forward and base class references while refusing unresolved or wrong-kind targets", () => {
    const run = batch();
    run.write("01-relation", fixture("addRelationType"));
    run.write("02-value-set", fixture("addValueSet"));
    run.write("03-class-and-value", fixture("addConcept"));
    const relation = fixture("addRelationType");
    relation.proposalId = "FR-P-9301";
    relation.changes[0].termId = "anotherWorkshopRelation";
    relation.changes[0].fromTypes = ["GlazedSleeveFinish", "MissingClass"];
    run.write("04-wrong-kind", relation);
    const results = checkFragranceProposalDirectory(run.path);
    expect(results.slice(0, 3).every(({ ok }) => ok)).toBe(true);
    expect(results[3]?.reasons).toEqual([
      expect.stringContaining("GlazedSleeveFinish is value, expected class"),
      expect.stringContaining("MissingClass does not resolve to a class"),
    ]);
  });

  it("checks definition digests and refuses amendments without a published definition", () => {
    const run = batch();
    const vocabulary = fixture("addConcept");
    vocabulary.changes = [vocabulary.changes[0]];
    run.write("term", vocabulary);
    const amendment = fixture("amendDefinition");
    const other = { ...amendment, proposalId: "FR-P-9302" };
    run.write("valid-amendment", amendment);
    run.write("wrong-digest", { ...other, changes: [{ ...other.changes[0], previousDefinitionDigest: "f".repeat(64) }] });
    run.write("missing-definition", {
      ...other, proposalId: "FR-P-9303", changes: [{ ...other.changes[0], termId: "Substance" }],
    });
    const results = checkFragranceProposalDirectory(run.path);
    expect(results.map(({ ok }) => ok)).toEqual([false, true, true, false]);
    expect(results[0]?.reasons[0]).toContain("no published definition");
    expect(results[3]?.reasons[0]).toContain("canonical digest");
  });

  it("checks bounds, ordinal ranks and evidence pointers while ignoring nested batches", () => {
    const run = batch();
    const set = fixture("addValueSet");
    run.write("set", set);
    run.write("rank", fixture("addConcept"));
    const second = fixture("addConcept");
    second.proposalId = "FR-P-9304";
    second.changes = [{ ...second.changes[1], termId: "UnglazedSleeveFinish" }];
    run.write("rank-duplicate", second);
    const relation = fixture("addRelationType");
    relation.changes[0].incomingCardinality = { min: 2, max: 0 };
    run.write("bounds", relation);
    const fact = fixture("proposePublicFact");
    fact.changes[0].externalFacts[0].targetPath = "/value/length";
    run.write("pointer", fact);
    const nested = join(run.path, "proposals-b2-r2");
    mkdirSync(nested);
    writeFileSync(join(nested, "ignore.proposal.yaml"), "invalid");
    const results = checkFragranceProposalDirectory(run.path);
    expect(results.map(({ file }) => file)).toEqual(
      ["bounds", "pointer", "rank-duplicate", "rank", "set"].map((name) => `${name}.proposal.yaml`),
    );
    expect(results.map(({ reasons }) => reasons[0])).toEqual([
      expect.stringContaining("max must be greater than or equal to min"),
      expect.stringContaining("does not resolve within the operation payload"),
      expect.stringContaining("duplicate ordinal rank"),
      expect.stringContaining("duplicate ordinal rank"),
      undefined,
    ]);
  });

  it("checks an explicit snapshot pin", () => {
    const run = batch();
    const proposal = fixture("withdrawFact");
    run.write("withdrawal", proposal);
    expect(checkFragranceProposalDirectory(run.path, { baseRevision: proposal.baseRevision })[0]?.ok).toBe(true);
    expect(checkFragranceProposalDirectory(run.path, { baseRevision: "f".repeat(64) })[0]?.reasons).toEqual([
      "baseRevision: does not match the expected snapshot digest",
    ]);
  });
});
