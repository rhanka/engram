import { isUtf8 } from "node:buffer";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { openPilotRepository, pilotBlob, pilotNotices, sourcePath } from "./pilot-git.js";
import { prefixMembership, type MembershipObject } from "./pilot-objects.js";
import { readPilotPlan, refuse, sha, PILOT_SCHEMA, type Language, type PilotPlan, type PilotRepository, type PilotSource } from "./pilot-plan.js";
import type { ClosedSourceInput, CommittedPlanVersion, SourceByteView } from "./sources.js";

export type ExportSplit = "train" | "validation";
export interface PilotGroupKey { family_id: string; split: ExportSplit; cutoff_ref: string; permitted_use: string; exclusions: string[]; }
export interface PilotSourceView extends SourceByteView { repository: string; language: Language; view: "base" | "prefix"; }
export interface PilotGroup {
  group: PilotGroupKey; scopeRef: string; purpose: string; inputs: ClosedSourceInput[];
  sources: PilotSourceView[]; versions: CommittedPlanVersion[]; notices: { artifact: string; bytes: Buffer }[];
  membership: Map<string, MembershipObject>;
}
export interface PilotAdmission {
  inputSchema: typeof PILOT_SCHEMA; inputSha256: string; groups: PilotGroup[]; retainedGroups: PilotGroup[];
  profileSha256: string; plannerGrammars: PilotPlan["profile"]["grammars"]; grammarLockSha256: string; byteToToken: PilotPlan["byteToToken"];
}
export interface AdmitPilotPlanArgs {
  planBytes: Buffer; schemaBytes: Buffer; expectedSha256?: string; inputDir: string; artifactDir: string;
  purpose: string; splits: readonly string[]; exclusions?: readonly string[];
}
function readPrefix(dir: string, source: PilotSource): Buffer {
  try {
    const root = realpathSync(dir);
    const path = resolve(root, source.artifact), actual = realpathSync(path);
    const rel = relative(root, actual);
    if (actual !== path || isAbsolute(rel) || rel.startsWith("../") || !lstatSync(actual).isFile())
      throw new Error("artifact escapes permitted path");
    if (lstatSync(actual).size !== source.byteRange[1] || source.byteRange[1] > 32 * 1024 * 1024)
      throw new Error("artifact length differs or exceeds the read limit");
    return readFileSync(actual);
  } catch { return refuse("slice", source.id, `cannot read permitted prefix ${source.artifact}`); }
}
function admitSource(args: AdmitPilotPlanArgs, repo: PilotRepository, source: PilotSource, cwd: string, group: PilotGroup, cluster: string): void {
  const { language, view } = source;
  const original = pilotBlob(cwd, repo, source.id, source.path, view === "base" ? source.gitBlob : undefined, "blob");
  const bytes = view === "base" ? original : readPrefix(args.artifactDir, source);
  if (!isUtf8(bytes) || bytes.length !== source.byteRange[1] || sha(bytes) !== source.sliceSha256)
    refuse("slice", source.id, "permitted bytes do not match the UTF-8 range and slice digest");
  if (view === "prefix" && !original.subarray(0, bytes.length).equals(bytes))
    refuse("slice", source.id, "permitted bytes are not a prefix of the pinned blob");
  if (view === "base" && (source.rawSha256 !== source.sliceSha256))
    refuse("blob", source.id, "base bytes do not match the declared blob and raw digest");
  const ordinal = group.inputs.length + 1;
  const path = view === "base" ? source.path : `prefix/${ordinal}.${language === "rust" ? "rs" : "ts"}`;
  const source_ref = `${group.scopeRef}:${view === "base" ? source.id : `prefix:${ordinal}`}`;
  const { tree, blob, commit } = view === "base" ? { tree: repo.tree, blob: source.gitBlob, commit: repo.commit }
    : prefixMembership(path, bytes, group.membership);
  const uri = view === "base" ? `git:${commit}:${repo.uri}#${path}` : `git:${commit}:prefix:${path}`;
  group.inputs.push({ source_ref, uri, tree, blob, raw_sha256: source.sliceSha256, dedup_clusters: [cluster] });
  group.versions.push({ source_ref, source_version: commit, tree, blob });
  group.sources.push({ source_ref, path, repository: repo.id, language, view, tree, blob, bytes, start: 0, end: bytes.length });
}
const splitOf = (split: "train" | "dev"): ExportSplit => split === "dev" ? "validation" : "train";
export function admitPilotPlan(args: AdmitPilotPlanArgs): PilotAdmission {
  const plan = readPilotPlan(args.planBytes, args.schemaBytes, args.expectedSha256);
  if (!args.splits.length || new Set(args.splits).size !== args.splits.length || args.splits.some((s) => s !== "train" && s !== "validation"))
    refuse("split", args.splits.join(","), "pilot exports authorize train and validation only");
  if (args.purpose !== "graphlm-pilot" && args.purpose !== "rehearsal") refuse("purpose", args.purpose, "unknown export purpose");
  for (const source of plan.sources) {
    sourcePath(source.path, source.id);
    if (source.artifact !== join("features", source.split, source.id) ||
        !source.path.endsWith(source.language === "rust" ? ".rs" : ".ts"))
      refuse("path", source.id, "artifact or language disagrees with the source path and split");
    if (source.view === "base" && source.rawSha256 !== source.sliceSha256)
      refuse("slice", source.id, "base view must carry the full blob digest");
  }

  const repos = new Map(plan.repositories.map((repo) => [repo.id, repo]));
  const cwd = new Map<string, string>(), notices = new Map<string, PilotGroup["notices"]>();
  for (const repo of repos.values()) {
    const dir = openPilotRepository(args.inputDir, repo);
    cwd.set(repo.id, dir);
    notices.set(repo.id, pilotNotices(dir, repo));
  }
  const groups = new Map<string, PilotGroup>(), clusterAliases = new Map<string, string>();
  const exclusions = [...new Set(args.exclusions ?? [])].sort();
  const sources = [...plan.sources].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const source of sources) {
    if (source.split === "test") continue;
    const repo = repos.get(source.repository)!;
    if (repo.permittedUse !== args.purpose) continue;
    const split = splitOf(source.split);
    const group = { family_id: repo.family, split, cutoff_ref: repo.cutoff, permitted_use: repo.permittedUse, exclusions };
    const key = JSON.stringify(group);
    let entry = groups.get(key);
    if (!entry) {
      entry = { group, scopeRef: repo.family, purpose: args.purpose, inputs: [], sources: [], versions: [], notices: [], membership: new Map() };
      groups.set(key, entry);
    }
    if (!entry.sources.some((s) => s.repository === repo.id)) entry.notices.push(...notices.get(repo.id)!);
    // The planner names clusters after donor paths. Publish a permitted-view digest as the cluster handle.
    const cluster = clusterAliases.get(source.cloneCluster) ?? source.sliceSha256;
    clusterAliases.set(source.cloneCluster, cluster);
    admitSource(args, repo, source, cwd.get(repo.id)!, entry, cluster);
  }
  const ordered = [...groups.values()].sort((a, b) => a.group.split < b.group.split ? -1 : a.group.split > b.group.split ? 1 :
    a.group.family_id < b.group.family_id ? -1 : a.group.family_id > b.group.family_id ? 1 : 0);
  const selected = ordered.filter(({ group }) => args.splits.includes(group.split));
  for (const split of args.splits) if (!selected.some((entry) => entry.group.split === split))
    refuse("purpose", split, `no sources are permitted for ${args.purpose}`);
  return { inputSchema: PILOT_SCHEMA, inputSha256: sha(args.planBytes), groups: selected, retainedGroups: ordered, profileSha256: plan.profileSha256,
    plannerGrammars: plan.profile.grammars, grammarLockSha256: plan.profile.grammarLockSha256, byteToToken: plan.byteToToken };
}
