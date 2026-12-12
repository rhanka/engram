// Corpus producer receipts: closed v1 build/verify bodies sealed by D(domain, body) (plan/11 P17; GC:232-238; PD-10).
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { digestFor } from "./identity.js";
export const BUILD_DOMAIN = "engram-corpus/build-receipt/v1", VERIFY_DOMAIN = "engram-corpus/verify-receipt/v1";
export const BUILD_SCHEMA = "engram_corpus_build_receipt_v1", VERIFY_SCHEMA = "engram_corpus_verify_receipt_v1";
export const TABLE_ROLES = ["sources", "renditions", "entities", "entity_mappings", "mentions", "assertions", "evidence",
  "assertion_evidence", "hyperedges", "hyperedge_members", "fragments", "coverage"] as const;
export const CHECK_KEYS = ["integrity", "joins", "authority", "coverage", "split", "rights"] as const;
export const SPLITS = ["train", "validation", "test"] as const;
export type ReceiptBody = Record<string, unknown> & { disposition: string; diagnostics: string[] };
export interface SealedReceipt { body: ReceiptBody; receipt_digest: string; }
export class ReceiptError extends Error { constructor(readonly code: string, readonly field: string, detail: string) { super(`${field}: ${detail} [${code}]`); this.name = "ReceiptError"; } }
const fail = (field: string, detail: string): never => { throw new ReceiptError("corpus-receipt-invalid", field, detail); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isS = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isH = (v: unknown): v is string => typeof v === "string" && /^sha256:[0-9a-f]{64}$/.test(v);
const isU = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]*)$/.test(v) && BigInt(v) <= 18446744073709551615n;
const isHOrNull = (v: unknown): boolean => v === null || isH(v);
function exactKeys(v: unknown, want: readonly string[], field: string): Record<string, unknown> {
  if (!isObj(v)) fail(field, "expected a closed object");
  const got = Object.keys(v as object); if (got.length !== want.length || !want.every((k) => got.includes(k)))
    fail(field, `closed body has [${got.sort().join(",")}], wanted [${[...want].sort().join(",")}]`);
  return v as Record<string, unknown>;
}
function checkCommon(b: Record<string, unknown>): void {
  for (const k of ["scope_ref", "purpose_ref", "input_schema"]) if (b[k] !== null && !isS(b[k])) fail(k, "expected a nonempty string or null");
  for (const k of ["policy_digest", "field_view_digest", "source_plan_digest", "split_digest", "input_sha256",
    "fragment_catalog_digest", "coverage_digest", "release_id", "plan_digest", "expected_release_id", "observed_release_id",
    "profile_digest", "logical_state_digest"]) if (k in b && !isHOrNull(b[k])) fail(k, "expected a sha256 digest or null");
  for (const k of ["template_pins", "mapping_pins"]) { const v = b[k]; if (!Array.isArray(v) || !v.every(isH) || new Set(v).size !== v.length) fail(k, "expected unique sha256 pins"); }
  if (!Array.isArray(b["diagnostics"]) || !(b["diagnostics"] as unknown[]).every(isS)) fail("diagnostics", "expected nonempty strings");
}
export function boilerplatePolicy(grouping: string, exclusions: readonly string[]): { id: string; digest: string } {
  const id = `engram-corpus-boilerplate/${grouping}/v1`;
  return { id, digest: digestFor("engram-corpus/boilerplate-policy/v1", { id, grouping, exclusions: [...exclusions] }) };
}
export const coverageDigestOf = (rows: readonly Record<string, unknown>[]): string =>
  digestFor("engram-corpus/coverage/v1", [...rows].sort((a, b) => Buffer.compare(Buffer.from(canonicalBytes([a["source_ref"], a["fragment_id"]])), Buffer.from(canonicalBytes([b["source_ref"], b["fragment_id"]])))));
export const tableCountsOf = (tables: Readonly<Record<string, readonly unknown[]>>): Record<string, string> =>
  Object.fromEntries(TABLE_ROLES.map((r) => [r, String((tables[r] ?? []).length)]));
