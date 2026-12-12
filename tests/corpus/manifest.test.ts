import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { bindArrowProfile, type BoundArrowProfile } from "../../src/corpus/arrow.js";
import { stageKitTree } from "../../src/corpus/contract-assets.js";
import { digestFor } from "../../src/corpus/identity.js";
import type { Row } from "../../src/corpus/membership-rows.js";
import {
  checkReleaseEnvelope,
  deriveProducerSchema,
  ManifestError,
  sealRelease,
  stageSealedRelease,
  type SealedRelease,
} from "../../src/corpus/manifest.js";
import type { CorpusTables } from "../../src/corpus/shards.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { replayL04 } from "./l04-replay.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const FIXTURE_SCHEMA = join(REPO, "tests/fixtures/corpus/l04/schemas/fixture-release-v1.json");
const PRODUCER_SCHEMA = join(REPO, "contracts/engram-corpus-release-v1.json");
const HANDOFF_SCHEMA = join(REPO, "contracts/engram-handoff-v1.json");
const LOGICAL_A = "sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051";
const LOGICAL_B = "sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8";
const FIXTURE_SCHEMA_SHA256 = "08c829ecdcb6c242458f719e48f3d2ba84f7bc98a1e3d957a33a9da92d509338";

let profile: BoundArrowProfile;
let root: string;
let kit: string;
let tablesA: CorpusTables;
let tablesB: CorpusTables;
let sealedA: SealedRelease;
let sealedB: SealedRelease;
let sealedReal: SealedRelease;
let replayA: ReturnType<typeof replayL04>;
let replayB: ReturnType<typeof replayL04>;

type Doc = Record<string, unknown>;

function rec(value: unknown): Doc {
  return value as Doc;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function envelopeAccepts(doc: unknown, tables: CorpusTables): boolean {
  try {
    checkReleaseEnvelope(doc, tables, profile);
    return true;
  } catch {
    return false;
  }
}

function childDigest(value: unknown): string {
  const hex = createHash("sha256").update(canonicalBytes(value), "utf8").digest("hex");
  return `sha256:${hex}`;
}

function reseal(doc: Doc): Doc {
  const body = rec(doc["body"]);
  body["source_plan"] = childDigest(doc["source_plan"]);
  body["source_versions_manifest"] = childDigest(doc["source_versions"]);
  body["producer_versions"] = childDigest(doc["producer_versions"]);
  body["split_manifest"] = childDigest(doc["split_manifest"]);
  body["policies"] = childDigest(doc["policies"]);
  body["lifecycle"] = childDigest(doc["lifecycle"]);
  body["file_catalog"] = childDigest(doc["files"]);
  doc["release_id"] = digestFor("engram-corpus/release/v1", body);
  return doc;
}

function resealReleaseOnly(doc: Doc): void {
  doc["release_id"] = digestFor("engram-corpus/release/v1", rec(doc["body"]));
}

function sortedTables(tables: CorpusTables): Doc {
  const out: Doc = {};
  for (const table of profile.tables) {
    out[table.name] = [...(tables[table.name] ?? [])].sort((a, b) => {
      const keyA = Buffer.from(canonicalBytes(table.primaryKey.map((field) => a[field])), "utf8");
      const keyB = Buffer.from(canonicalBytes(table.primaryKey.map((field) => b[field])), "utf8");
      return Buffer.compare(keyA, keyB);
    });
  }
  return out;
}

function diffPaths(a: unknown, b: unknown, at = ""): string[] {
  if (a === undefined || b === undefined) {
    return [at];
  }
  if (canonicalBytes(a) === canonicalBytes(b)) {
    return [];
  }
  const aRec = typeof a === "object" && a !== null && !Array.isArray(a) ? rec(a) : null;
  const bRec = typeof b === "object" && b !== null && !Array.isArray(b) ? rec(b) : null;
  if (aRec === null || bRec === null) {
    return [at];
  }
  const keys = [...new Set([...Object.keys(aRec), ...Object.keys(bRec)])].sort();
  return keys.flatMap((key) => diffPaths(aRec[key], bRec[key], `${at}.${key}`));
}

function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => shapeOf(item));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.keys(rec(value)).sort().map((key) => [key, shapeOf(rec(value)[key])]));
  }
  return typeof value;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "p14-manifest-"));
  kit = mkdtempSync(join(tmpdir(), "p14-kit-"));
  stageKitTree({ repoRoot: REPO, kitDir: kit });
  profile = await bindArrowProfile(kit);
  replayA = replayL04(profile, root, "A");
  replayB = replayL04(profile, root, "B");
  tablesA = replayA.tables;
  tablesB = replayB.tables;
  sealedA = sealRelease({ profile, tables: tablesA, parent: null, ...replayA.envelope });
  sealedB = sealRelease({ profile, tables: tablesB, parent: sealedA.release_id, ...replayB.envelope });
  sealedReal = sealRelease({
    profile,
    tables: tablesA,
    parent: null,
    ...replayA.envelope,
    producer: "@sentropic/engram",
    producer_versions: { ...replayA.envelope.producer_versions, producer: "@sentropic/engram" },
    policies: { ...replayA.envelope.policies, byte_view: "committed-source" },
  });
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(kit, { recursive: true, force: true });
});

