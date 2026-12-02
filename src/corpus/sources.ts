// Corpus source bytes: committed-plan validation (plan/11 P03).
// Strict intake of P05 is wired in tree-02 (readCommittedPlan); the shape predicate below is intake-free.
export interface CommittedPlanInput { source_ref: string; uri: string; tree: string; blob: string; raw_sha256: string; dedup_clusters: string[]; }
export interface CommittedPlanVersion { source_ref: string; source_version: string; tree: string; blob: string; }
export interface CommittedPlanPins { extractor: string; grammar: string; profile: string; }
export interface CommittedPlanInner { scope_ref: string; purpose_ref: string; permitted_use: string; family_id: string; split: string; cutoff_ref: string; grouping: string; exclusions: string[]; inputs: CommittedPlanInput[]; }
export interface CommittedPlanDoc { schema: "engram_corpus_committed_plan_v1"; plan: CommittedPlanInner; source_versions: CommittedPlanVersion[]; notice_sha256: string; cutoff_utc: string; producer_pins: CommittedPlanPins; }
export class CommittedPlanError extends Error {
  constructor(readonly code: string, readonly sources: string[], detail: string) {
    super(`${sources.join(",")}: ${detail} [${code}]`);
    this.name = "CommittedPlanError";
  }
}
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isDigest = (v: unknown): v is string => typeof v === "string" && DIGEST.test(v);
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr) && new Set(v as string[]).size === (v as string[]).length;
function keysOk(v: unknown, want: string[]): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const ks = Object.keys(v);
  return ks.length === want.length && want.every((k) => ks.includes(k));
}
function inputOk(v: unknown): boolean {
  if (!keysOk(v, ["source_ref", "uri", "tree", "blob", "raw_sha256", "dedup_clusters"])) return false;
  const r = v as Record<string, unknown>;
  return isStr(r["source_ref"]) && isStr(r["uri"]) && isStr(r["tree"]) && isStr(r["blob"]) && isDigest(r["raw_sha256"]) && strs(r["dedup_clusters"]);
}
function versionOk(v: unknown): boolean {
  if (!keysOk(v, ["source_ref", "source_version", "tree", "blob"])) return false;
  const r = v as Record<string, unknown>;
  return isStr(r["source_ref"]) && isStr(r["source_version"]) && isStr(r["tree"]) && isStr(r["blob"]);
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
