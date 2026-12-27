import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { bindArrowProfile } from "./arrow.js";
import { backendGroundModuleUrl } from "./backend-ground.js";
import { stageKitTree, type CorpusInventoryEntry } from "./contract-assets.js";
import { BACKEND_PREDICATE, validateBackendTemplate } from "./edits.js";
import { configurationPins, PRODUCER } from "./fragment-input.js";
import { digestFor, parseStrictJson } from "./identity.js";
import { verifyPairDelivery, type PairEntryRef, type PairGroup } from "./paired-handoff.js";
import { pairReleaseModuleUrl, writePairReleases, type PairRevision } from "./pair-release.js";
import { rawSha256 } from "./verify-row-tables.js";

type Split = "train" | "validation";
type RevisionFile = { path: string; fixture: string; entityPath?: string };
type Lineage = { split: Split; familyId: string; scopeRef: string; entry: PairEntryRef; a: RevisionFile[]; b: RevisionFile[] };
type PairSpec = { permitted_use: string; cutoffRef: string; lineages: Lineage[] };
type ReleaseIndex = Record<Split, { group: Omit<PairGroup, "split"> & { split: Split }; release_id: string; source_plan_digest: string }[]>;
const sides = ["a", "b"] as const;
const indexDomain = "engram-corpus/pilot-index/v1";
const segment = (name: string) => typeof name === "string" && /^[a-zA-Z0-9_-]+$/.test(name);
const gitPath = (path: string) => typeof path === "string" && path.split("/").every((part) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part));
const json = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

function buildRevisions(dir: string, fixture: string, lineage: Lineage) {
  mkdirSync(dir);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const date = "2026-12-25T00:00:00Z", name = "Engram Fixture", email = "fixture@engram.invalid";
  function git(args: string[], input?: Buffer | string) {
    return execFileSync("git", args, { cwd: dir, input, env: { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: name, GIT_COMMITTER_NAME: name,
      GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email } }).toString("ascii").trim();
  }
  git(["init", "-q", "--bare", "--object-format=sha1", "--template="]);
  function build(side: "a" | "b", parent?: string): PairRevision {
    const files = lineage[side];
    if (!Array.isArray(files) || files.length === 0 || new Set(files.map(({ path }) => path)).size !== files.length)
      throw new Error(`Invalid source list for ${lineage.familyId}/${side}`);
    const blobs = files.map(({ path, fixture: file, entityPath }) => {
      if (!gitPath(path) || !gitPath(file) || (entityPath !== undefined && !files.some((item) => item.path === entityPath)))
        throw new Error(`Invalid fixture path for ${lineage.familyId}/${side}`);
      const location = realpathSync(join(fixture, file));
      if (relative(fixture, location).split(sep)[0] === "..") throw new Error(`Fixture leaves the spec directory: ${file}`);
      const bytes = readFileSync(location);
      return { path, entityPath, bytes, blob: git(["hash-object", "-w", "--stdin"], bytes) };
    });
    git(["read-tree", "--empty"]);
    git(["update-index", "-z", "--index-info"], blobs.map(({ path, blob }) => `100644 ${blob}\t${path}\0`).join(""));
    const tree = git(["write-tree"]);
    const commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `Conformance revision ${side}`]);
    return { commit, sources: blobs.map((blob) => ({ ...blob, tree, source_ref: `${lineage.scopeRef}:${blob.path}`, start: 0, end: blob.bytes.length })) };
  }
  const a = build("a");
  return { a, b: build("b", a.commit) };
}

function catalogue(root: string, dir = root): { path: string; sha256: string; bytes: string }[] {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return catalogue(root, path);
    const bytes = readFileSync(path);
    return [{ path: relative(root, path).split(sep).join("/"), sha256: rawSha256(bytes), bytes: String(bytes.length) }];
  });
}