it("the tracked contracts/engram-corpus-release-v1.json equals, byte for byte, the derivation "
  + "of the verified fixture schema, and a structural diff shows only the two value constraints "
  + "and the schema metadata", () => {
  const fixtureBytes = readFileSync(FIXTURE_SCHEMA);
  const fixtureHash = createHash("sha256").update(fixtureBytes).digest("hex");
  expect(fixtureHash).toBe(FIXTURE_SCHEMA_SHA256);
  const derived = deriveProducerSchema(fixtureBytes);
  const tracked = readFileSync(PRODUCER_SCHEMA);
  expect(tracked.equals(derived)).toBe(true);
  const fixtureDoc = JSON.parse(fixtureBytes.toString("utf8")) as unknown;
  const producerDoc = JSON.parse(tracked.toString("utf8")) as unknown;
  expect(diffPaths(fixtureDoc, producerDoc).sort()).toEqual([
    ".$id",
    ".description",
    ".properties.policies.properties.byte_view.const",
    ".properties.policies.properties.byte_view.enum",
    ".properties.producer.const",
    ".properties.producer.enum",
    ".title",
  ]);
  const producerProps = rec(rec(producerDoc)["properties"]);
  expect(producerProps["producer"]).toEqual({ enum: ["graphlm-local-fixture", "@sentropic/engram"] });
  const policies = rec(rec(producerProps["policies"])["properties"]);
  expect(policies["byte_view"]).toEqual({ enum: ["synthetic-fixture", "committed-source", "prefix-redacted"] });
  const tampered = Buffer.from(fixtureBytes.toString("utf8").replace("graphlm-local-fixture", "graphlm-local-fixturX"), "utf8");
  expect(() => deriveProducerSchema(tampered)).toThrow(ManifestError);
  expect(() => deriveProducerSchema(tampered)).toThrow(/08c829ec/);
});

it("each of the seven children is committed by the SHA-256 of its canonical bytes; "
  + "profile_digest hashes the exact descriptor bytes; logical_state_digest covers every "
  + "logical field of the twelve tables; release_id is D(\"engram-corpus/release/v1\", body)", () => {
  const pairs: [SealedRelease, CorpusTables][] = [[sealedA, tablesA], [sealedB, tablesB], [sealedReal, tablesA]];
  for (const [sealed, tables] of pairs) {
    const body = sealed.body;
    expect(body["source_plan"]).toBe(childDigest(sealed.source_plan));
    expect(body["source_versions_manifest"]).toBe(childDigest(sealed.source_versions));
    expect(body["producer_versions"]).toBe(childDigest(sealed.producer_versions));
    expect(body["split_manifest"]).toBe(childDigest(sealed.split_manifest));
    expect(body["policies"]).toBe(childDigest(sealed.policies));
    expect(body["lifecycle"]).toBe(childDigest(sealed.lifecycle));
    expect(body["file_catalog"]).toBe(childDigest(sealed.files));
    expect(body["profile_digest"]).toBe(profile.profileDigest);
    expect(body["profile_digest"]).toBe(`sha256:${profile.rawSha256}`);
    expect(profile.rawSha256).toBe("cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3");
    expect(body["logical_state_digest"]).toBe(digestFor("engram-corpus/logical-state/v1", sortedTables(tables)));
    expect(sealed.release_id).toBe(digestFor("engram-corpus/release/v1", body));
    expect(canonicalBytes(body)).toContain('"schema":"engram_corpus_release_v1"');
  }
});

it("otherwise-valid envelopes with a wrong commitment are refused "
  + "(profile_digest, each of the seven child digests, logical_state_digest, release_id)", () => {
  const wrong = `sha256:${"0".repeat(64)}`;
  const fields = [
    "profile_digest",
    "source_plan",
    "source_versions_manifest",
    "producer_versions",
    "split_manifest",
    "policies",
    "lifecycle",
    "file_catalog",
    "logical_state_digest",
  ];
  for (const field of fields) {
    expect(rec(sealedA.body)[field]).not.toBe(wrong);
  }
  expect(sealedA.release_id).not.toBe(wrong);
  const pattern: Record<string, RegExp> = {
    profile_digest: /profile/,
    logical_state_digest: /logical|release/,
  };
  for (const field of fields) {
    const doc = clone(sealedA) as unknown as Doc;
    rec(doc["body"])[field] = wrong;
    resealReleaseOnly(doc);
    expect(() => checkReleaseEnvelope(doc, tablesA, profile), field).toThrow(ManifestError);
    expect(() => checkReleaseEnvelope(doc, tablesA, profile), field).toThrow(pattern[field] ?? /child commitment|digest/);
  }
  const badRelease = clone(sealedA) as unknown as Doc;
  badRelease["release_id"] = wrong;
  expect(() => checkReleaseEnvelope(badRelease, tablesA, profile)).toThrow(ManifestError);
  expect(() => checkReleaseEnvelope(badRelease, tablesA, profile)).toThrow(/logical|release/);
});

