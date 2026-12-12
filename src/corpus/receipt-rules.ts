// Corpus receipt rules: closed bodies, closed values and the cross-field invariants of RULINGS §6 / PD-10.
// A receipt is a claim GraphLM reads at intake, so a body that contradicts itself is refused here, never sealed.
import { digestFor, parseStrictJson } from "./identity.js";
import { BUILD_DOMAIN, BUILD_SCHEMA, CHECK_KEYS, ReceiptError, SPLITS, SPLIT_COMPONENT_DOMAIN, TABLE_ROLES, VERIFY_SCHEMA,
  type ReceiptBody, type SealedReceipt } from "./receipts.js";
const fail = (field: string, detail: string): never => { throw new ReceiptError("corpus-receipt-invalid", field, detail); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isS = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isH = (v: unknown): v is string => typeof v === "string" && /^sha256:[0-9a-f]{64}$/.test(v);
const isU = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]*)$/.test(v) && BigInt(v) <= 18446744073709551615n;
const isHOrNull = (v: unknown): boolean => v === null || isH(v);
const isUOrNull = (v: unknown): boolean => v === null || isU(v);
function exactKeys(v: unknown, want: readonly string[], field: string): Record<string, unknown> {
  if (!isObj(v)) fail(field, "expected a closed object");
  const got = Object.keys(v as object); if (got.length !== want.length || !want.every((k) => got.includes(k)))
    fail(field, `closed body has [${got.sort().join(",")}], wanted [${[...want].sort().join(",")}]`);
  return v as Record<string, unknown>;
}
/** GC:237/441: v1 carries no template or mapping crosswalk, so both pin arrays stay empty. */
const emptyPins = (b: Record<string, unknown>): void => {
  for (const k of ["template_pins", "mapping_pins"]) {
    const v = b[k];
    if (!Array.isArray(v) || !v.every(isH) || new Set(v).size !== v.length) fail(k, "expected unique sha256 pins");
    if ((v as unknown[]).length !== 0) fail(k, "expected no pin: the v1 corpus contract carries no crosswalk");
  }
};
const diagnosticsOf = (b: Record<string, unknown>): string[] =>
  (!Array.isArray(b["diagnostics"]) || !(b["diagnostics"] as unknown[]).every(isS) ? fail("diagnostics", "expected nonempty strings") : b["diagnostics"]) as string[];
