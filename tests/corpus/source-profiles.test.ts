import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import { inflateSync } from "node:zlib";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as profiles from "../../src/corpus/source-profiles.js";
import { pilotRepos, PLAN_OPTIONS, SCHEMA, sha } from "../fixtures/corpus/pilot-repos.js";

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
  return profiles.admitPilotPlan({ planBytes, inputDir: root, artifactDir: root, schemaBytes: readFileSync(SCHEMA), ...PLAN_OPTIONS, ...options });
}

test("admit three local repositories, isolate held-out bytes, and translate dev losslessly", () => {
  const admitted = admit();
  expect(admitted.inputSchema).toBe("graphlm_source_plan_v1");
  expect(admitted.inputSha256).toBe(sha(JSON.stringify(plan)));
  expect(admitted.groups.map(({ group }) => [group.family_id, group.split])).toEqual([["fixture-train", "train"], ["fixture-dev", "validation"]]);
  expect(admitted.groups[0]!.sources[0]!.bytes.toString()).toContain("trainBlue");
  expect(admitted.groups[1]!.sources[0]!.bytes.toString()).toContain("fn blue");
  expect(admitted.groups.flatMap((g) => g.sources).map((s) => s.source_ref)).not.toContain("fixture-test:main.ts");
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

test("assemble group releases, restricted prefix bytes, Rust evidence and the bound split index", () => {
  const doc = structuredClone(plan);
  const original = doc.sources[0]!;
  const prefix = Buffer.from("function trainBlue() {}\n");
  const prefixRow = { ...original, view: "prefix", gitBlob: undefined, rawSha256: undefined, byteRange: [0, prefix.length], sliceSha256: sha(prefix) };
  doc.sources[0] = prefixRow as typeof original;
  doc.exclusions.completionSuffix = 1;
  const prefixPath = join(root, original.artifact);
  mkdirSync(join(prefixPath, ".."), { recursive: true });
  writeFileSync(prefixPath, prefix);
  const planPath = join(root, "source-plan.json"), out = join(root, "out");
  const planBytes = Buffer.from(JSON.stringify(doc));
  writeFileSync(planPath, planBytes);
  const run = execFileSync(process.execPath, ["scripts/pack-corpus.mjs", "--assemble", "--plan", planPath, "--input", root,
    "--policy", "tests/fixtures/corpus/graphlm-boilerplate-policy-v1.json", "--out", out, "--purpose", "rehearsal",
    "--input-sha256", sha(planBytes)], { encoding: "utf8" });
  const file = (path: string) => readFileSync(join(out, path));
  const read = (path: string) => JSON.parse(file(path).toString());
  const handoff = read("handoff.json");
  const validator = new Ajv2020({ strict: true }).compile(read("schemas/pilot-handoff-v1.json"));
  expect(validator(handoff), JSON.stringify(validator.errors)).toBe(true);
  expect(run).toContain(sha(file("handoff.json")));
  expect(handoff.input_sha256).toBe(sha(planBytes));
  expect(handoff.release_ids).toHaveLength(2);
  expect(handoff.files.every(({ path }: { path: string }) => !path.includes("fixture-test"))).toBe(true);
  for (const [split, family] of [["train", "fixture-train"], ["validation", "fixture-dev"]]) {
    const dir = `releases/${split}/${family}`;
    const manifest = read(`${dir}/manifest.json`);
    const entry = handoff.release_index[split!]![0];
    expect(entry.group).toMatchObject({ split, family_id: family });
    expect(entry.release_id).toBe(manifest.release_id);
    expect(entry.source_plan_digest).toBe(manifest.body.source_plan);
    expect(read(`${dir}/build-receipt.json`).body.input_sha256).toBe(sha(planBytes));
    expect(read(`${dir}/verify-receipt.json`).body.input_sha256).toBe(sha(planBytes));
  }
  const training = read("releases/train/fixture-train/manifest.json");
  expect(training.policies.byte_view).toBe("prefix-redacted");
  expect(training.source_plan.inputs[0].blob).not.toBe(original.gitBlob);
  expect(training.source_plan.inputs[0].raw_sha256).toBe(sha(prefix));
  expect(JSON.stringify(training)).not.toContain(doc.repositories[0]!.commit);
  const pack = file("objects/train.pack");
  expect(pack.subarray(0, 4).toString()).toBe("PACK");
  expect(pack.readUInt32BE(8)).toBe(1);
  expect(pack[12]! >> 4 & 7).toBe(3);
  expect(inflateSync(pack.subarray(14, -20))).toEqual(prefix);
  expect(pack.subarray(-20)).toEqual(createHash("sha1").update(pack.subarray(0, -20)).digest());
  expect(read("releases/validation/fixture-dev/build-receipt.json").body.table_counts.assertions).toBe("1");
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
