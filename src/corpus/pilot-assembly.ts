import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bindArrowProfile } from "./arrow.js";
import { loadLock } from "./contract-assets.js";
import { digestFor } from "./identity.js";
import { pilotParsers } from "./pilot-ast.js";
import { resolvePilotGrammars } from "./pilot-grammar.js";
import { pilotBlobPack, pilotMembershipPack, type MembershipObject } from "./pilot-objects.js";
import { readPilotPolicy, verifyRetainedSpans } from "./pilot-policy.js";
import { sha } from "./pilot-plan.js";
import { writeJson, writePilotRelease } from "./pilot-release.js";
import { admitPilotPlan, type ExportSplit, type PilotGroupKey } from "./source-profiles.js";

interface AssemblyArgs {
  root: string; input: string; plan: string; policy: string; out: string;
  purpose: string; splits: string[]; expectedSha256?: string; extractor: string;
  grammarFiles?: string[]; grammarLockFile?: string;
}
type Role = "release" | "receipt" | "frozen-fragment" | "source-object-pack" | "schema" | "catalogue" | "ledger";
interface IndexEntry { group: PilotGroupKey; release_id: string; source_plan_digest: string; }
export async function assemblePilot(args: AssemblyArgs) {
  const { root, input, plan, policy, out, purpose, splits, expectedSha256, extractor } = args;
  if (existsSync(out)) throw new Error(`--out: ${out} already exists`);
  const lock = loadLock(root);
  const upstream = (path: string) => lock.files.find((file) => file.upstream === path)!.vendored;
  const sourceSchema = readFileSync(join(root, upstream("schemas/source-plan-v1.json")));
  const policyBytes = readFileSync(policy), parsedPolicy = readPilotPolicy(policyBytes), policyDigest = sha(policyBytes);
  const admitted = admitPilotPlan({ planBytes: readFileSync(plan), schemaBytes: sourceSchema, inputDir: input,
    artifactDir: dirname(plan), purpose, splits, expectedSha256, exclusions: [policyDigest] });
  verifyRetainedSpans(parsedPolicy, admitted.retainedGroups);
  const grammars = resolvePilotGrammars({ root, languages: [...new Set(admitted.groups.flatMap(({ sources }) => sources.map(({ language }) => language)))],
    grammars: admitted.plannerGrammars, lockSha256: admitted.grammarLockSha256, grammarFiles: args.grammarFiles, grammarLockFile: args.grammarLockFile });
  const parsers = await pilotParsers(grammars, admitted, extractor);
  let stage: string | undefined;
  try {
    mkdirSync(dirname(out), { recursive: true });
    const dir = stage = mkdtempSync(join(dirname(out), ".pilot-stage-"));
    const files = new Map<string, { role: Role; path: string; bytes: string; sha256: string }>();
    const record = (path: string, role: Role, bytes: Buffer) => {
      const entry = { role, path, bytes: String(bytes.length), sha256: sha(bytes) };
      files.set(path, entry);
      return entry;
    };
    const put = (path: string, role: Role, bytes: Buffer) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), bytes, { flag: "wx" });
      return record(path, role, bytes);
    };
    const putExisting = (path: string, role: Role) => record(path, role, readFileSync(join(dir, path)));
    const releaseSchema = readFileSync(join(root, "contracts/engram-corpus-release-v1.json"));
    const handoffSchema = readFileSync(join(root, "contracts/pilot-handoff-v1.json"));
    put("schemas/source-plan-v1.json", "schema", sourceSchema);
    put("schemas/engram-corpus-release-v1.json", "schema", releaseSchema);
    put("schemas/pilot-handoff-v1.json", "schema", handoffSchema);
    put("licenses/LICENSE-CONTRACTS", "ledger", readFileSync(join(root, "tests/fixtures/corpus/l04/LICENSE-CONTRACTS")));
    put("boilerplate-policy.json", "ledger", policyBytes);
    const profilePath = "schemas/engram-corpus-arrow-v1.json";
    const profileEntry = put(profilePath, "schema", readFileSync(join(root, upstream(profilePath))));
    writeJson(join(dir, "inventory.json"), [{ path: profilePath, bytes: Number(profileEntry.bytes), sha256: profileEntry.sha256.slice(7) }]);
    putExisting("inventory.json", "catalogue");
    const arrow = await bindArrowProfile(dir);
    const build = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string;
    const release_index: Record<ExportSplit, IndexEntry[]> = { train: [], validation: [] };
    const release_ids: string[] = [], splitDigests: string[] = [], catalogues: string[] = [], coverage: string[] = [];
    const kitInventory: { path: string; bytes: number; sha256: string; release_id: string; logical_state_digest: unknown }[] = [];
    const packs: Record<ExportSplit, Map<string, Buffer>> = { train: new Map(), validation: new Map() };
    const membership: Record<ExportSplit, Map<string, MembershipObject>> = { train: new Map(), validation: new Map() };
    for (const entry of admitted.groups) {
      const { group } = entry, path = `releases/${group.split}/${group.family_id}`;
      const result = await writePilotRelease({ dir: join(dir, path), profile: arrow, entry, admitted, parsers, build, policyDigest });
      const { manifest } = result;
      release_ids.push(manifest.release_id);
      splitDigests.push(manifest.body.split_manifest as string);
      catalogues.push(result.catalogue);
      coverage.push(result.coverage);
      release_index[group.split].push({ group, release_id: manifest.release_id, source_plan_digest: manifest.body.source_plan as string });
      const manifestFile = putExisting(`${path}/manifest.json`, "release");
      kitInventory.push({ path: `../${manifestFile.path}`, bytes: Number(manifestFile.bytes),
        sha256: manifestFile.sha256.slice(7), release_id: manifest.release_id,
        logical_state_digest: manifest.body.logical_state_digest });
      putExisting(`${path}/build-receipt.json`, "receipt");
      putExisting(`${path}/verify-receipt.json`, "receipt");
      putExisting(`${path}/frozen-fragments.json`, "frozen-fragment");
      for (const file of manifest.files) putExisting(`${path}/${file.path}`, "release");
      for (const source of entry.sources) packs[group.split].set(source.blob, source.bytes);
      for (const [oid, object] of entry.membership) membership[group.split].set(oid, object);
      for (const notice of entry.notices) put(notice.artifact, "ledger", notice.bytes);
    }
    for (const split of ["train", "validation"] as const) {
      if (!release_index[split].length) continue;
      put(`objects/${split}.pack`, "source-object-pack", pilotBlobPack(packs[split]));
      put(`objects/${split}-membership.pack`, "source-object-pack", pilotMembershipPack(membership[split]));
    }
    put("kit/inventory.json", "catalogue", Buffer.from(`${JSON.stringify(kitInventory, null, 2)}\n`));
    const handoff = {
      schema: "engram_corpus_handoff_v1", stage: "pilot-source-plan", issuer: "@sentropic/engram", build,
      authority_ref: "engram.producer", scope_ref: "graphlm-l11", purpose_ref: purpose, release_ids, release_index,
      profile_digest: arrow.profileDigest, envelope_schema_digest: sha(releaseSchema), handoff_schema_digest: sha(handoffSchema),
      input_plan_schema_digest: sha(sourceSchema), input_schema: admitted.inputSchema, input_sha256: admitted.inputSha256,
      source_plan_digest: digestFor("engram-corpus/pilot-index/v1", release_index),
      split_digest: digestFor("engram-corpus/pilot-splits/v1", splitDigests),
      fragment_catalog_digest: digestFor("engram-corpus/pilot-catalogues/v1", catalogues),
      coverage_digest: digestFor("engram-corpus/pilot-coverage/v1", coverage),
      source_profile_sha256: admitted.profileSha256, byte_to_token: admitted.byteToToken, policy_digest: policyDigest,
      grammar_pins: Object.fromEntries([...grammars].map(([language, grammar]) => [language, { digest: grammar.digest, source: grammar.source }])),
      template_pins: [], mapping_pins: [], files: [...files.values()].sort((a, b) => a.path < b.path ? -1 : 1),
    };
    writeJson(join(dir, "handoff.json"), handoff);
    if (existsSync(out)) throw new Error(`--out: ${out} already exists`);
    renameSync(dir, out);
    return { sha256: sha(readFileSync(join(out, "handoff.json"))), release_ids };
  } finally {
    if (stage) rmSync(stage, { recursive: true, force: true });
    for (const { parser } of parsers.values()) parser.delete();
  }
}