function checkCommon(b: Record<string, unknown>): void {
  for (const k of ["scope_ref", "purpose_ref", "input_schema"]) if (b[k] !== null && !isS(b[k])) fail(k, "expected a nonempty string or null");
  for (const k of ["policy_digest", "field_view_digest", "source_plan_digest", "split_digest", "input_sha256",
    "fragment_catalog_digest", "coverage_digest", "release_id", "plan_digest", "expected_release_id", "observed_release_id",
    "profile_digest", "logical_state_digest"]) if (k in b && !isHOrNull(b[k])) fail(k, "expected a sha256 digest or null");
  emptyPins(b); diagnosticsOf(b);
}
export function checkBuildBody(v: unknown): ReceiptBody {
  const b = exactKeys(v, ["schema", "producer_build", "scope_ref", "purpose_ref", "input_schema", "policy_digest", "field_view_digest",
    "source_plan_digest", "split_digest", "input_sha256", "fragment_catalog_digest", "coverage_digest", "release_id",
    "template_pins", "mapping_pins", "table_counts", "disposition", "diagnostics"], "build receipt");
  if (b["schema"] !== BUILD_SCHEMA) fail("schema", `expected ${BUILD_SCHEMA}`);
  if (!isS(b["producer_build"])) fail("producer_build", "expected a nonempty string");
  const disposition = b["disposition"] as string;
  if (!["built", "partial", "refused"].includes(disposition)) fail("disposition", "expected built|partial|refused");
  if (b["table_counts"] !== null) { const c = exactKeys(b["table_counts"], TABLE_ROLES, "table_counts");
    for (const r of TABLE_ROLES) if (!isU(c[r])) fail(`table_counts.${r}`, "expected a canonical UInt64 decimal string"); }
  checkCommon(b);
  const counts = b["table_counts"], release = b["release_id"], diagnostics = diagnosticsOf(b);
  if (disposition === "refused") {
    if (counts !== null || release !== null) fail("disposition", "a refused build observes no release and no counts");
    if (diagnostics.length === 0) fail("diagnostics", "a refused build names at least one diagnostic");
  } else {
    if (counts === null) fail("table_counts", `a ${disposition} build counts every table`);
    if (!isH(release)) fail("release_id", `a ${disposition} build carries its sealed release id`);
    if ((diagnostics.length === 0) !== (disposition === "built")) fail("diagnostics", "a built build is diagnostic-free; a partial build enumerates its gaps");
  }
  return b as ReceiptBody;
}
function checkSplitExtras(b: Record<string, unknown>): void {
  if (b["command"] !== "projection verify-split") fail("command", 'expected "projection verify-split"');
  const result = b["result"] as string;
  if (!["pass", "fail"].includes(result)) fail("result", "expected pass|fail");
  const inputs = exactKeys(b["inputs"], ["source_plan", "release_manifest"], "inputs");
  for (const k of ["source_plan", "release_manifest"]) if (!isHOrNull(inputs[k])) fail(`inputs.${k}`, "expected a sha256 digest or null");
  if (b["policy"] !== null) { const policy = exactKeys(b["policy"], ["policyId", "version", "sha256"], "policy");
    if (!isS(policy["policyId"])) fail("policy.policyId", "expected a nonempty policy id");
    if (typeof policy["version"] !== "number" || !Number.isSafeInteger(policy["version"] as number) || (policy["version"] as number) < 0)
      fail("policy.version", "expected a non-negative integer version");
    if (!isH(policy["sha256"])) fail("policy.sha256", "expected the sha256 digest of the policy file bytes"); }
  const splits = exactKeys(b["splits"], SPLITS, "splits");
  for (const s of SPLITS) { const one = exactKeys(splits[s], ["connected_components", "supervision_units"], `splits.${s}`);
    for (const k of ["connected_components", "supervision_units"]) if (!isUOrNull(one[k])) fail(`splits.${s}.${k}`, "expected a canonical UInt64 decimal string or null"); }
  if (!Array.isArray(b["violations"])) fail("violations", "expected an array");
  for (const v of b["violations"] as unknown[]) { const one = exactKeys(v, ["id", "member_ids", "splits"], "violations");
    if (!Array.isArray(one["member_ids"]) || !(one["member_ids"] as unknown[]).every(isS)) fail("violations.member_ids", "expected nonempty strings");
    const members = one["member_ids"] as string[];
    if (new Set(members).size !== members.length || JSON.stringify(members) !== JSON.stringify([...members].sort())) fail("violations.member_ids", "expected unique sorted member ids");
    if (one["id"] !== digestFor(SPLIT_COMPONENT_DOMAIN, members)) fail("violations.id", "the component id does not hash its member ids");
    if (!Array.isArray(one["splits"]) || !(one["splits"] as unknown[]).every((x) => typeof x === "string" && (SPLITS as readonly string[]).includes(x))) fail("violations.splits", "expected split names");
    const touched = one["splits"] as string[];
    if (touched.length < 2 || new Set(touched).size !== touched.length) fail("violations.splits", "a cross-split component touches at least two distinct splits"); }
  const checks = b["checks"] as Record<string, string>, violations = b["violations"] as unknown[];
  // The split command reaches only its own two checks: the other four stay unevaluated whatever the result.
  if (CHECK_KEYS.some((k) => k !== "split" && k !== "rights" && checks[k] !== "unevaluated")) fail("checks", "a split receipt leaves the other four checks unevaluated");
  if (result === "pass") {
    if (b["disposition"] !== "partial") fail("disposition", "a passing split receipt is partial: it cannot authorise open");
    if (violations.length !== 0) fail("violations", "a passing split receipt reports no cross-split component");
    if (checks["split"] !== "pass" || checks["rights"] !== "pass") fail("checks", "a passing split receipt passes the split and rights checks");
    if (b["expected_release_id"] === null || b["expected_release_id"] !== b["observed_release_id"]) fail("observed_release_id", "a passing split receipt binds the observed release id to the sealed expectation");
    if (b["policy"] === null) fail("policy", "a passing split receipt observes the versioned policy");
    if (inputs["source_plan"] === null || inputs["release_manifest"] === null) fail("inputs", "a passing split receipt observes both input digests");
    for (const s of SPLITS) { const one = splits[s] as Record<string, unknown>;
      if (one["connected_components"] === null || one["supervision_units"] === null) fail(`splits.${s}`, "a passing split receipt observes every split count"); }
  } else {
    if (b["disposition"] !== "refused") fail("disposition", "a failing split receipt is refused");
    if (diagnosticsOf(b).length === 0) fail("diagnostics", "a failing split receipt names the split, right or binding it refused");
  }
}
export function checkVerifyBody(v: unknown, split = false): ReceiptBody {
  const base = ["schema", "verifier_build", "scope_ref", "purpose_ref", "input_schema", "plan_digest", "input_sha256",
    "fragment_catalog_digest", "coverage_digest", "template_pins", "mapping_pins", "expected_release_id", "observed_release_id",
    "profile_digest", "logical_state_digest", "checks", "disposition", "diagnostics"];
  const extra = split ? ["command", "inputs", "policy", "result", "splits", "violations"] : [];
  const b = exactKeys(v, [...base, ...extra], split ? "verify-split receipt" : "verify receipt");
  if (b["schema"] !== VERIFY_SCHEMA) fail("schema", `expected ${VERIFY_SCHEMA}`);
  if (!isS(b["verifier_build"])) fail("verifier_build", "expected a nonempty string");
  const disposition = b["disposition"] as string;
  const allowed = split ? ["partial", "refused"] : ["verified", "partial", "refused"];
  if (!allowed.includes(disposition)) fail("disposition", split ? "expected partial|refused: a split receipt cannot verify a release" : "expected verified|partial|refused");
  // Closed values resolve before the cross-field rules, so a malformed result is reported as itself.
  if (split && b["result"] !== "pass" && b["result"] !== "fail") fail("result", "expected pass|fail");
  const checks = exactKeys(b["checks"], CHECK_KEYS, "checks");
  for (const k of CHECK_KEYS) if (!["pass", "fail", "unevaluated"].includes(checks[k] as string)) fail(`checks.${k}`, "expected pass|fail|unevaluated");
  checkCommon(b);
  const failing = CHECK_KEYS.filter((k) => checks[k] === "fail"), unevaluated = CHECK_KEYS.filter((k) => checks[k] === "unevaluated");
  const diagnostics = diagnosticsOf(b);
  if (disposition === "verified") {
    if (failing.length > 0 || unevaluated.length > 0) fail("checks", "verified requires every check to pass");
    if (diagnostics.length !== 0) fail("diagnostics", "verified carries no diagnostic");
    if (b["expected_release_id"] === null || b["expected_release_id"] !== b["observed_release_id"]) fail("observed_release_id", "verified requires the observed release id to equal the observed expectation");
  } else {
    if (failing.length > 0 && disposition === "partial") fail("checks", "a partial receipt passes or leaves unevaluated; it never carries a failed check");
    if (disposition === "partial" && unevaluated.length === 0) fail("checks", "a partial receipt leaves at least one check unevaluated");
    // PD-10: a passing split receipt is partial because four checks are out of its reach, not because it found anything.
    const authorised = split && diagnostics.length === 0 && (b["result"] as unknown) === "pass";
    if (diagnostics.length === 0 && !authorised) fail("diagnostics", `a ${disposition} receipt names at least one diagnostic`);
  }
  if (split) checkSplitExtras(b);
  return b as ReceiptBody;
}
/** Parse one sealed receipt document strictly: closed envelope, closed body, digest over the body. */
export function parseSealedReceipt(text: string, domain: string, split = false): SealedReceipt {
  let doc: unknown; try { doc = parseStrictJson(text); } catch (e) { fail("receipt", `document is not strict JSON (${e instanceof Error ? e.message : String(e)})`); }
  const env = exactKeys(doc, ["body", "receipt_digest"], "receipt");
  if (!isH(env["receipt_digest"])) fail("receipt_digest", "expected a sha256 digest");
  const body = (domain === BUILD_DOMAIN ? checkBuildBody(env["body"]) : checkVerifyBody(env["body"], split)) as ReceiptBody;
  if (env["receipt_digest"] !== digestFor(domain, body)) fail("receipt_digest", "digest does not bind the body");
  return { body, receipt_digest: env["receipt_digest"] as string };
}
export function sealReceipt(body: ReceiptBody, domain: string, split = false): SealedReceipt {
  if (domain === BUILD_DOMAIN) checkBuildBody(body); else checkVerifyBody(body, split);
  return { body, receipt_digest: digestFor(domain, body) };
}