it("on the L04 replay the sealed A and B have the logical digests "
  + "sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051 and "
  + "sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8, "
  + "and B names the sealed A as parent", () => {
  expect(sealedA.body["logical_state_digest"]).toBe(LOGICAL_A);
  expect(sealedB.body["logical_state_digest"]).toBe(LOGICAL_B);
  expect(sealedA.body["parent"]).toBeNull();
  expect(sealedB.body["parent"]).toBe(sealedA.release_id);
  expect(sealedB.release_id).not.toBe(sealedA.release_id);
  checkReleaseEnvelope(sealedA, tablesA, profile);
  checkReleaseEnvelope(sealedB, tablesB, profile);
  checkReleaseEnvelope(sealedReal, tablesA, profile);
});

it("the field comparison holds on both profiles: producer and policies.byte_view differ, "
  + "and every other member has the same shape", () => {
  expect(sealedA.producer).toBe("graphlm-local-fixture");
  expect(sealedReal.producer).toBe("@sentropic/engram");
  expect(rec(sealedA.policies)["byte_view"]).toBe("synthetic-fixture");
  expect(rec(sealedReal.policies)["byte_view"]).toBe("committed-source");
  expect(rec(sealedA.producer_versions)["producer"]).toBe("graphlm-local-fixture");
  expect(rec(sealedReal.producer_versions)["producer"]).toBe("@sentropic/engram");
  expect(shapeOf(sealedA)).toEqual(shapeOf(sealedReal));
  expect(Object.keys(sealedA).sort()).toEqual(Object.keys(sealedReal).sort());
  expect(Object.keys(rec(sealedA.body)).sort()).toEqual(Object.keys(rec(sealedReal.body)).sort());
  expect(sealedReal.body["logical_state_digest"]).toBe(sealedA.body["logical_state_digest"]);
  expect(sealedReal.body["file_catalog"]).toBe(sealedA.body["file_catalog"]);
  expect(sealedReal.release_id).not.toBe(sealedA.release_id);
});

it("an unexpected member in a closed child is rejected even when the producer resealed it, "
  + "and a row-derived child that differs from the projection of the decoded rows is rejected", () => {
  const cases: [string, (doc: Doc) => void, RegExp][] = [
    ["top-extra", (doc) => { doc["surprise"] = 1; }, /closed|unexpected|shape/],
    ["body-extra", (doc) => { rec(doc["body"])["tokenizer_digest"] = childDigest("x"); }, /closed|unexpected|shape/],
    ["policies-extra", (doc) => { rec(doc["policies"])["extra"] = 1; }, /closed|unexpected|shape/],
    ["producer-versions-extra", (doc) => { rec(doc["producer_versions"])["extra"] = 1; }, /closed|unexpected|shape/],
    ["lifecycle-extra", (doc) => { rec(doc["lifecycle"])["extra"] = 1; }, /closed|unexpected|shape/],
    ["ontology-extra", (doc) => {
      rec(doc["body"])["ontology"] = { ...rec(rec(doc["body"])["ontology"]), extra: 1 };
    }, /closed|unexpected|shape/],
    ["plan-extra", (doc) => { rec(doc["source_plan"])["extra"] = 1; }, /closed|unexpected|shape/],
    ["input-extra", (doc) => {
      const inputs = rec(doc["source_plan"])["inputs"] as Doc[];
      inputs[0] = { ...inputs[0], extra: 1 };
    }, /closed|unexpected|shape/],
    ["file-extra", (doc) => {
      const files = doc["files"] as Doc[];
      files[0] = { ...files[0], extra: 1 };
    }, /closed|unexpected|shape/],
    ["cursor-extra", (doc) => {
      rec(doc["body"])["cursor_by_authority"] = [{ authority: "a", cursor: "1", extra: 1 }];
    }, /closed|unexpected|shape|cursor/],
    ["inputs-tree", (doc) => {
      const inputs = rec(doc["source_plan"])["inputs"] as Doc[];
      rec(inputs[0])["tree"] = "fixture-tree-B";
    }, /projection|source_plan/],
    ["inputs-order", (doc) => {
      const plan = rec(doc["source_plan"]);
      plan["inputs"] = [...(plan["inputs"] as Doc[])].reverse();
    }, /projection|source_plan/],
    ["versions-blob", (doc) => {
      const versions = doc["source_versions"] as Doc[];
      rec(versions[0])["blob"] = "fixture-blob:x";
    }, /projection|source_versions/],
    ["split-members", (doc) => {
      rec(doc["split_manifest"])["members"] = ["repo/demo/src/bindings.ts"];
    }, /projection|split/],
    ["split-family", (doc) => {
      rec(doc["split_manifest"])["family_id"] = "other";
    }, /projection|split/],
    ["plan-scope", (doc) => {
      rec(doc["source_plan"])["scope_ref"] = "repo/other";
    }, /scope_ref|projection|source_plan/],
    ["policies-purpose", (doc) => {
      rec(doc["policies"])["purpose_ref"] = "other";
    }, /purpose_ref|policies/],
    ["withdrawn-present", (doc) => {
      const first = (tablesA["assertions"] ?? [])[0];
      rec(doc["lifecycle"])["withdrawn_assertion_ids"] = [rec(first)["assertion_id"]];
    }, /withdrawn|lifecycle/],
    ["producer-versions", (doc) => { rec(doc["producer_versions"])["producer"] = "@sentropic/engram"; }, /producer_versions|producer/],
    ["pairing", (doc) => { doc["producer"] = "@sentropic/engram"; }, /producer|byte_view|pair/],
  ];
  for (const [name, mutate, pattern] of cases) {
    const doc = reseal(clone(sealedA) as unknown as Doc);
    mutate(doc);
    reseal(doc);
    expect(() => checkReleaseEnvelope(doc, tablesA, profile)).toThrow(ManifestError);
    expect(() => checkReleaseEnvelope(doc, tablesA, profile)).toThrow(pattern);
    void name;
  }
});