/** Build and verify the fixture in a staging directory before publishing it. */
export async function assemblePair({ root, spec, pin, out }: { root: string; spec: string; pin: string; out: string }) {
  out = resolve(out);
  if (existsSync(out)) throw new Error(`--out already exists: ${out}`);
  const input = readFileSync(spec), template = readFileSync(pin, "utf8");
  const plan = parseStrictJson(new TextDecoder("utf-8", { fatal: true }).decode(input)) as PairSpec;
  const templatePin = validateBackendTemplate(template);
  if (plan?.permitted_use !== "conformance" || !Array.isArray(plan.lineages) || plan.lineages.length !== 2 ||
      !plan.lineages.every((lineage) => ["train", "validation"].includes(lineage?.split) && segment(lineage.familyId) && segment(lineage.scopeRef)))
    throw new Error("Expected two conformance lineages with safe family and scope names");
  const fixture = realpathSync(dirname(spec));
  mkdirSync(dirname(out), { recursive: true });
  const stage = mkdtempSync(join(dirname(out), ".pair-stage-"));
  try {
    const pairDir = join(stage, "c08"), input_sha256 = rawSha256(input);
    mkdirSync(pairDir);
    writeFileSync(join(pairDir, "pair-set.json"), input);
    const kitDir = join(stage, "kit"), scratch = join(stage, ".build");
    mkdirSync(kitDir);
    mkdirSync(scratch);
    const assets = stageKitTree({ repoRoot: root, kitDir });
    const profile = await bindArrowProfile(kitDir);
    json(join(kitDir, "backend-pin.json"), templatePin);
    // In the CLI both producer modules resolve to the same executable bundle.
    const producerModules = new Set([pairReleaseModuleUrl, backendGroundModuleUrl]);
    const extractor = digestFor("engram-corpus/c08-extractor/v1",
      Array.from(producerModules, (url) => rawSha256(readFileSync(new URL(url)))));
    const pins = { extractor, grammar: digestFor("engram-corpus/typescript-parser/v1", ts.version), ...configurationPins({}), model: null, prompt: null };
    const built = plan.lineages.map((lineage, i) => {
      const revisions = buildRevisions(join(scratch, `git-${i}`), fixture, lineage);
      const releases = writePairReleases({ ...lineage, ...revisions, dir: join(scratch, `release-${i}`),
        profile, pins, template, cutoffRef: plan.cutoffRef });
      const withdrawId = releases.b.tables.assertions?.find((row) =>
        row.predicate === BACKEND_PREDICATE && row.subject_id === lineage.entry.object_entity_id)?.assertion_id;
      if (typeof withdrawId !== "string") throw new Error(`Missing B withdrawal support in ${lineage.familyId}`);
      return { ...lineage, releases, withdraw: { side: "b" as const, assertion_id: withdrawId } };
    });
    const pair = verifyPairDelivery(built.map(({ entry, releases, withdraw }) => ({ ...releases, profile, pin: templatePin, entry, withdraw })));
    const inventory: (CorpusInventoryEntry & { release_id: string; logical_state_digest: unknown })[] = [];
    const indexes = {} as Record<(typeof sides)[number], ReleaseIndex>;
    mkdirSync(join(stage, "sides"));
    for (const side of sides) {
      const dir = join(pairDir, side);
      cpSync(join(kitDir, "schemas"), join(dir, "schemas"), { recursive: true });
      const release_index: ReleaseIndex = indexes[side] = { train: [], validation: [] };
      for (const { split, familyId, releases } of built) {
        const { manifest, dir: releaseDir, tables } = releases[side];
        const path = `releases/${split}/${familyId}`, destination = join(dir, path);
        mkdirSync(dirname(destination), { recursive: true });
        renameSync(releaseDir, destination);
        const label = split === "train" ? "train" : "dev";
        const { group, release_id, source_plan_digest } = pair[label][side];
        release_index[split].push({ group: { ...group, split }, release_id, source_plan_digest });
        const bytes = readFileSync(join(destination, "manifest.json"));
        inventory.push({ path: `c08/${side}/${path}/manifest.json`, bytes: bytes.length, sha256: rawSha256(bytes).slice(7),
          release_id, logical_state_digest: manifest.body.logical_state_digest });
        json(join(stage, "sides", `${label}-${side}.json`), { manifest, tables });
      }
      const canonicalIndex = Buffer.from(canonicalBytes(release_index), "utf8");
      const preimage = Buffer.concat([Buffer.from(`${indexDomain}\0`, "utf8"), canonicalIndex]);
      writeFileSync(join(dir, "release-index.canonical.json"), canonicalIndex);
      writeFileSync(join(dir, "source-plan.preimage"), preimage);
      json(join(dir, "handoff.json"), { schema: "engram_corpus_conformance_handoff_v1", producer: PRODUCER,
        permitted_use: "conformance", input_sha256, release_index,
        release_ids: Object.values(release_index).flat().map(({ release_id }) => release_id),
        source_plan_digest: rawSha256(preimage), profile_digest: profile.profileDigest, files: catalogue(dir) });
    }
    writeFileSync(join(stage, "release-index.canonical.json"), canonicalBytes(indexes));
    json(join(kitDir, "inventory.json"), [...assets, ...inventory]);
    rmSync(scratch, { recursive: true, force: true });
    json(join(pairDir, "paired-handoff.json"), {
      input_sha256, issuer: PRODUCER, release_ids: inventory.map(({ release_id }) => release_id),
      ...pair, files: catalogue(stage),
    });
    if (existsSync(out)) throw new Error(`--out already exists: ${out}`);
    renameSync(stage, out);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
