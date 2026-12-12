// Corpus projection verify-split: split and rights against plan and release (plan/11 P17, RULINGS §6).
import { dirname, resolve } from "node:path";
import { bindArrowProfile } from "./arrow.js";
import { coverageGaps, evidenceRanges, requiredCoverage } from "./coverage-required.js";
import { decodeText, finalizeResult, freshChecks, install, loadSealed, msg, observedDigest, observedText, readBoilerplatePolicy, readBytes, refusedSplit, sha256, type CommandResult } from "./commands-shared.js";
import { logicalStateDigest, type SealedRelease } from "./manifest.js";
import { VERIFY_DOMAIN, coverageDigestOf, verifyBody, type BoilerplatePolicy, type ReceiptBody } from "./receipts.js";
import { sealReceipt } from "./receipt-rules.js";
import { readCommittedPlan, type CommittedPlanDoc } from "./sources.js";
import { parseStrictJson } from "./identity.js";
import { evaluateSplit, unobservedSplits, type SplitEvaluation } from "./split-evaluation.js";
import { decodeCorpusTables } from "./verify-row-tables.js";
const PLAN_FIELDS = ["scope_ref", "purpose_ref", "permitted_use", "family_id", "split", "cutoff_ref", "grouping", "exclusions"];
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** The release must declare exactly the plan's real members, not a subset it chose (P04's membership). */
function memberGap(declared: unknown, wanted: string[]): string[] | null {
  const refs = Array.isArray(declared) ? declared.map((i) => String((i as Record<string, unknown>)["source_ref"] ?? i)).sort() : [];
  return same(refs, wanted) ? null : refs;
}
function bindingOf(doc: CommittedPlanDoc | null, envelope: SealedRelease | null, diagnostics: string[]): boolean {
  if (doc === null || envelope === null) return false;
  const sp = envelope.source_plan as unknown as Record<string, unknown>, plan = doc.plan as unknown as Record<string, unknown>;
  let ok = true;
  for (const k of PLAN_FIELDS) if (!same(sp[k], plan[k])) { ok = false; diagnostics.push(`split: release source_plan.${k} does not match the source plan`); }
  const wanted = requiredCoverage(doc).required;
  const planned = memberGap(sp["inputs"], wanted);
  if (planned !== null) { ok = false; diagnostics.push(`split: the release source_plan names [${planned.join(",")}] and the plan admits [${wanted.join(",")}]`); }
  const members = memberGap((envelope.split_manifest as Record<string, unknown>)?.["members"], wanted);
  if (members !== null) { ok = false; diagnostics.push(`split: the release split_manifest names [${members.join(",")}] and the plan admits [${wanted.join(",")}]`); }
  return ok;
}
function rightsOf(doc: CommittedPlanDoc | null, envelope: SealedRelease | null, diagnostics: string[]): boolean {
  if (doc === null || envelope === null) return false;
  const pol = envelope.policies as Record<string, unknown>;
  const ok = pol["permitted_use"] === doc.plan.permitted_use && pol["purpose_ref"] === doc.plan.purpose_ref && pol["byte_view"] === "committed-source";
  if (!ok) diagnostics.push("rights: release policies do not match the source plan permitted_use/purpose_ref or byte_view");
  return ok;
}
export async function runVerifySplit(args: { planPath: string; manifestPath: string; policyPath?: string }): Promise<CommandResult> {
  const { build } = install(); const seen: Partial<ReceiptBody> = {}; const checks = freshChecks(); const diagnostics: string[] = [];
  let planBytes: Buffer | null = null; let manifestBytes: Buffer | null = null; let doc: CommittedPlanDoc | null = null;
  try { planBytes = readBytes(resolve(args.planPath), "source-plan"); } catch (e) { diagnostics.push(msg(e)); }
  try { manifestBytes = readBytes(resolve(args.manifestPath), "manifest.json"); } catch (e) { diagnostics.push(msg(e)); }
  const inputs = { source_plan: planBytes === null ? null : sha256(planBytes), release_manifest: manifestBytes === null ? null : sha256(manifestBytes) };
  if (planBytes !== null) { seen.input_sha256 = inputs.source_plan;
    try { doc = readCommittedPlan(decodeText(planBytes, "source-plan")); seen.input_schema = observedText(doc.schema, "input_schema", diagnostics); }
    catch (e) { diagnostics.push(msg(e)); } }
  // The policy is the contract owner's own input, independent of the plan and of the release: read it first, so a
  // missing or invalid --policy refuses whatever else the command would have found. Engram invents neither id nor
  // content, so an absent --policy is a refusal of the contract, never a pass on a default identity.
  let policy: BoilerplatePolicy | null = null;
  try {
    if (!args.policyPath) throw new Error("policy: --policy <file> is required: the versioned boilerplate policy is the contract owner's input, and Engram holds no default identity for it");
    policy = readBoilerplatePolicy(resolve(args.policyPath));
  } catch (e) { diagnostics.push(msg(e)); }
  let envelope: SealedRelease | null = null; let bindingOk = true;
  let evaluation: SplitEvaluation = { splits: unobservedSplits(), violations: [], ok: false, diagnostics: ["split: no release row was decoded"] };
  try {
    if (manifestBytes === null) throw new Error(`manifest.json: ${resolve(args.manifestPath)} is missing or unreadable`);
    envelope = parseStrictJson(decodeText(manifestBytes, "manifest.json")) as SealedRelease;
    seen.observed_release_id = observedDigest(envelope.release_id, "release_id", diagnostics);
    seen.profile_digest = observedDigest(envelope.body?.["profile_digest"], "profile_digest", diagnostics);
    seen.plan_digest = observedDigest(envelope.body?.["source_plan"], "source_plan", diagnostics);
    seen.scope_ref = observedText(envelope.body?.["scope_ref"], "scope_ref", diagnostics);
    seen.purpose_ref = observedText(envelope.body?.["purpose_ref"], "purpose_ref", diagnostics);
    try { const sealed = loadSealed(args.manifestPath);
      seen.expected_release_id = observedDigest(sealed.body["release_id"], "release_id", diagnostics);
      seen.fragment_catalog_digest = observedDigest(sealed.body["fragment_catalog_digest"], "fragment_catalog_digest", diagnostics);
      if (seen.expected_release_id !== seen.observed_release_id) { bindingOk = false; diagnostics.push(`release_id: observed ${String(seen.observed_release_id)} does not match the sealed build receipt ${String(seen.expected_release_id)}`); }
      if (sealed.body["input_sha256"] !== inputs.source_plan) { bindingOk = false; diagnostics.push("input_sha256: source plan digest does not match the sealed build receipt"); }
      if (sealed.body["source_plan_digest"] !== seen.plan_digest) { bindingOk = false; diagnostics.push("source_plan_digest: release source_plan child does not match the sealed build receipt"); }
    } catch (e) { bindingOk = false; diagnostics.push(msg(e)); }
    bindingOk = bindingOf(doc, envelope, diagnostics) && bindingOk;
    const rightsOk = rightsOf(doc, envelope, diagnostics);
    const profile = await bindArrowProfile();
    if (!Array.isArray(envelope.files)) throw new Error("files: manifest.json catalogue is missing");
    const tables = decodeCorpusTables(profile, dirname(resolve(args.manifestPath)), envelope.files) as Record<string, Record<string, unknown>[]>;
    seen.coverage_digest = coverageDigestOf(tables["coverage"] ?? []);
    seen.logical_state_digest = logicalStateDigest(profile, tables);
    if (doc !== null) for (const gap of coverageGaps(tables["coverage"] ?? [], requiredCoverage(doc), evidenceRanges(tables["evidence"] ?? [], tables["renditions"] ?? []))) diagnostics.push(gap);
    evaluation = evaluateSplit(doc, tables);
    for (const d of evaluation.diagnostics) diagnostics.push(d);
    checks.split = evaluation.ok ? "pass" : "fail"; checks.rights = rightsOk ? "pass" : "fail";
  } catch (e) { diagnostics.push(msg(e)); checks.split = "fail"; checks.rights = "fail"; }
  const passing = evaluation.ok && checks.rights === "pass" && bindingOk && diagnostics.length === 0;
  if (!passing && diagnostics.length === 0) diagnostics.push("split: verification failed");
  const body = verifyBody(build, { ...seen, checks, command: "projection verify-split", inputs, policy, result: passing ? "pass" : "fail",
    splits: evaluation.splits, violations: evaluation.violations, disposition: passing ? "partial" : "refused", diagnostics });
  return finalizeResult(() => sealReceipt(body, VERIFY_DOMAIN, true), (detail) => refusedSplit(build, [...diagnostics, detail]),
    (final) => final["result"] === "pass" && final["disposition"] === "partial");
}