it("the body omits tokenizer_digest, encoder_digest and index_manifest; "
  + "parent is null at genesis; each cursor is {authority, cursor}", () => {
  for (const sealed of [sealedA, sealedB, sealedReal]) {
    expect(Object.keys(rec(sealed.body)).sort()).toEqual([
      "cursor_by_authority",
      "file_catalog",
      "lifecycle",
      "logical_state_digest",
      "ontology",
      "parent",
      "policies",
      "producer_versions",
      "profile_digest",
      "purpose_ref",
      "required_features",
      "schema",
      "scope_ref",
      "source_plan",
      "source_versions_manifest",
      "split_manifest",
    ]);
    expect(rec(sealed.body)).not.toHaveProperty("tokenizer_digest");
    expect(rec(sealed.body)).not.toHaveProperty("encoder_digest");
    expect(rec(sealed.body)).not.toHaveProperty("index_manifest");
  }
  expect(sealedA.body["parent"]).toBeNull();
  expect(sealedReal.body["parent"]).toBeNull();
  for (const cursor of rec(sealedA.body)["cursor_by_authority"] as Doc[]) {
    expect(Object.keys(cursor).sort()).toEqual(["authority", "cursor"]);
    expect(typeof cursor["authority"]).toBe("string");
    expect(cursor["cursor"]).toMatch(/^(0|[1-9][0-9]*)$/);
  }
  const dupCursor = clone(sealedA) as unknown as Doc;
  rec(dupCursor["body"])["cursor_by_authority"] = [
    { authority: "fixture-publisher", cursor: "10" },
    { authority: "fixture-publisher", cursor: "11" },
  ];
  reseal(dupCursor);
  expect(() => checkReleaseEnvelope(dupCursor, tablesA, profile)).toThrow(/cursor/);
  const nullCursor = clone(sealedA) as unknown as Doc;
  rec(nullCursor["body"])["cursor_by_authority"] = null;
  reseal(nullCursor);
  expect(() => checkReleaseEnvelope(nullCursor, tablesA, profile)).toThrow(/shape|cursor/);
});

it("an evidence-only edit changes the commitment", () => {
  const edited = clone(tablesA);
  const evidence = (edited["evidence"] ?? []) as Row[];
  expect(evidence.length).toBeGreaterThan(0);
  evidence[0] = { ...evidence[0], citation: "edited-citation" };
  const resealed = sealRelease({ profile, tables: edited, parent: null, ...replayA.envelope });
  expect(resealed.body["logical_state_digest"]).not.toBe(LOGICAL_A);
  expect(resealed.body["logical_state_digest"]).not.toBe(sealedA.body["logical_state_digest"]);
  expect(resealed.release_id).not.toBe(sealedA.release_id);
  expect(() => checkReleaseEnvelope(sealedA, edited, profile)).toThrow(/logical/);
  const locatorEdited = clone(tablesA);
  const rows = (locatorEdited["evidence"] ?? []) as Row[];
  rows[0] = { ...rows[0], role: "primary" };
  const resealedRole = sealRelease({ profile, tables: locatorEdited, parent: null, ...replayA.envelope });
  expect(resealedRole.body["logical_state_digest"]).not.toBe(sealedA.body["logical_state_digest"]);
});