/** The closed build body: every field required, unobserved digests and counts null (GC:236). */
export function buildBody(build: string, patch: Partial<ReceiptBody>): ReceiptBody {
  return { schema: BUILD_SCHEMA, producer_build: build, scope_ref: null, purpose_ref: null, input_schema: null,
    policy_digest: null, field_view_digest: null, source_plan_digest: null, split_digest: null, input_sha256: null,
    fragment_catalog_digest: null, coverage_digest: null, release_id: null, template_pins: [], mapping_pins: [],
    table_counts: null, disposition: "refused", diagnostics: [], ...patch } as ReceiptBody;
}
/** The closed verify body; verify-split adds the contract owner's fields on top (RULINGS §6). */
export function verifyBody(build: string, patch: Partial<ReceiptBody>): ReceiptBody {
  const checks = Object.fromEntries(CHECK_KEYS.map((k) => [k, "unevaluated"]));
  return { schema: VERIFY_SCHEMA, verifier_build: build, scope_ref: null, purpose_ref: null, input_schema: null,
    plan_digest: null, input_sha256: null, fragment_catalog_digest: null, coverage_digest: null, template_pins: [],
    mapping_pins: [], expected_release_id: null, observed_release_id: null, profile_digest: null,
    logical_state_digest: null, checks, disposition: "refused", diagnostics: [], ...patch } as ReceiptBody;
}
export function sealReceipt(body: ReceiptBody, domain: string, split = false): SealedReceipt {
  if (domain === BUILD_DOMAIN) checkBuildBody(body); else checkVerifyBody(body, split);
  return { body, receipt_digest: digestFor(domain, body) };
}
export function checkBuildBody(v: unknown): ReceiptBody {
  const b = exactKeys(v, ["schema", "producer_build", "scope_ref", "purpose_ref", "input_schema", "policy_digest", "field_view_digest",
    "source_plan_digest", "split_digest", "input_sha256", "fragment_catalog_digest", "coverage_digest", "release_id",
    "template_pins", "mapping_pins", "table_counts", "disposition", "diagnostics"], "build receipt");
  if (b["schema"] !== BUILD_SCHEMA) fail("schema", `expected ${BUILD_SCHEMA}`);
  if (!isS(b["producer_build"])) fail("producer_build", "expected a nonempty string");
  if (!["built", "partial", "refused"].includes(b["disposition"] as string)) fail("disposition", "expected built|partial|refused");
  if (b["table_counts"] !== null) { const c = exactKeys(b["table_counts"], TABLE_ROLES, "table_counts");
    for (const r of TABLE_ROLES) if (!isU(c[r])) fail(`table_counts.${r}`, "expected a canonical UInt64 decimal string"); }
  checkCommon(b); return b as ReceiptBody;
}
function checkSplitExtras(b: Record<string, unknown>): void {
  if (b["command"] !== "projection verify-split") fail("command", 'expected "projection verify-split"');
  if (!["pass", "fail"].includes(b["result"] as string)) fail("result", "expected pass|fail");
  const inputs = exactKeys(b["inputs"], ["source_plan", "release_manifest"], "inputs");
  for (const k of ["source_plan", "release_manifest"]) if (!isHOrNull(inputs[k])) fail(`inputs.${k}`, "expected a sha256 digest or null");
  const policy = exactKeys(b["policy"], ["id", "digest"], "policy");
  if (!isS(policy["id"])) fail("policy.id", "expected a nonempty policy id");
  if (!isH(policy["digest"])) fail("policy.digest", "expected a sha256 digest");
  const splits = exactKeys(b["splits"], SPLITS, "splits");
  for (const s of SPLITS) { const one = exactKeys(splits[s], ["connected_components", "supervision_units"], `splits.${s}`);
    for (const k of ["connected_components", "supervision_units"]) if (!isU(one[k])) fail(`splits.${s}.${k}`, "expected a canonical UInt64 decimal string"); }
  if (!Array.isArray(b["violations"])) fail("violations", "expected an array");
  for (const v of b["violations"] as unknown[]) { const one = exactKeys(v, ["id", "member_ids", "splits"], "violations");
    if (!isH(one["id"])) fail("violations.id", "expected a sha256 digest");
    if (!Array.isArray(one["member_ids"]) || !(one["member_ids"] as unknown[]).every(isS)) fail("violations.member_ids", "expected nonempty strings");
    if (!Array.isArray(one["splits"]) || !(one["splits"] as unknown[]).every((x) => typeof x === "string" && (SPLITS as readonly string[]).includes(x))) fail("violations.splits", "expected split names"); }
}
export function checkVerifyBody(v: unknown, split = false): ReceiptBody {
  const base = ["schema", "verifier_build", "scope_ref", "purpose_ref", "input_schema", "plan_digest", "input_sha256",
    "fragment_catalog_digest", "coverage_digest", "template_pins", "mapping_pins", "expected_release_id", "observed_release_id",
    "profile_digest", "logical_state_digest", "checks", "disposition", "diagnostics"];
  const extra = split ? ["command", "inputs", "policy", "result", "splits", "violations"] : [];
  const b = exactKeys(v, [...base, ...extra], split ? "verify-split receipt" : "verify receipt");
  if (b["schema"] !== VERIFY_SCHEMA) fail("schema", `expected ${VERIFY_SCHEMA}`);
  if (!isS(b["verifier_build"])) fail("verifier_build", "expected a nonempty string");
  if (!["verified", "partial", "refused"].includes(b["disposition"] as string)) fail("disposition", "expected verified|partial|refused");
  const checks = exactKeys(b["checks"], CHECK_KEYS, "checks");
  for (const k of CHECK_KEYS) if (!["pass", "fail", "unevaluated"].includes(checks[k] as string)) fail(`checks.${k}`, "expected pass|fail|unevaluated");
  checkCommon(b); if (split) checkSplitExtras(b);
  return b as ReceiptBody;
}
/** Parse one sealed receipt document strictly: closed envelope, closed body, digest over the body. */
export function parseSealedReceipt(text: string, domain: string, split = false): SealedReceipt {
  let doc: unknown; try { doc = JSON.parse(text) as unknown; } catch { fail("receipt", "document is not JSON"); }
  const env = exactKeys(doc, ["body", "receipt_digest"], "receipt");
  if (!isH(env["receipt_digest"])) fail("receipt_digest", "expected a sha256 digest");
  const body = (domain === BUILD_DOMAIN ? checkBuildBody(env["body"]) : checkVerifyBody(env["body"], split)) as ReceiptBody;
  if (env["receipt_digest"] !== digestFor(domain, body)) fail("receipt_digest", "digest does not bind the body");
  return { body, receipt_digest: env["receipt_digest"] as string };
}
export const receiptText = (r: SealedReceipt): string => JSON.stringify(r);
