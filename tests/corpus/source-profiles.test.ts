import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as profiles from "../../src/corpus/source-profiles.js";
import { pilotRepos, PLAN_OPTIONS, SCHEMA, sha, withTrainPrefix } from "../fixtures/corpus/pilot-repos.js";

let root: string;
let plan: ReturnType<typeof pilotRepos>;
beforeAll(() => {
  const tmp = resolve(".tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "c07-"));
  plan = pilotRepos(root);
});
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

function admit(doc = plan, options = {}, planBytes = Buffer.from(JSON.stringify(doc))) {
  return profiles.admitPilotPlan({ planBytes, expectedSha256: sha(planBytes), inputDir: root, artifactDir: root, schemaBytes: readFileSync(SCHEMA), ...PLAN_OPTIONS, ...options });
}

test("require a trusted input digest before parsing even malformed plan bytes", () => {
  expect(() => admit(plan, { expectedSha256: undefined })).toThrow(/corpus-pilot-input-digest/);
  expect(() => admit(plan, { expectedSha256: undefined }, Buffer.from("{broken"))).toThrow(/corpus-pilot-input-digest/);
});

test("refuse a wrong repository URI before admitting source bytes", () => {
  const doc = structuredClone(plan);
  doc.repositories[0]!.uri = "fixture:incorrect-origin";
  expect(() => admit(doc)).toThrow(/fixture-train.*origin URI differs.*corpus-pilot-uri/);
});

test("require canonical UTC timestamps for lexical cutoff comparison", () => {
  const doc = structuredClone(plan);
  doc.cutoffs.train = doc.repositories[0]!.cutoff = doc.repositories[0]!.committedAt;
  expect(admit(doc).groups[0]!.group.cutoff_ref).toBe(doc.cutoffs.train);
  doc.cutoffs.train = doc.repositories[0]!.cutoff = "2026-01-01T00:00:00+00:00";
  expect(() => admit(doc)).toThrow(/corpus-pilot-schema/);
});

test("admit three local repositories, isolate held-out bytes, and translate dev losslessly", () => {
  const admitted = admit();
  expect(admitted.inputSchema).toBe("graphlm_source_plan_v1");
  expect(admitted.inputSha256).toBe(sha(JSON.stringify(plan)));
  expect(admitted.groups.map(({ group }) => [group.family_id, group.split])).toEqual([["fixture-train", "train"], ["fixture-dev", "validation"]]);
  expect(admitted.groups[0]!.sources[0]!.bytes.toString()).toContain("trainBlue");
  expect(admitted.groups[1]!.sources[0]!.bytes.toString()).toContain("fn blue");
  expect(admitted.groups.flatMap((g) => g.sources).map((s) => s.source_ref)).not.toContain(`${plan.sources[2]!.family}:${plan.sources[2]!.id}`);
});

test("refuse malformed schema in an unselected split", () => {
  const doc = structuredClone(plan);
  doc.splits.test.sources = 0;
  expect(() => admit(doc)).toThrow(/corpus-pilot-schema/);
});

test("refuse tampering with exact plan bytes before Git admission", () => {
  const bytes = Buffer.from(JSON.stringify(plan));
  expect(() => admit(plan, { expectedSha256: sha(bytes) }, Buffer.concat([bytes, Buffer.from("\n")])))
    .toThrow(/corpus-pilot-input-digest/);
});

test("refuse wrong commit and name the repository and commit", () => {
  const doc = structuredClone(plan);
  doc.repositories[0]!.commit = "a".repeat(40);
  expect(() => admit(doc)).toThrow(/fixture-train.*aaaaaaaa.*corpus-pilot-commit/);
});

test("refuse wrong tree and name the repository and tree", () => {
  const doc = structuredClone(plan);
  doc.repositories[0]!.tree = "a".repeat(40);
  expect(() => admit(doc)).toThrow(/fixture-train.*aaaaaaaa.*corpus-pilot-tree/);
});

test("refuse an unauthorized split or purpose", () => {
  expect(() => admit(plan, { splits: ["test"] })).toThrow(/corpus-pilot-split/);
  expect(() => admit(plan, { purpose: "graphlm-pilot" })).toThrow(/corpus-pilot-purpose/);
});

test("refuse missing blob by OID", () => {
  const { gitBlob } = plan.sources[0]!;
  const object = join(root, "fixture-train/.git/objects", gitBlob.slice(0, 2), gitBlob.slice(2));
  const saved = readFileSync(object);
  unlinkSync(object);
  try { expect(() => admit()).toThrow(new RegExp(`fixture-train.*${gitBlob}.*corpus-pilot-blob`)); }
  finally { writeFileSync(object, saved); }
});

test("refuse an artifact whose digest matches the plan but whose bytes are not the pinned prefix", () => {
  const { doc } = withTrainPrefix(root, plan, Buffer.from("function forged() {}\n"));
  expect(() => admit(doc)).toThrow(/corpus-pilot-slice/);
});

test("refuse a prefix whose pinned original blob is missing", () => {
  const { doc, original } = withTrainPrefix(root, plan, Buffer.from("function trainBlue() {}\n"));
  const oid = original.gitBlob;
  const object = join(root, "fixture-train/.git/objects", oid.slice(0, 2), oid.slice(2));
  const saved = readFileSync(object);
  unlinkSync(object);
  try { expect(() => admit(doc)).toThrow(new RegExp(`${oid}.*corpus-pilot-blob`)); }
  finally { writeFileSync(object, saved); }
});

test("refuse tampered prefix bytes even when their length matches", () => {
  const { doc, prefixPath } = withTrainPrefix(root, plan, Buffer.from("function trainBlue() {}\n"));
  writeFileSync(prefixPath, "function trainGlue() {}\n");
  expect(() => admit(doc)).toThrow(/corpus-pilot-slice/);
});

test("refuse inconsistent counts, tokenizer bindings, notices and absent repository ids", () => {
  const badCounts = structuredClone(plan);
  badCounts.splits.test.sources += 1;
  expect(() => admit(badCounts)).toThrow(/corpus-pilot-counts/);
  const badToken = structuredClone(plan);
  badToken.byteToToken.tokenizerSha256 = sha("other tokenizer");
  expect(() => admit(badToken)).toThrow(/corpus-pilot-tokenizer/);
  const badNotice = structuredClone(plan);
  badNotice.repositories[0]!.notices[0]!.sha256 = sha("other notice");
  expect(() => admit(badNotice)).toThrow(/fixture-train.*NOTICE.*corpus-pilot-notice/);
  expect(() => admit(plan, { inputDir: join(root, "absent") })).toThrow(/fixture-train.*corpus-pilot-repo/);
});
