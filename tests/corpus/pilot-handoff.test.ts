import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { bindArrowProfile } from "../../src/corpus/arrow.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { openPilotPacks, pilotRepos, sha, withTrainPrefix, GRAMMAR_DIGESTS } from "../fixtures/corpus/pilot-repos.js";

let root: string;
let fixture: ReturnType<typeof withTrainPrefix>;
let out: string;
const prefix = Buffer.from("function trainBlue() {}\n");
const policy = "tests/fixtures/corpus/graphlm-boilerplate-policy-v1.json";
const file = (path: string) => readFileSync(join(out, path));
const read = (path: string) => JSON.parse(file(path).toString());
const releasePath = (split: string) => `releases/${split}/fixture-${split === "validation" ? "dev" : split}`;
const manifest = (split: string) => read(`${releasePath(split)}/manifest.json`);

function run(input: string, bytes: Buffer, output: string, flags: string[], lock = join(input, "grammars.lock.json")) {
  const plan = join(input, "source-plan.json");
  writeFileSync(plan, bytes);
  return spawnSync(process.execPath, ["scripts/pack-corpus.mjs", "--assemble", "--plan", plan, "--input", input,
    "--policy", policy, "--out", output, "--purpose", "rehearsal", "--grammar-lock", lock, ...flags], { encoding: "utf8", timeout: 45_000 });
}

function artifacts(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name))).sort();
}

