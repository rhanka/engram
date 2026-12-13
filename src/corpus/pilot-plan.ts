import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parseStrictJson } from "./identity.js";

export const PILOT_SCHEMA = "graphlm_source_plan_v1";
export const PILOT_SCHEMA_SHA256 = "sha256:f30de83684fa142f8132cb0ade7a442aebb8c5038163fc2bacd8d091fbe42e87";
const TOKENIZER_REVISION = "f8027fd0eaeea54caa13c31d31b9fdc459c38b49";
const TOKENIZER_SHA256 = "sha256:9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c";
export const sha = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
export type Language = "typescript" | "rust";
export type Split = "train" | "dev" | "test";
type Permission = "graphlm-pilot" | "rehearsal";
export interface PilotRepository {
  id: string; uri: string; commit: string; tree: string; committedAt: string; cutoff: string; split: Split;
  family: string; license: string; permittedUse: Permission;
  notices: { path: string; gitBlob: string; sha256: string; artifact: string }[];
  lineage: { relation: "fork" | "mirror" | "renamed" | "generated"; repository: string }[];
}
interface PilotSourceCommon {
  id: string; repository: string; split: Split; path: string; language: Language; artifact: string;
  byteRange: [0, number]; sliceSha256: string; family: string; cloneCluster: string;
}
export type PilotSource = PilotSourceCommon & (
  { view: "base"; gitBlob: string; rawSha256: string } | { view: "prefix" }
);
export interface PilotPlan {
  schema: typeof PILOT_SCHEMA;
  cutoffs: Record<Split, string>;
  profile: { schemaSha256: string; grammars: Record<Language, string>; grammarLockSha256: string };
  profileSha256: string;
  byteToToken: { tokenizerRevision: string; tokenizerSha256: string; encoding: string; span: string; interval: string; flags: string };
  repositories: PilotRepository[];
  families: { id: string; split: Split; repositories: string[] }[];
  cloneClusters: { id: string; sources: string[]; matches: string[] }[];
  splits: Record<Split, Record<"families" | "repositories" | "sources", number>>;
  sources: PilotSource[];
  exclusions: Record<string, number>;
}
type Cause = "schema" | "input-digest" | "profile" | "tokenizer" | "counts" | "assignment" | "cluster" | "split" | "purpose"
  | "repo" | "uri" | "commit" | "tree" | "notice" | "path" | "blob" | "slice" | "grammar" | "policy";
export class PilotPlanError extends Error {
  constructor(readonly code: `corpus-pilot-${Cause}`, readonly ref: string, detail: string) {
    super(`${ref}: ${detail} [${code}]`);
    this.name = "PilotPlanError";
  }
}
export function refuse(cause: Cause, ref: string, detail: string): never {
  throw new PilotPlanError(`corpus-pilot-${cause}`, ref, detail);
}
let validate: ReturnType<Ajv2020["compile"]> | undefined;
export function readPilotPlan(planBytes: Buffer, schemaBytes: Buffer, expectedSha256?: string): PilotPlan {
  if (!expectedSha256) refuse("input-digest", "source-plan", "--input-sha256 is required");
  if (sha(planBytes) !== expectedSha256) refuse("input-digest", "source-plan", `expected ${expectedSha256}`);
  if (sha(schemaBytes) !== PILOT_SCHEMA_SHA256) refuse("schema", "source-plan schema", "published schema pin differs");
  let doc: unknown;
  try {
    if (!isUtf8(planBytes)) refuse("schema", "source-plan", "invalid UTF-8");
    doc = parseStrictJson(planBytes.toString("utf8"));
  } catch (e) { refuse("schema", "source-plan", e instanceof Error ? e.message : String(e)); }
  if (!validate) {
    const ajv = new Ajv2020({ strict: true });
    addFormats(ajv, ["date-time"]);
    validate = ajv.compile(JSON.parse(schemaBytes.toString("utf8")));
  }
  if (!validate(doc)) refuse("schema", "source-plan", validate.errors?.map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ") ?? "invalid");
  const plan = doc as PilotPlan;
  if (plan.profile.schemaSha256 !== PILOT_SCHEMA_SHA256 || plan.profileSha256 !== sha(`${JSON.stringify(plan.profile, null, 2)}\n`))
    refuse("profile", "source-plan", "schemaSha256 or profileSha256 differs");
  if (plan.byteToToken.tokenizerRevision !== TOKENIZER_REVISION || plan.byteToToken.tokenizerSha256 !== TOKENIZER_SHA256)
    refuse("tokenizer", "source-plan", "byte-to-token revision or digest differs from the L11 donor pin");
  checkAssignments(plan);
  return plan;
}

function unique<T extends { id: string }>(rows: T[]): Map<string, T> {
  const ids = new Map<string, T>();
  for (const row of rows) {
    if (ids.has(row.id)) refuse("assignment", row.id, "identifier occurs twice");
    ids.set(row.id, row);
  }
  return ids;
}
function checkAssignments(plan: PilotPlan): void {
  const repos = unique(plan.repositories), families = unique(plan.families), sources = unique(plan.sources), clusters = unique(plan.cloneClusters);
  const exact = new Map<string, PilotSource>();
  for (const family of families.values()) for (const id of family.repositories) {
    const repo = repos.get(id);
    if (repo?.family !== family.id || repo.split !== family.split) refuse("assignment", id, `does not join family ${family.id}`);
  }
  for (const repo of repos.values()) {
    if (!families.get(repo.family)?.repositories.includes(repo.id)) refuse("assignment", repo.id, `missing family ${repo.family}`);
    // The pinned schema requires YYYY-MM-DDTHH:mm:ssZ for all three timestamps.
    if (repo.cutoff !== plan.cutoffs[repo.split] || repo.committedAt > repo.cutoff) refuse("assignment", repo.id, "commit exceeds or disagrees with split cutoff");
    for (const edge of repo.lineage) {
      const parent = repos.get(edge.repository);
      if (!parent || parent.split !== repo.split || parent.family !== repo.family)
        refuse("assignment", repo.id, `${edge.relation} parent ${edge.repository} is missing or crosses its family/split`);
    }
  }
  for (const source of sources.values()) {
    const repo = repos.get(source.repository);
    if (!repo || repo.family !== source.family || repo.split !== source.split || source.id !== `${repo.id}/${source.path}`)
      refuse("assignment", source.id, "does not join its repository, family, split and path");
    if (!clusters.get(source.cloneCluster)?.sources.includes(source.id)) refuse("cluster", source.id, `missing cluster ${source.cloneCluster}`);
    const same = exact.get(source.sliceSha256);
    if (same && (same.split !== source.split || same.cloneCluster !== source.cloneCluster))
      refuse("cluster", source.id, `exact duplicate of ${same.id} crosses a split or declared cluster`);
    exact.set(source.sliceSha256, source);
  }
  for (const cluster of clusters.values()) {
    const split = sources.get(cluster.sources[0]!)?.split;
    if (!cluster.sources.includes(cluster.id)) refuse("cluster", cluster.id, "representative is missing");
    for (const id of cluster.sources) {
      const source = sources.get(id);
      if (source?.cloneCluster !== cluster.id || source.split !== split) refuse("cluster", id, `missing or crossing member of ${cluster.id}`);
    }
  }
  for (const split of ["train", "dev", "test"] as const) {
    for (const key of ["families", "repositories", "sources"] as const) {
      const actual = plan[key].filter((item) => item.split === split).length;
      if (actual !== plan.splits[split][key]) refuse("counts", `${split}.${key}`, `declared ${plan.splits[split][key]}, observed ${actual}`);
    }
  }
}