it("interrupted staging leaves the final path empty", () => {
  const finalDir = join(root, "staged-release");
  expect(existsSync(finalDir)).toBe(false);
  expect(() => {
    stageSealedRelease(finalDir, (stagingDir) => {
      writeFileSync(join(stagingDir, "manifest.json"), "partial");
      throw new Error("interrupted");
    });
  }).toThrow(/interrupted/);
  expect(existsSync(finalDir)).toBe(false);
  stageSealedRelease(finalDir, (stagingDir) => {
    writeFileSync(join(stagingDir, "manifest.json"), JSON.stringify(sealedA));
  });
  expect(JSON.parse(readFileSync(join(finalDir, "manifest.json"), "utf8")) as Doc).toEqual(clone(sealedA));
  expect(() => {
    stageSealedRelease(finalDir, () => undefined);
  }).toThrow(/not empty|exist/i);
  expect(JSON.parse(readFileSync(join(finalDir, "manifest.json"), "utf8")) as Doc).toEqual(clone(sealedA));
});

it("an asynchronous staging callback is refused before publication", async () => {
  const asyncFinal = join(root, "staged-async-release");
  expect(() => {
    stageSealedRelease(asyncFinal, async (stagingDir) => {
      writeFileSync(join(stagingDir, "manifest.json"), "partial");
      await Promise.resolve();
    });
  }).toThrow(/synchronous/);
  expect(existsSync(asyncFinal)).toBe(false);
  const postAwaitFinal = join(root, "staged-post-await-release");
  expect(() => {
    stageSealedRelease(postAwaitFinal, async (stagingDir) => {
      await Promise.resolve();
      writeFileSync(join(stagingDir, "manifest.json"), "late");
    });
  }).toThrow(/synchronous/);
  await Promise.resolve();
  await Promise.resolve();
  expect(existsSync(postAwaitFinal)).toBe(false);
  const asyncThrowFinal = join(root, "staged-async-throw-release");
  expect(() => {
    stageSealedRelease(asyncThrowFinal, async () => {
      await Promise.resolve();
      throw new Error("async-interrupted");
    });
  }).toThrow(/synchronous/);
  await Promise.resolve();
  expect(existsSync(asyncThrowFinal)).toBe(false);
});

function handoffInstance(stage: string, releaseIds: string[]): Doc {
  const digest = (char: string): string => `sha256:${char.repeat(64)}`;
  return {
    schema: "engram_corpus_handoff_v1",
    stage,
    issuer: "@sentropic/engram",
    build: "engram-test-build",
    authority_ref: "fixture-publisher",
    scope_ref: "repo/demo",
    purpose_ref: "fixture-eval",
    release_ids: releaseIds,
    profile_digest: profile.profileDigest,
    envelope_schema_digest: digest("a"),
    handoff_schema_digest: digest("b"),
    input_plan_schema_digest: digest("c"),
    split_digest: digest("d"),
    source_plan_digest: digest("e"),
    input_schema: "engram_corpus_committed_plan_v1",
    input_sha256: digest("f"),
    fragment_catalog_digest: digest("1"),
    coverage_digest: digest("2"),
    template_pins: [],
    mapping_pins: [],
    files: [{ role: "release", path: "release/manifest.json", bytes: "123", sha256: digest("3") }],
  };
}