beforeAll(() => {
  const tmp = resolve(".tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "c07-handoff-"));
  fixture = withTrainPrefix(root, pilotRepos(root, { mixed: true }), prefix);
  out = join(root, "out");
  const bytes = Buffer.from(JSON.stringify(fixture.doc));
  const result = run(root, bytes, out, ["--input-sha256", sha(bytes)]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain(sha(file("handoff.json")));
}, 60_000);
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

test("CLI refuses missing digests before decoding pilot plans, including escaped and malformed input", () => {
  const text = JSON.stringify(fixture.doc);
  for (const input of [text, text.replace('"schema"', '"sch\\u0065ma"'), "{broken"]) {
    const output = join(root, "missing-digest");
    const result = run(root, Buffer.from(input), output, []);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/--input-sha256 is required.*corpus-pilot-input-digest/);
    expect(existsSync(output)).toBe(false);
  }
});

test("separate split exports apply the same retained-span check as a combined export", () => {
  const input = join(root, "collision"), doc = pilotRepos(input, { collision: true });
  const bytes = Buffer.from(JSON.stringify(doc));
  for (const split of ["train", "validation", undefined]) {
    const output = join(root, `collision-${split}`);
    const result = run(input, bytes, output, ["--input-sha256", sha(bytes), ...(split ? ["--split", split] : [])]);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    expect(result.stderr).toMatch(/retained span crosses.*corpus-pilot-cluster/);
    expect(existsSync(output)).toBe(false);
  }
});

test("independent assemblies deliver identical bytes for every artifact", () => {
  const bytes = Buffer.from(JSON.stringify(fixture.doc)), second = join(root, "second");
  const result = run(root, bytes, second, ["--input-sha256", sha(bytes)]);
  expect(result.status, result.stderr).toBe(0);
  expect(artifacts(second)).toEqual(artifacts(out));
  for (const path of artifacts(out)) expect(readFileSync(join(second, path)).equals(file(path)), path).toBe(true);
  const trainOnly = join(root, "train-only");
  const single = run(root, bytes, trainOnly, ["--input-sha256", sha(bytes), "--split", "train"]);
  expect(single.status, single.stderr).toBe(0);
  const paths = artifacts(trainOnly);
  expect(paths.some((path) => path.includes("validation") || path.includes("fixture-dev"))).toBe(false);
  for (const path of paths.filter((name) => name.startsWith("releases/train/") || name.startsWith("objects/")))
    expect(readFileSync(join(trainOnly, path)).equals(file(path)), path).toBe(true);
});

test("refuse the producer's rust grammar when the plan pins another digest, and name both", () => {
  const pinned = `sha256:${"0dac1494" + "0".repeat(56)}`, doc = structuredClone(fixture.doc);
  doc.profile.grammars.rust = pinned;
  const lockBytes = Buffer.from(`${JSON.stringify({ schema: "graphlm_grammars_v1",
    grammars: { typescript: GRAMMAR_DIGESTS.typescript.slice(7), rust: pinned.slice(7) } }, null, 2)}\n`);
  const lock = join(root, "pinned-grammars.lock.json");
  writeFileSync(lock, lockBytes);
  doc.profile.grammarLockSha256 = sha(lockBytes);
  doc.profileSha256 = sha(`${JSON.stringify(doc.profile, null, 2)}\n`);
  const bytes = Buffer.from(JSON.stringify(doc)), output = join(root, "plan-pin");
  const result = run(root, bytes, output, ["--input-sha256", sha(bytes)], lock);
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(new RegExp(`rust.*${pinned.slice(7)}.*${GRAMMAR_DIGESTS.rust.slice(7)}.*corpus-pilot-grammar`));
  expect(existsSync(output)).toBe(false);
});

test("refuse a supplied grammar whose bytes are not the plan pin", () => {
  // The producer is checked first (ruling 5): this plan pins a rust digest the manifest does not hold, so the supplied
  // file is the candidate that must be hashed — and refused.
  const pinned = `sha256:${"0dac1494" + "0".repeat(56)}`, doc = structuredClone(fixture.doc);
  doc.profile.grammars.rust = pinned;
  const lockBytes = Buffer.from(`${JSON.stringify({ schema: "graphlm_grammars_v1",
    grammars: { typescript: GRAMMAR_DIGESTS.typescript.slice(7), rust: pinned.slice(7) } }, null, 2)}\n`);
  const lock = join(root, "supplied-grammars.lock.json");
  writeFileSync(lock, lockBytes);
  doc.profile.grammarLockSha256 = sha(lockBytes);
  doc.profileSha256 = sha(`${JSON.stringify(doc.profile, null, 2)}\n`);
  const bytes = Buffer.from(JSON.stringify(doc)), output = join(root, "wrong-grammar");
  const wrong = resolve("node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm");
  const result = run(root, bytes, output, ["--input-sha256", sha(bytes), "--grammar", `rust=${wrong}`], lock);
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(new RegExp(`rust.*${pinned.slice(7)}.*${GRAMMAR_DIGESTS.typescript.slice(7)}.*corpus-pilot-grammar`));
  expect(existsSync(output)).toBe(false);
});

test("refuse an absent grammar lock or one whose bytes are not the plan's lock", () => {
  const bytes = Buffer.from(JSON.stringify(fixture.doc)), output = join(root, "no-lock");
  const absent = run(root, bytes, output, ["--input-sha256", sha(bytes)], join(root, "absent.lock.json"));
  expect(absent.status).toBe(1);
  expect(absent.stderr).toMatch(/absent\.lock\.json.*corpus-pilot-grammar/);
  const other = join(root, "other.lock.json");
  writeFileSync(other, `${JSON.stringify({ schema: "graphlm_grammars_v1", grammars: {} })}\n`);
  const stale = run(root, bytes, output, ["--input-sha256", sha(bytes)], other);
  expect(stale.status).toBe(1);
  expect(stale.stderr).toMatch(/grammars\.lock\.json.*pins .*corpus-pilot-grammar/);
  expect(existsSync(output)).toBe(false);
});

test("aggregate two authorized repositories into one homogeneous release and bind the split index", () => {
  const handoff = read("handoff.json");
  const validator = new Ajv2020({ strict: true }).compile(read("schemas/pilot-handoff-v1.json"));
  expect(validator(handoff), JSON.stringify(validator.errors)).toBe(true);
  expect(handoff.input_sha256).toBe(sha(JSON.stringify(fixture.doc)));
  expect(handoff.grammar_pins).toEqual({ rust: { digest: GRAMMAR_DIGESTS.rust, source: "producer-manifest" },
    typescript: { digest: GRAMMAR_DIGESTS.typescript, source: "producer-manifest" } });
  expect(handoff.release_ids).toHaveLength(2);
  for (const split of ["train", "validation"]) {
    const release = manifest(split), index = handoff.release_index[split];
    expect(index).toHaveLength(1);
    expect(index[0].group).toMatchObject({ split, family_id: release.source_plan.family_id, permitted_use: "rehearsal" });
    expect(index[0].release_id).toBe(release.release_id);
    expect(index[0].source_plan_digest).toBe(release.body.source_plan);
    for (const receipt of ["build", "verify"])
      expect(read(`${releasePath(split)}/${receipt}-receipt.json`).body.input_sha256).toBe(handoff.input_sha256);
  }
  const train = manifest("train");
  expect(train.split_manifest.members).toEqual(["fixture-train:fixture-trainz-peer/main.ts", "fixture-train:prefix:1"]);
  expect(train.source_plan.inputs.map(({ raw_sha256 }: { raw_sha256: string }) => raw_sha256).sort())
    .toEqual([sha(prefix), fixture.doc.sources.find(({ repository }) => repository === "fixture-trainz-peer")!.sliceSha256].sort());
  expect(train.policies.byte_view).toBe("prefix-redacted");
  expect(read(`${releasePath("validation")}/build-receipt.json`).body.table_counts.assertions).toBe("1");
});

test("keep held-out and unauthorized identifiers and bytes outside all delivered artifacts", async () => {
  const forbidden = fixture.doc.sources.filter((row) => row.split === "test" || row.repository.endsWith("-restricted"));
  const needles = forbidden.flatMap((row) => {
    const donor = fixture.doc.repositories.find(({ id }) => id === row.repository)!;
    return [row.repository, row.id, `${row.family}:${row.id}`, row.gitBlob, row.rawSha256, donor.uri, donor.commit, donor.tree,
      donor.notices[0]!.sha256, `Offline conformance attribution for ${donor.id}`, row.split === "test" ? "testBlue" : "train_restrictedBlue"];
  });
  for (const path of artifacts(out)) for (const needle of needles) {
    expect(path, path).not.toContain(needle);
    expect(file(path).includes(needle), `${path} leaked ${needle}`).toBe(false);
  }
  const profile = await bindArrowProfile(out);
  for (const split of ["train", "validation"]) {
    const tables = decodeCorpusTables(profile, join(out, releasePath(split)), manifest(split).files);
    const json = JSON.stringify(tables, (_key, value) => typeof value === "bigint" ? String(value) : value);
    for (const needle of needles) expect(json).not.toContain(needle);
  }
});

test("redact original prefix lineage from the feature side while retaining legal attribution", () => {
  const train = manifest("train"), { doc, original } = fixture, donor = doc.repositories[0]!;
  const input = train.source_plan.inputs.find((row: { raw_sha256: string }) => row.raw_sha256 === sha(prefix));
  expect(input.source_ref).not.toContain(original.id);
  const path = input.uri.match(/^git:[0-9a-f]{40}:prefix:(.+)$/)?.[1];
  expect(path).toMatch(/^prefix\/\d+\.ts$/);
  for (const filePath of artifacts(out).filter((name) => !name.startsWith("notices/"))) for (const secret of
    [original.path, original.id, original.cloneCluster, original.gitBlob, original.rawSha256, donor.uri, donor.commit, donor.tree]) {
    expect(filePath).not.toContain(secret);
    expect(file(filePath).includes(secret), `${filePath} leaked ${secret}`).toBe(false);
  }
  expect(file("notices/fixture-train/NOTICE").toString()).toContain("fixture-train");
});

test("deliver synthetic Git membership separately from retained blobs in each split", () => {
  const train = manifest("train");
  const input = train.source_plan.inputs.find((row: { raw_sha256: string }) => row.raw_sha256 === sha(prefix));
  const version = train.source_versions.find((row: { source_ref: string }) => row.source_ref === input.source_ref);
  const path = input.uri.match(/^git:[0-9a-f]{40}:prefix:(.+)$/)?.[1];
  for (const split of ["train", "validation"]) {
    const retained = file(`objects/${split}.pack`), membership = file(`objects/${split}-membership.pack`);
    const list = ["--batch-all-objects", "--batch-check=%(objecttype) %(objectname)"];
    const blobs = openPilotPacks(join(root, `blobs-${split}`), retained);
    const members = openPilotPacks(join(root, `members-${split}`), membership);
    expect(blobs(...list).split("\n").sort()).toEqual(manifest(split).source_plan.inputs.map((row: { blob: string }) => `blob ${row.blob}`).sort());
    if (split === "validation") { expect(members(...list)).toBe(""); continue; }
    expect(members(...list).split("\n").map((line) => line.split(" ")[0]).sort()).toEqual(["commit", "tree", "tree"]);
    expect(members("-p", version.source_version)).toMatch(new RegExp(`^tree ${input.tree}\\n(?!parent )`));
    const combined = openPilotPacks(join(root, "combined"), retained, membership);
    expect(combined("-t", input.tree)).toBe("tree");
    expect(combined("-s", `${version.source_version}:${path}`)).toBe(String(prefix.length));
    expect(combined("-p", `${version.source_version}:${path}`)).toBe(prefix.toString().trimEnd());
  }
});
