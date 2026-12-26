import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
const fixtures = join(profileRoot, "fixtures/proposals");
const valid = join(fixtures, "valid");
const invalid = join(fixtures, "invalid");
const baseSnapshot = JSON.parse(readFileSync(join(fixtures, "base-snapshot.json"), "utf8"));
const options = { baseSnapshot };

const fixtureErrors = {
  addAttributeType: ".ownerTypes[0]: Invalid string",
  addConcept: 'Unrecognized key: "valueSetId"',
  addRelationType: 'Unrecognized key: "inclusive"',
  addScale: 'Unrecognized key: "level"',
  addValueSet: ".ordering: Invalid option",
  amendDefinition: ".previousDefinitionDigest: Invalid string",
  amendSourceRelease: '.sourceReleaseId.kind: Invalid input: expected "existing"',
  deprecateTerm: ".replacementTermIds[0]: Invalid string",
  proposeInference: 'Unrecognized key: "assertedComposition"',
  proposePublicFact: 'Unrecognized key: "allRecords"',
  proposeSourceRelease: 'Unrecognized key: "clearanceStatus"',
  proposeSupplementaryFact: '.graphId: Invalid input: expected "G3"',
  withdrawFact: ".graphId: Invalid option",
} satisfies Record<keyof typeof proposalOperations, string>;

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

  it.each(Object.entries(fixtureErrors))("loads a positive and refuses a negative fixture for %s", (op, reason) => {
    const name = `${op}.proposal.yaml`;
    const positive = loadFragranceProposal(join(valid, name));
    expect(positive.ok).toBe(true);
    if (positive.ok) expect(positive.proposal.changes[0]?.op).toBe(op);
    const negative = loadFragranceProposal(join(invalid, name));
    expect(negative.ok).toBe(false);
    if (!negative.ok) expect(negative.reasons.join(" ")).toContain(reason);
  });

  it("checks all fixtures as batches and reports in filename order", () => {
    const output: string[] = [];
    const positive = printFragranceProposalDirectory(valid, options, (line) => output.push(line));
    expect(positive.map(({ file }) => file)).toEqual(readdirSync(valid).sort());
    expect(positive.filter(({ ok }) => ok)).toHaveLength(13);
    expect(output.at(-1)).toBe("13/13 passed");
    expect(positive.every(({ notes }) => notes?.some((note) => note.includes("separate admission batches")))).toBe(true);
    const negative = checkFragranceProposalDirectory(invalid, options);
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
    const [base, left, right] = checkFragranceProposalDirectory(run.path, options);
    expect(base?.reasons).toEqual([expect.stringContaining("redefines a base term")]);
    for (const duplicate of [left, right]) {
      expect(duplicate?.reasons).toEqual([
        expect.stringContaining("duplicate FR-P-"), expect.stringContaining("duplicate term declaration"),
      ]);
    }
  });

  it("requires publication across proposals and checks kinds for published terms", () => {
    const run = batch();
    const vocabulary = fixture("addConcept");
    run.write("01-vocabulary", vocabulary);
    const relation = fixture("addRelationType");
    relation.changes[0].fromTypes = ["KettleSleeve", "BiscuitFinish"];
    run.write("02-relation", relation);
    expect(checkFragranceProposalDirectory(run.path, options)[1]?.reasons).toEqual([
      expect.stringContaining("KettleSleeve does not resolve to a class"),
      expect.stringContaining("BiscuitFinish is value, expected class"),
    ]);

    const published = { ...baseSnapshot, vocabulary: [...baseSnapshot.vocabulary, vocabulary.changes[0]] };
    relation.changes[0].fromTypes = ["KettleSleeve"];
    relation.baseRevision = digestOfPreimage(published);
    run.write("02-relation", relation);
    expect(checkFragranceProposalDirectory(run.path, { baseSnapshot: published })[1]?.ok).toBe(true);
  });

  it("allows earlier changes in a proposal and rejects forward references and cycles", () => {
    const run = batch();
    const vocabulary = fixture("addConcept");
    const relation = fixture("addRelationType");
    relation.changes[0].fromTypes = ["KettleSleeve"];
    const changes = [vocabulary.changes[0], relation.changes[0]];
    run.write("order", { ...relation, changes });
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.ok).toBe(true);
    run.write("order", { ...relation, changes: [...changes].reverse() });
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("KettleSleeve does not resolve to a class"),
    ]);

    const set = fixture("addValueSet").changes[0];
    const member = { ...vocabulary.changes[1], valueSetId: set.termId };
    run.write("order", { ...vocabulary, changes: [set, member] });
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.ok).toBe(true);
    run.write("order", { ...vocabulary, changes: [{ ...member, valueSetId: member.termId }] });
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("does not resolve to a valueSet"),
    ]);
  });

  it("checks definition digests only against published definitions", () => {
    const run = batch();
    const vocabulary = fixture("addConcept");
    const amendment = fixture("amendDefinition");
    run.write("amendment", amendment);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.ok).toBe(true);
    amendment.changes[0].previousDefinitionDigest = "f".repeat(64);
    run.write("amendment", amendment);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons[0]).toContain("canonical digest");
    amendment.changes[0].termId = vocabulary.changes[0].termId;
    amendment.changes[0].previousDefinitionDigest = digestOfPreimage(vocabulary.changes[0].definition);
    run.write("amendment", { ...amendment, changes: [vocabulary.changes[0], amendment.changes[0]] });
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons[0]).toContain("no published definition");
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
    const results = checkFragranceProposalDirectory(run.path, options);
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
    expect(() => checkFragranceProposalDirectory(run.path)).toThrow("expected baseRevision");
    expect(proposal.baseRevision).toBe(digestOfPreimage(baseSnapshot));
    expect(checkFragranceProposalDirectory(run.path, { baseRevision: proposal.baseRevision })[0]?.ok).toBe(true);
    expect(() => checkFragranceProposalDirectory(run.path, { baseSnapshot, baseRevision: "f".repeat(64) }))
      .toThrow("base snapshot does not match");
    expect(() => checkFragranceProposalDirectory(run.path, { baseSnapshot: { ...baseSnapshot, profileBundleDigest: "f".repeat(64) } }))
      .toThrow("different profile bundle");
    expect(checkFragranceProposalDirectory(run.path, { baseRevision: "f".repeat(64) })[0]?.reasons).toEqual([
      "baseRevision: does not match the expected snapshot digest",
    ]);
  });
});