it("the handoff schema candidate is closed, carries the stage discriminator for the single "
  + "committed fixture and for the full L11 paired handoff, and requires the commitments of "
  + "GC:209, template_pins and mapping_pins included, both of which may be empty", async () => {
  const schemaDoc = JSON.parse(readFileSync(HANDOFF_SCHEMA, "utf8")) as Doc;
  const stageSchema = rec(rec(schemaDoc)["properties"])["stage"] as Doc;
  expect(stageSchema["enum"]).toEqual(["single-committed-fixture", "paired-l11"]);
  const required = rec(schemaDoc)["required"] as string[];
  for (const field of [
    "schema",
    "stage",
    "issuer",
    "build",
    "authority_ref",
    "scope_ref",
    "purpose_ref",
    "release_ids",
    "profile_digest",
    "envelope_schema_digest",
    "handoff_schema_digest",
    "input_plan_schema_digest",
    "split_digest",
    "source_plan_digest",
    "input_schema",
    "input_sha256",
    "fragment_catalog_digest",
    "coverage_digest",
    "template_pins",
    "mapping_pins",
    "files",
  ]) {
    expect(required).toContain(field);
  }
  expect(rec(schemaDoc)["additionalProperties"]).toBe(false);
  expect(rec(rec(rec(rec(schemaDoc)["properties"])["files"])["items"])["additionalProperties"]).toBe(false);
  // The two anyOf branches are open applicators over the closed root: they only
  // pin each stage to its release_ids cardinality, so they are not closed objects.
  const branches = rec(schemaDoc)["anyOf"] as Doc[];
  expect(branches).toHaveLength(2);
  expect(rec(rec(branches[0]["properties"])["stage"])["const"]).toBe("single-committed-fixture");
  expect(rec(rec(branches[0]["properties"])["release_ids"])).toEqual({ type: "array", minItems: 1, maxItems: 1 });
  expect(rec(rec(branches[1]["properties"])["stage"])["const"]).toBe("paired-l11");
  expect(rec(rec(branches[1]["properties"])["release_ids"])).toEqual({ type: "array", minItems: 2, maxItems: 2 });
  for (const branch of branches) {
    expect(branch["additionalProperties"]).toBeUndefined();
  }
  const { default: Ajv2020 } = await import("ajv/dist/2020.js");
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validate = ajv.compile(schemaDoc) as (doc: unknown) => boolean;
  const single = handoffInstance("single-committed-fixture", [sealedReal.release_id]);
  const paired = handoffInstance("paired-l11", [sealedA.release_id, sealedB.release_id]);
  expect(validate(single)).toBe(true);
  expect(validate(paired)).toBe(true);
  expect(rec(single)["template_pins"]).toEqual([]);
  expect(rec(single)["mapping_pins"]).toEqual([]);
  const invalid: [string, Doc][] = [
    ["extra", { ...single, surprise: 1 }],
    ["stage", { ...single, stage: "other" }],
    ["no-template-pins", (() => { const doc = clone(single); delete rec(doc)["template_pins"]; return doc; })()],
    ["no-mapping-pins", (() => { const doc = clone(single); delete rec(doc)["mapping_pins"]; return doc; })()],
    ["no-fragments", (() => { const doc = clone(single); delete rec(doc)["fragment_catalog_digest"]; return doc; })()],
    ["no-coverage", (() => { const doc = clone(single); delete rec(doc)["coverage_digest"]; return doc; })()],
    ["no-input", (() => { const doc = clone(single); delete rec(doc)["input_sha256"]; return doc; })()],
    ["empty-releases", { ...single, release_ids: [] }],
    ["single-two-releases", handoffInstance("single-committed-fixture", [sealedA.release_id, sealedB.release_id])],
    ["paired-one-release", handoffInstance("paired-l11", [sealedReal.release_id])],
    ["paired-three-releases", handoffInstance("paired-l11", [sealedA.release_id, sealedB.release_id, sealedReal.release_id])],
    ["paired-duplicate-releases", handoffInstance("paired-l11", [sealedA.release_id, sealedA.release_id])],
    ["file-extra", { ...single, files: [{ ...(rec(single)["files"] as Doc[])[0], extra: 1 }] }],
    ["file-role", { ...single, files: [{ ...(rec(single)["files"] as Doc[])[0], role: "surprise" }] }],
  ];
  for (const [name, doc] of invalid) {
    expect(validate(doc), name).toBe(false);
  }
});

