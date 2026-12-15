// Corpus source bytes: committed-plan validation (plan/11 P03).
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { digestFor, parseStrictJson } from "./identity.js";
import { prefixMembership, type MembershipObject } from "./pilot-objects.js";
const sha256Hex = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");
export interface CommittedPlanInput { source_ref: string; uri: string; tree: string; blob: string; raw_sha256: string; dedup_clusters: string[]; }
export interface CommittedPlanVersion { source_ref: string; source_version: string; tree: string; blob: string; }
export interface CommittedPlanPins { extractor: string; grammar: string; profile: string; }
export interface CommittedPlanInner { scope_ref: string; purpose_ref: string; permitted_use: string; family_id: string; split: string; cutoff_ref: string; grouping: string; exclusions: string[]; inputs: CommittedPlanInput[]; }
export interface CommittedPlanDoc { schema: "engram_corpus_committed_plan_v1"; plan: CommittedPlanInner; source_versions: CommittedPlanVersion[]; notice_sha256: string; cutoff_utc: string; producer_pins: CommittedPlanPins; }
export interface CommittedPlanGit {
  commitTree(repoDir: string, commit: string): string;
  commitTime(repoDir: string, commit: string): string;
  treeEntry(repoDir: string, tree: string, path: string): { mode: string; blob: string } | null;
  readBlob(repoDir: string, blob: string): Buffer;
}
export interface SourceByteView { source_ref: string; path: string; tree: string; blob: string; bytes: Buffer; start: number; end: number; }
export interface ClosedSourceInput { source_ref: string; uri: string; tree: string; blob: string; raw_sha256: string; dedup_clusters: string[]; }
export interface AdmittedSourceBytes { inputs: ClosedSourceInput[]; sources: SourceByteView[]; }
export interface AdmittedCommittedPlan extends AdmittedSourceBytes { inputSchema: "engram_corpus_committed_plan_v1"; inputSha256: string; cutoffUtc: string; planSplit: string; familyId: string; producerPins: CommittedPlanPins; }
export interface AdmitCommittedPlanArgs<T> { planText: string; repoDir: string; purpose: string; split: string; notice: string | Buffer; git?: CommittedPlanGit; extractor: (admitted: AdmittedCommittedPlan) => T; prefixes?: ReadonlyMap<string, number>; }
export class CommittedPlanError extends Error {
  constructor(readonly code: string, readonly sources: string[], detail: string) { super(`${sources.join(",")}: ${detail} [${code}]`); this.name = "CommittedPlanError"; }
}
const DIGEST = /^sha256:[0-9a-f]{64}$/; const OID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0; const isOid = (v: unknown): v is string => typeof v === "string" && OID.test(v);
const isDigest = (v: unknown): v is string => typeof v === "string" && DIGEST.test(v);
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr) && new Set(v as string[]).size === (v as string[]).length;
const keysOk = (v: unknown, want: string[]): v is Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const ks = Object.keys(v);
  return ks.length === want.length && want.every((k) => ks.includes(k));
};
function inputOk(v: unknown): boolean {
  if (!keysOk(v, ["source_ref", "uri", "tree", "blob", "raw_sha256", "dedup_clusters"])) return false;
  const r = v as Record<string, unknown>;
  return isStr(r["source_ref"]) && isStr(r["uri"]) && isOid(r["tree"]) && isOid(r["blob"]) && isDigest(r["raw_sha256"]) && strs(r["dedup_clusters"]);
}
function versionOk(v: unknown): boolean {
  if (!keysOk(v, ["source_ref", "source_version", "tree", "blob"])) return false;
  const r = v as Record<string, unknown>;
  return isStr(r["source_ref"]) && isOid(r["source_version"]) && isOid(r["tree"]) && isOid(r["blob"]);
}
// Closed shape of the committed plan: the hand-written check the Ajv guard proves equal to the schema file.
export function committedPlanShapeOk(doc: unknown): boolean {
  if (!keysOk(doc, ["schema", "plan", "source_versions", "notice_sha256", "cutoff_utc", "producer_pins"])) return false;
  const r = doc as Record<string, unknown>;
  if (r["schema"] !== "engram_corpus_committed_plan_v1") return false;
  if (!keysOk(r["plan"], ["scope_ref", "purpose_ref", "permitted_use", "family_id", "split", "cutoff_ref", "grouping", "exclusions", "inputs"])) return false;
  const p = r["plan"] as Record<string, unknown>;
  if (!isStr(p["scope_ref"]) || !isStr(p["purpose_ref"]) || !isStr(p["permitted_use"]) || !isStr(p["family_id"])) return false;
  if (p["split"] !== "train" && p["split"] !== "validation" && p["split"] !== "test") return false;
  if (!isStr(p["cutoff_ref"]) || !isStr(p["grouping"]) || !strs(p["exclusions"])) return false;
  if (!Array.isArray(p["inputs"]) || p["inputs"].length < 1 || !(p["inputs"] as unknown[]).every(inputOk)) return false;
  if (!Array.isArray(r["source_versions"]) || (r["source_versions"] as unknown[]).length < 1 || !(r["source_versions"] as unknown[]).every(versionOk)) return false;
  if (!isDigest(r["notice_sha256"]) || !isStr(r["cutoff_utc"])) return false;
  if (!keysOk(r["producer_pins"], ["extractor", "grammar", "profile"])) return false;
  const q = r["producer_pins"] as Record<string, unknown>;
  return isDigest(q["extractor"]) && isDigest(q["grammar"]) && isDigest(q["profile"]);
}
function isolatedEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  return env;
}
function must<T>(ref: string, what: string, fn: () => T, tooLarge?: string): T {
  try { return fn(); } catch (error) { if (tooLarge !== undefined && error instanceof Error && /maxbuffer/i.test(error.message)) throw new CommittedPlanError(tooLarge, [ref], `${what} exceeds the read limit`); throw new CommittedPlanError("corpus-git-resolution", [ref], `${what} does not resolve`); }
}
// The only git access of P03: regular blob reads by OID under the named tree, never the worktree.
export function liveCommittedPlanGit(): CommittedPlanGit {
  const run = (repoDir: string, ...args: string[]): Buffer => execFileSync("git", args, { cwd: repoDir, encoding: "buffer", env: isolatedEnv(), maxBuffer: 32 * 1024 * 1024 }) as Buffer;
  const text = (repoDir: string, ...args: string[]): string => run(repoDir, ...args).toString("utf8").trim();
  return {
    commitTree: (repoDir, commit) => text(repoDir, "rev-parse", `${commit}^{tree}`),
    commitTime: (repoDir, commit) => text(repoDir, "show", "-s", "--format=%cI", commit),
    treeEntry: (repoDir, tree, path) => {
      const line = text(repoDir, "ls-tree", tree, "--", path);
      if (line === "") return null;
      const hit = /^(\d+) blob ([0-9a-f]{40})\t/.exec(line);
      return hit?.[1] === undefined || hit?.[2] === undefined ? null : { mode: hit[1] as string, blob: hit[2] as string };
    },
    readBlob: (repoDir, blob) => run(repoDir, "cat-file", "blob", blob),
  };
}
// Strict intake of P05, then the closed shape: a foreign label is refused before anything else reads a byte.
export function readCommittedPlan(planText: string): CommittedPlanDoc {
  const doc: unknown = parseStrictJson(planText);
  const label = typeof doc === "object" && doc !== null && !Array.isArray(doc) ? String((doc as { schema?: unknown }).schema) : typeof doc;
  if (label !== "engram_corpus_committed_plan_v1") throw new CommittedPlanError("corpus-plan-schema", [], `wanted engram_corpus_committed_plan_v1, saw ${label}`);
  if (!committedPlanShapeOk(doc)) throw new CommittedPlanError("corpus-plan-shape", [], "document is not the closed committed plan");
  return doc as CommittedPlanDoc;
}
// A prefix admission names itself by plan policy and authorized inputs only, never by the full plan text.
const PREFIX_SNAPSHOTS = new WeakMap<object, AdmittedCommittedPlan>();
function prefixIdentity(doc: CommittedPlanDoc, inputs: ClosedSourceInput[]): string {
  const { scope_ref, purpose_ref, permitted_use, family_id, split, cutoff_ref, grouping, exclusions } = doc.plan;
  return digestFor("engram-corpus/prefix-admission/v1", [{ scope_ref, purpose_ref, permitted_use, family_id, split, cutoff_ref, grouping, exclusions, notice_sha256: doc.notice_sha256, cutoff_utc: doc.cutoff_utc, producer_pins: doc.producer_pins }, inputs]);
}
/** True only of a plan admitted through authorized prefixes: a full-source plan or a copy of fields cannot claim it. The feature view reads only the snapshot stored here, so mutating the admitted object cannot widen it. */
export function isPrefixAdmission(plan: unknown): boolean { try { return typeof plan === "object" && plan !== null && PREFIX_SNAPSHOTS.has(plan); } catch { return false; } }
const snapshotOf = (a: AdmittedCommittedPlan): AdmittedCommittedPlan => { const snapshot: AdmittedCommittedPlan = { ...a, producerPins: { ...a.producerPins }, inputs: a.inputs.map((i) => ({ ...i, dedup_clusters: [...i.dedup_clusters] })), sources: a.sources.map((s) => ({ ...s, bytes: Buffer.from(Uint8Array.from(s.bytes)) })) }; Object.freeze(snapshot.producerPins); for (const i of snapshot.inputs) { Object.freeze(i.dedup_clusters); Object.freeze(i); } Object.freeze(snapshot.inputs); for (const s of snapshot.sources) Object.freeze(s); Object.freeze(snapshot.sources); return Object.freeze(snapshot); };
export function prefixAdmissionSnapshot(plan: unknown): AdmittedCommittedPlan | undefined { try { const stored = typeof plan === "object" && plan !== null ? PREFIX_SNAPSHOTS.get(plan) : undefined; return stored ? snapshotOf(stored) : undefined; } catch { return undefined; } }
// Resolve every source_ref to one commit, tree, path and blob: rights, cutoff, membership, bytes and digest are checked before the extractor runs.
export function admitCommittedPlan<T>(args: AdmitCommittedPlanArgs<T>): T {
  let planText: string, repoDir: string, purpose: string, split: string, notice: unknown, extractor: (admitted: AdmittedCommittedPlan) => T, prefixes: Map<string, number> | undefined, git: CommittedPlanGit;
  try {
    if (args === null || typeof args !== "object") throw new CommittedPlanError("corpus-plan-shape", [], "the admission arguments are not an object");
    planText = args.planText; repoDir = args.repoDir; purpose = args.purpose; split = args.split; notice = args.notice; extractor = args.extractor;
    const gitArg = args.git;
    const rawPrefixes: unknown = args.prefixes;
    if (rawPrefixes !== undefined) {
      if (!(rawPrefixes instanceof Map)) throw new CommittedPlanError("corpus-prefix-invalid", [], "the authorized prefixes are not a map");
      prefixes = new Map<string, number>();
      for (const [key, value] of rawPrefixes as Map<unknown, unknown>) prefixes.set(key as string, value as number);
    }
    if (typeof planText !== "string") throw new CommittedPlanError("corpus-plan-schema", [], "the committed plan text is not a string");
    if (typeof extractor !== "function") throw new CommittedPlanError("corpus-plan-shape", [], "the extractor is not a function");
    git = gitArg ?? liveCommittedPlanGit();
  } catch (error) {
    if (error instanceof CommittedPlanError) throw error;
    throw new CommittedPlanError("corpus-plan-shape", [], "the admission arguments do not read cleanly");
  }
  const doc = readCommittedPlan(planText);
  const refs = doc.plan.inputs.map((i) => i.source_ref);
  if (prefixes) for (const ref of prefixes.keys()) if (!refs.includes(ref)) throw new CommittedPlanError("corpus-prefix-unknown", [ref], "an authorized prefix names no planned source");
  let noticeBytes: Buffer;
  try { noticeBytes = typeof notice === "string" ? Buffer.from(notice, "utf8") : Buffer.isBuffer(notice) || notice instanceof Uint8Array ? Buffer.from(Uint8Array.from(notice as Uint8Array)) : (() => { throw new Error("the notice is not bytes"); })(); }
  catch { throw new CommittedPlanError("corpus-notice-mismatch", refs, "the notice does not match notice_sha256"); }
  if (`sha256:${sha256Hex(noticeBytes)}` !== doc.notice_sha256) throw new CommittedPlanError("corpus-notice-mismatch", refs, "the notice does not match notice_sha256");
  if (purpose !== doc.plan.purpose_ref) throw new CommittedPlanError("corpus-purpose-mismatch", refs, `wanted ${doc.plan.purpose_ref}, saw ${purpose}`);
  if (split !== doc.plan.split) throw new CommittedPlanError("corpus-split-mismatch", refs, `wanted ${doc.plan.split}, saw ${split}`);
  const cutoffMs = Date.parse(doc.cutoff_utc);
  if (!Number.isFinite(cutoffMs)) throw new CommittedPlanError("corpus-cutoff-invalid", refs, `${doc.cutoff_utc} is not a date`);
  if (doc.plan.cutoff_ref !== doc.cutoff_utc) throw new CommittedPlanError("corpus-cutoff-ref-mismatch", refs, "cutoff_ref does not match cutoff_utc");
  const seen = new Set<string>();
  const sources: SourceByteView[] = [];
  const membership = new Map<string, MembershipObject>(), derived = new Map<string, ClosedSourceInput>();
  for (const input of doc.plan.inputs) {
    const ref = input.source_ref;
    if (seen.has(ref)) throw new CommittedPlanError("corpus-source-ref-duplicate", [ref], "source_ref occurs twice");
    seen.add(ref);
    const rows = doc.source_versions.filter((v) => v.source_ref === ref);
    if (rows.length === 0) throw new CommittedPlanError("corpus-source-version-missing", [ref], "no source_version row resolves this source_ref");
    if (rows.length > 1) throw new CommittedPlanError("corpus-source-version-duplicate", [ref], "two source_version rows resolve this source_ref");
    const row = rows[0] as CommittedPlanVersion;
    const lead = `git:${row.source_version}:`;
    if (!input.uri.startsWith(lead)) throw new CommittedPlanError("corpus-uri-mismatch", [ref], `uri does not supply the input path under ${lead}`);
    const path = input.uri.slice(lead.length);
    if (path === "" || path.startsWith("/") || path.includes("\\") || path.split("/").includes("..")) throw new CommittedPlanError("corpus-path-escape", [ref], `uri path ${path} leaves the plan`);
    if (ref !== `${doc.plan.scope_ref}:${path}`) throw new CommittedPlanError("corpus-source-ref-mismatch", [ref], `source_ref does not name the uri path ${path}`);
    const tree = must(ref, `commit ${row.source_version}`, () => git.commitTree(repoDir, row.source_version));
    if (tree !== row.tree || tree !== input.tree) throw new CommittedPlanError("corpus-tree-mismatch", [ref], "the commit does not resolve to the declared tree");
    const atMs = Date.parse(must(ref, `commit ${row.source_version}`, () => git.commitTime(repoDir, row.source_version)));
    if (!Number.isFinite(atMs) || atMs > cutoffMs) throw new CommittedPlanError("corpus-cutoff-exceeded", [ref], `the commit is after ${doc.cutoff_utc}`);
    const entry = must(ref, `tree ${row.tree}`, () => git.treeEntry(repoDir, row.tree, path));
    if (entry === null || (entry.mode !== "100644" && entry.mode !== "100755")) throw new CommittedPlanError("corpus-tree-membership", [ref], `${path} is not a regular file of tree ${row.tree}`);
    if (entry.blob !== input.blob || entry.blob !== row.blob) throw new CommittedPlanError("corpus-blob-mismatch", [ref], "the tree blob is not the declared blob");
    const bytes = must(ref, `blob ${entry.blob}`, () => { const raw: unknown = git.readBlob(repoDir, entry.blob); if (!Buffer.isBuffer(raw) && !(raw instanceof Uint8Array)) throw new Error("the blob bytes are not a byte array"); return Buffer.from(Uint8Array.from(raw)); }, "corpus-blob-too-large");
    if (`sha256:${sha256Hex(bytes)}` !== input.raw_sha256) throw new CommittedPlanError("corpus-digest-mismatch", [ref], "the blob bytes do not match raw_sha256");
    if (prefixes) {
      const length = prefixes.get(ref);
      if (length === undefined) continue;
      if (!Number.isSafeInteger(length) || length < 1 || length > bytes.length) throw new CommittedPlanError("corpus-prefix-range", [ref], `prefix length ${String(length)} is outside the admitted blob`);
      const prefix = Buffer.from(bytes.subarray(0, length));
      if (!isUtf8(prefix)) throw new CommittedPlanError("corpus-prefix-boundary", [ref], "the authorized prefix cuts a multibyte character");
      const derivedMembership = prefixMembership(path, prefix, membership);
      derived.set(ref, { source_ref: ref, uri: `git:${derivedMembership.commit}:prefix:${path}`, tree: derivedMembership.tree, blob: derivedMembership.blob, raw_sha256: `sha256:${sha256Hex(prefix)}`, dedup_clusters: [] });
      sources.push({ source_ref: ref, path, tree: derivedMembership.tree, blob: derivedMembership.blob, bytes: prefix, start: 0, end: length });
      continue;
    }
    sources.push({ source_ref: ref, path, tree: row.tree, blob: entry.blob, bytes, start: 0, end: bytes.length });
  }
  for (const v of doc.source_versions) if (!seen.has(v.source_ref)) throw new CommittedPlanError("corpus-source-version-orphan", [v.source_ref], "no plan input resolves this source_version row");
  const inputs = [...doc.plan.inputs]
    .filter((i) => !prefixes || derived.has(i.source_ref))
    .sort((a, b) => (a.source_ref < b.source_ref ? -1 : a.source_ref > b.source_ref ? 1 : 0))
    .map((i) => derived.get(i.source_ref) ?? ({ source_ref: i.source_ref, uri: i.uri, tree: i.tree, blob: i.blob, raw_sha256: i.raw_sha256, dedup_clusters: [...i.dedup_clusters] }));
  const admitted: AdmittedCommittedPlan = { inputSchema: "engram_corpus_committed_plan_v1", inputSha256: prefixes ? prefixIdentity(doc, inputs) : `sha256:${sha256Hex(planText)}`, cutoffUtc: doc.cutoff_utc, planSplit: doc.plan.split, familyId: doc.plan.family_id, producerPins: { ...doc.producer_pins }, inputs, sources };
  if (prefixes) PREFIX_SNAPSHOTS.set(admitted, snapshotOf(admitted));
  return extractor(admitted);
}