describe("fragrance proposal operation checks", () => {
  it("checks metadata evidence against the operation", () => {
    const [result] = checkFragranceProposalDirectory(join(fixtures, "constraints/invalid"), options);
    expect(result?.reasons).toEqual(["changes[0].draft.metadataEvidence[0].targetPath: does not resolve within the operation"]);
    expect(result?.notes?.join()).toContain("require the ledger");
  });

  it("reports symlinked proposal files without following them", () => {
    const run = batch();
    symlinkSync(join(valid, "withdrawFact.proposal.yaml"), join(run.path, "link.proposal.yaml"));
    expect(checkFragranceProposalDirectory(run.path, options)).toEqual([
      { file: "link.proposal.yaml", ok: false, reasons: [expect.stringContaining("symbolic links are refused")] },
    ]);
  });

  it("requires a known field and validates native and governed property values", () => {
    const run = batch();
    const proposal = fixture("proposePublicFact");
    const fact = proposal.changes[0];
    const check = () => {
      run.write("property", proposal);
      return checkFragranceProposalDirectory(run.path, options)[0]?.reasons;
    };
    fact.predicate.field = "undeclaredField";
    expect(check()).toEqual(["changes[0].predicate.field: undeclaredField does not resolve to an attribute"]);
    fact.predicate.field = "id";
    expect(check()).toEqual([]);
    fact.value = {};
    expect(check()).toEqual(["changes[0].value: does not match the native attribute schema for id"]);
    fact.predicate.field = "workshopFinish";
    fact.value = "UnknownFinish";
    expect(check()).toEqual(["changes[0].value: does not match the scale for workshopFinish"]);
    fact.value = "BiscuitFinish";
    expect(check()).toEqual([]);
    const attribute = fixture("addAttributeType").changes[0];
    attribute.ownerTypes = [];
    proposal.changes.unshift(attribute);
    fact.predicate.field = attribute.termId;
    expect(check()).toEqual([]);
    proposal.changes.reverse();
    expect(check()).toEqual([expect.stringContaining("does not resolve to an attribute")]);
  });

  it("refuses a graphId on a public fact and accepts a GF supplementary relation", () => {
    const run = batch();
    const fact = fixture("proposePublicFact");
    fact.changes[0].graphId = "G1";
    expect(parseFragranceProposal(stringify(fact))).toMatchObject({
      ok: false, reasons: [expect.stringContaining('Unrecognized key: "graphId"')],
    });
    const supplementary = fixture("proposeSupplementaryFact");
    const change = supplementary.changes[0];
    change.graphId = "GF";
    change.assertionKind = "declared";
    const relation = fixture("addRelationType").changes[0];
    change.predicate = { kind: "relation", typeId: relation.termId };
    change.value = { kind: "existing", entityId: "fixture-material" };
    supplementary.changes.unshift(relation);
    run.write("supplementary", supplementary);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.ok).toBe(true);
  });

  it("requires content evidence and rejects duplicate external coverage entries", () => {
    const run = batch();
    const proposal = fixture("proposePublicFact");
    const evidence = proposal.changes[0].externalFacts[0];
    evidence.requestedUse = "names";
    evidence.coverage.fields.push(evidence.coverage.fields[0]);
    evidence.coverage.operations.push(evidence.coverage.operations[0]);
    run.write("fact", proposal);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("coverage.fields: must contain unique entries"),
      expect.stringContaining("coverage.operations: must contain unique entries"),
      expect.stringContaining("public factual assertions require content evidence"),
    ]);
  });

  it("reports empty import requests, duplicate set entries and non-earlier local releases", () => {
    const run = batch();
    const proposal = fixture("proposeSourceRelease");
    const first = proposal.changes[0];
    const second = structuredClone(first);
    second.draft.sourceReleaseId.localKey = "LaterRelease";
    second.draft.upstreamSources = { state: "resolved", refs: [{ ...first.draft.sourceReleaseId }] };
    first.draft.registrationMode = "requested_import";
    first.draft.requestedUses = [];
    proposal.changes = [second, first];
    run.write("import", proposal);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("earlier local source release"),
      expect.stringContaining("requested import requires a requested use"),
      expect.stringContaining("requested import requires coverage"),
    ]);
    proposal.changes.reverse();
    first.draft.requestedUses = ["content", "content"];
    first.draft.coverage = [{ records: ["r"], fields: ["f", "f"], operations: ["ingest"] }];
    run.write("import", proposal);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("draft.requestedUses: must contain unique entries"),
      expect.stringContaining("draft.coverage[0].fields: must contain unique entries"),
    ]);
  });

  it("checks numeric scales and inference prerequisites", () => {
    const run = batch();
    const scale = fixture("addScale");
    scale.changes[0].scaleSpec = {
      kind: "numeric", level: "ratio", minimum: "2.01", maximum: "2.001", unit: "dimensionless", direction: "ascending", step: "0",
    };
    run.write("scale", scale);
    const inference = fixture("proposeInference");
    Object.assign(inference.changes[0].assertion, {
      derivedFrom: [], estimate: { kind: "probability", value: 0.5 },
    });
    run.write("inference", inference);
    const [inferenceCheck, scaleCheck] = checkFragranceProposalDirectory(run.path, options);
    expect(inferenceCheck?.reasons).toEqual([
      expect.stringContaining("evidence must appear in derivedFrom"),
      expect.stringContaining("must cover exactly the releases referenced"),
      expect.stringContaining("probability requires a calibration reference"),
    ]);
    expect(scaleCheck?.reasons).toEqual([
      expect.stringContaining("must be greater than or equal to minimum"),
      expect.stringContaining("must be positive"),
    ]);
  });

  it("enforces the term ID length and ordinal rank rules", () => {
    const run = batch();
    const proposal = fixture("addConcept");
    proposal.changes[0].termId = "A".repeat(64);
    expect(parseFragranceProposal(stringify(proposal)).ok).toBe(true);
    proposal.changes[0].termId += "B";
    expect(parseFragranceProposal(stringify(proposal))).toMatchObject({ ok: false, reasons: [expect.stringContaining("termId")] });
    const member = proposal.changes[1];
    delete member.rank;
    proposal.changes = [member];
    run.write("rank", proposal);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("required for ordinal values"),
    ]);
    const nominal = fixture("addValueSet").changes[0];
    nominal.ordering = "nominal";
    member.valueSetId = nominal.termId;
    member.rank = 1;
    proposal.changes.unshift(nominal);
    run.write("rank", proposal);
    expect(checkFragranceProposalDirectory(run.path, options)[0]?.reasons).toEqual([
      expect.stringContaining("forbidden for nominal values"),
    ]);
  });
});