it("the hand-written envelope check and the producer schema agree, under Ajv, "
  + "on both sealed replays and on every refusal vector of this suite", async () => {
  const { default: Ajv2020 } = await import("ajv/dist/2020.js");
  const schemaDoc = JSON.parse(readFileSync(PRODUCER_SCHEMA, "utf8")) as unknown;
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validate = ajv.compile(schemaDoc) as (doc: unknown) => boolean;
  expect(validate(sealedA)).toBe(true);
  expect(validate(sealedB)).toBe(true);
  expect(validate(sealedReal)).toBe(true);
  expect(envelopeAccepts(sealedA, tablesA)).toBe(true);
  expect(envelopeAccepts(sealedB, tablesB)).toBe(true);
  expect(envelopeAccepts(sealedReal, tablesA)).toBe(true);
  // PD-07, as ruled for this fix. STRUCTURAL vectors are refused by the schema
  // itself, so Ajv and the hand-written check must agree (both refuse).
  // SEMANTIC vectors are refused only by the hand-written check: the schema
  // cannot recompute SHA-256 commitments, project decoded rows, check
  // cross-field agreement, or enforce per-authority cursor uniqueness, so
  // Ajv accepts. Each semantic vector pins that documented Ajv verdict
  // (accept) below; a schema change that flips any verdict turns this GUARD
  // red until the vector is reclassified.
  type GuardVector = { name: string; doc: unknown; tables: CorpusTables };
  const structural: GuardVector[] = [];
  const semantic: GuardVector[] = [];
  const push = (list: GuardVector[], name: string, doc: unknown, tables: CorpusTables = tablesA): void => {
    list.push({ name, doc, tables });
  };
  const vec = (base: SealedRelease, mutate: (doc: Doc) => void, resealed: boolean): Doc => {
    const doc = clone(base) as unknown as Doc;
    mutate(doc);
    if (resealed) {
      reseal(doc);
    }
    return doc;
  };
  push(structural, "extra-top", vec(sealedA, (doc) => { doc["surprise"] = 1; }, false));
  push(structural, "missing-body", vec(sealedA, (doc) => { delete doc["body"]; }, false));
  push(structural, "body-extra", vec(sealedA, (doc) => { rec(doc["body"])["encoder_digest"] = childDigest("x"); }, false));
  push(structural, "bad-producer", vec(sealedA, (doc) => { doc["producer"] = "unknown-producer"; }, false));
  push(structural, "bad-byte-view", vec(sealedA, (doc) => { rec(doc["policies"])["byte_view"] = "raw-private"; }, false));
  push(structural, "cursor-extra", vec(sealedA, (doc) => { rec(doc["body"])["cursor_by_authority"] = [{ authority: "a", cursor: "1", x: 1 }]; }, false));
  push(structural, "cursor-missing", vec(sealedA, (doc) => { rec(doc["body"])["cursor_by_authority"] = [{ authority: "a" }]; }, false));
  push(structural, "cursor-number", vec(sealedA, (doc) => { rec(doc["body"])["cursor_by_authority"] = [{ authority: "a", cursor: 1 }]; }, false));
  push(structural, "bad-split", vec(sealedA, (doc) => { rec(doc["source_plan"])["split"] = "dev"; }, false));
  push(structural, "bad-digest", vec(sealedA, (doc) => { rec(doc["body"])["profile_digest"] = "nope"; }, false));
  push(structural, "features", vec(sealedA, (doc) => { rec(doc["body"])["required_features"] = ["other"]; }, false));
  push(structural, "file-count", vec(sealedA, (doc) => { doc["files"] = (doc["files"] as Doc[]).slice(0, 23); }, false));
  push(structural, "file-role", vec(sealedA, (doc) => { const files = doc["files"] as Doc[]; files[0] = { ...files[0], role: "surprise" }; }, false));
  push(structural, "ontology-extra", vec(sealedA, (doc) => { rec(doc["body"])["ontology"] = { single_valued: [], extra: 1 }; }, false));
  push(structural, "version-extra", vec(sealedA, (doc) => { const versions = doc["source_versions"] as Doc[]; versions[0] = { ...versions[0], extra: 1 }; }, false));
  push(structural, "parent-bad", vec(sealedA, (doc) => { rec(doc["body"])["parent"] = "nope"; }, false));
  push(structural, "schema-label", vec(sealedA, (doc) => { rec(doc["body"])["schema"] = "other"; }, false));
  push(structural, "null", null);
  // Resealed closed-shape refusals: the schema is closed, so resealing a child
  // commitment cannot smuggle an extra member past Ajv either (agreement).
  // These mirror, case for case, the twenty refusals of the closed-child test
  // above; the three it names top-extra, body-extra and cursor-extra are the
  // vectors of the same name pushed unresealed earlier, which take the same
  // closed-shape path, since the shape gate runs before any commitment check
  // and a reseal cannot change their verdict. Every vector of that test is here.
  push(structural, "resealed-producer-versions-extra", vec(sealedA, (doc) => { rec(doc["producer_versions"])["extra"] = 1; }, true));
  push(structural, "resealed-lifecycle-extra", vec(sealedA, (doc) => { rec(doc["lifecycle"])["extra"] = 1; }, true));
  push(structural, "resealed-ontology-extra", vec(sealedA, (doc) => {
    rec(doc["body"])["ontology"] = { ...rec(rec(doc["body"])["ontology"]), extra: 1 };
  }, true));
  push(structural, "resealed-policies-extra", vec(sealedA, (doc) => { rec(doc["policies"])["extra"] = 1; }, true));
  push(structural, "resealed-plan-extra", vec(sealedA, (doc) => { rec(doc["source_plan"])["extra"] = 1; }, true));
  push(structural, "resealed-input-extra", vec(sealedA, (doc) => {
    const inputs = rec(doc["source_plan"])["inputs"] as Doc[];
    inputs[0] = { ...inputs[0], extra: 1 };
  }, true));
  push(structural, "resealed-file-extra", vec(sealedA, (doc) => {
    const files = doc["files"] as Doc[];
    files[0] = { ...files[0], extra: 1 };
  }, true));
  push(structural, "cursor-null", vec(sealedA, (doc) => { rec(doc["body"])["cursor_by_authority"] = null; }, true));
  push(structural, "cursor-exact-duplicate", vec(sealedA, (doc) => {
    rec(doc["body"])["cursor_by_authority"] = [{ authority: "a", cursor: "1" }, { authority: "a", cursor: "1" }];
  }, true));
  // Resealed row-projection mismatches: decoded rows are not in the envelope.
  push(semantic, "projection-inputs-tree", vec(sealedA, (doc) => {
    const inputs = rec(doc["source_plan"])["inputs"] as Doc[];
    rec(inputs[0])["tree"] = "fixture-tree-B";
  }, true));
  push(semantic, "projection-inputs-order", vec(sealedA, (doc) => {
    const plan = rec(doc["source_plan"]);
    plan["inputs"] = [...(plan["inputs"] as Doc[])].reverse();
  }, true));
  push(semantic, "projection-versions-blob", vec(sealedA, (doc) => {
    const versions = doc["source_versions"] as Doc[];
    rec(versions[0])["blob"] = "fixture-blob:x";
  }, true));
  push(semantic, "projection-split-members", vec(sealedA, (doc) => {
    rec(doc["split_manifest"])["members"] = ["repo/demo/src/bindings.ts"];
  }, true));
  // Cross-field agreement between plan, body, policies and split, resealed.
  push(semantic, "agreement-split-family", vec(sealedA, (doc) => { rec(doc["split_manifest"])["family_id"] = "other"; }, true));
  push(semantic, "agreement-plan-scope", vec(sealedA, (doc) => { rec(doc["source_plan"])["scope_ref"] = "repo/other"; }, true));
  push(semantic, "agreement-policies-purpose", vec(sealedA, (doc) => { rec(doc["policies"])["purpose_ref"] = "other"; }, true));
  push(semantic, "agreement-policies-permitted-use", vec(sealedA, (doc) => { rec(doc["policies"])["permitted_use"] = "other"; }, true));
  // Producer and byte-view pairing, and producer_versions dissent, resealed.
  push(semantic, "producer-versions-dissent", vec(sealedA, (doc) => { rec(doc["producer_versions"])["producer"] = "@sentropic/engram"; }, true));
  push(semantic, "producer-byte-view-pairing", vec(sealedA, (doc) => { doc["producer"] = "@sentropic/engram"; }, true));
  push(semantic, "byte-view-fixture-committed-source", vec(sealedA, (doc) => { rec(doc["policies"])["byte_view"] = "committed-source"; }, true));
  push(semantic, "byte-view-engram-synthetic", vec(sealedReal, (doc) => { rec(doc["policies"])["byte_view"] = "synthetic-fixture"; }, true));
  // Per-authority cursor uniqueness: same authority, different cursors.
  push(semantic, "cursor-duplicate-authority", vec(sealedA, (doc) => {
    rec(doc["body"])["cursor_by_authority"] = [
      { authority: "fixture-publisher", cursor: "10" },
      { authority: "fixture-publisher", cursor: "11" },
    ];
  }, true));
  // A withdrawn assertion that is present in the decoded rows, resealed.
  push(semantic, "lifecycle-withdrawn-present", vec(sealedA, (doc) => {
    const first = (tablesA["assertions"] ?? [])[0];
    rec(doc["lifecycle"])["withdrawn_assertion_ids"] = [rec(first)["assertion_id"]];
  }, true));
  // Wrong commitments: syntactically valid digests, release_id recomputed
  // over the mutated body (except the release_id vector itself), so only
  // the commitment check can refuse. Ajv sees only digest-shaped strings.
  const wrong = `sha256:${"0".repeat(64)}`;
  for (const field of [
    "profile_digest",
    "source_plan",
    "source_versions_manifest",
    "producer_versions",
    "split_manifest",
    "policies",
    "lifecycle",
    "file_catalog",
    "logical_state_digest",
  ]) {
    push(semantic, `commitment-${field}`, vec(sealedA, (doc) => {
      rec(doc["body"])[field] = wrong;
      resealReleaseOnly(doc);
    }, false));
  }
  push(semantic, "commitment-release_id", vec(sealedA, (doc) => { doc["release_id"] = wrong; }, false));
  // The sealed envelope against decoded rows edited after sealing.
  const editedTables = clone(tablesA);
  const evidence = (editedTables["evidence"] ?? []) as Row[];
  evidence[0] = { ...evidence[0], citation: "edited-citation" };
  push(semantic, "decoded-rows-evidence-edit", clone(sealedA), editedTables);
  for (const vector of structural) {
    expect(envelopeAccepts(vector.doc, vector.tables), vector.name).toBe(false);
    expect(validate(vector.doc), vector.name).toBe(false);
  }
  for (const vector of semantic) {
    expect(envelopeAccepts(vector.doc, vector.tables), vector.name).toBe(false);
    // Documented semantic verdict: Ajv accepts (true); the refusal above by
    // the hand-written check is the authoritative semantic validation.
    expect(validate(vector.doc), vector.name).toBe(true);
  }
});
