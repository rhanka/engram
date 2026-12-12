// Corpus projection verify: sealed build receipt loaded before the manifest (plan/11 P17, split by responsibility).
import { resolve } from "node:path";
import { bindArrowProfile } from "./arrow.js";
import { coverageGaps, evidenceRanges, requiredCoverage } from "./coverage-required.js";
import { decodeText, finalizeResult, freshChecks, install, loadManifest, loadSealed, msg, observedDigest, observedText, readBytes, refusedVerify, sha256, type CommandResult } from "./commands-shared.js";
import { logicalStateDigest, checkReleaseEnvelope } from "./manifest.js";
import { VERIFY_DOMAIN, verifyBody, coverageDigestOf, type ReceiptBody } from "./receipts.js";
import { sealReceipt } from "./receipt-rules.js";
import { readCommittedPlan } from "./sources.js";
import { verifyCorpusFiles } from "./verify-files.js";
import { verifyRowJoins } from "./verify-row-joins.js";
import { decodeCorpusTables } from "./verify-row-tables.js";
export interface VerifyArgs { manifestPath: string; sourcePlanPath?: string; }
export async function runVerify(args: VerifyArgs): Promise<CommandResult> {
  const { build } = install(); const seen: Partial<ReceiptBody> = {}; const checks = freshChecks(); const diagnostics: string[] = [];
  const finish = (disposition: string): CommandResult => finalizeResult(
    () => sealReceipt(verifyBody(build, { ...seen, checks, disposition, diagnostics }), VERIFY_DOMAIN),
    (detail) => refusedVerify(build, {}, [...diagnostics, detail]),
    (body) => body.disposition === "verified");
  try {
    const sealed = loadSealed(args.manifestPath); // before any manifest access: the expectation comes from the sealed receipt
    seen.scope_ref = observedText(sealed.body["scope_ref"], "scope_ref", diagnostics);
    seen.purpose_ref = observedText(sealed.body["purpose_ref"], "purpose_ref", diagnostics);
    seen.input_schema = observedText(sealed.body["input_schema"], "input_schema", diagnostics);
    seen.fragment_catalog_digest = observedDigest(sealed.body["fragment_catalog_digest"], "fragment_catalog_digest", diagnostics);
    seen.expected_release_id = observedDigest(sealed.body["release_id"], "release_id", diagnostics);
    if (!args.sourcePlanPath) throw new Error("--source-plan: field is required for projection verify");
    const planBytes = readBytes(resolve(args.sourcePlanPath), "source-plan"); seen.input_sha256 = sha256(planBytes);
    const doc = readCommittedPlan(decodeText(planBytes, "source-plan"));
    const profile = await bindArrowProfile();
    const { dir, envelope } = loadManifest(args.manifestPath);
    seen.observed_release_id = observedDigest(envelope.release_id, "release_id", diagnostics);
    seen.profile_digest = observedDigest(envelope.body?.["profile_digest"], "profile_digest", diagnostics);
    seen.plan_digest = observedDigest(envelope.body?.["source_plan"], "source_plan", diagnostics);
    if (!Array.isArray(envelope.files)) { checks.integrity = "fail"; throw new Error("files: manifest.json catalogue is missing"); }
    try { verifyCorpusFiles(profile, dir, envelope.files); checks.integrity = "pass"; }
    catch (e) { checks.integrity = "fail"; throw e; }
    const tables = decodeCorpusTables(profile, dir, envelope.files);
    try { checkReleaseEnvelope(envelope, tables, profile); checks.authority = "pass"; }
    catch (e) { checks.authority = "fail"; throw e; }
    try { verifyRowJoins(tables, envelope); checks.joins = "pass"; }
    catch (e) { checks.joins = "fail"; throw e; }
    seen.logical_state_digest = logicalStateDigest(profile, tables);
    // Completeness first: a release can be resealed around a gap, so the required ranges are re-derived from the plan.
    const gaps = coverageGaps(tables["coverage"] ?? [], requiredCoverage(doc), evidenceRanges(tables["evidence"] ?? [], tables["renditions"] ?? []));
    if (gaps.length > 0) { checks.coverage = "fail"; throw new Error(gaps.join("; ")); }
    seen.coverage_digest = coverageDigestOf(tables["coverage"] ?? []);
    if (seen.coverage_digest !== sealed.body["coverage_digest"]) { checks.coverage = "fail";
      throw new Error(`coverage_digest: ${seen.coverage_digest} does not match the sealed build receipt ${String(sealed.body["coverage_digest"])}`); }
    checks.coverage = "pass";
    const sm = envelope.split_manifest as Record<string, unknown>;
    const splitOk = envelope.body?.["split_manifest"] === sealed.body["split_digest"] && sm["split"] === doc.plan.split
      && sm["family_id"] === doc.plan.family_id && sm["grouping"] === doc.plan.grouping && sm["cutoff_ref"] === doc.plan.cutoff_ref
      && Array.isArray(sm["members"]) && (sm["members"] as string[]).join("\0") === (tables["sources"] ?? []).map((s) => s["source_ref"] as string).sort().join("\0");
    checks.split = splitOk ? "pass" : "fail";
    if (!splitOk) throw new Error(`split: release split_manifest does not match source plan split ${doc.plan.split} / sealed split_digest`);
    const pol = envelope.policies as Record<string, unknown>;
    const rightsOk = pol["permitted_use"] === doc.plan.permitted_use && pol["purpose_ref"] === doc.plan.purpose_ref
      && pol["byte_view"] === "committed-source" && sealed.body["input_sha256"] === seen.input_sha256
      && sealed.body["scope_ref"] === envelope.body?.["scope_ref"] && sealed.body["purpose_ref"] === envelope.body?.["purpose_ref"];
    checks.rights = rightsOk ? "pass" : "fail";
    if (!rightsOk) throw new Error("rights: policies, scope_ref, purpose_ref or input_sha256 do not match the source plan and sealed build receipt");
    if (seen.observed_release_id !== seen.expected_release_id)
      throw new Error(`release_id: observed ${String(seen.observed_release_id)} does not match expected ${String(seen.expected_release_id)} from the sealed build receipt`);
    return finish("verified");
  } catch (e) { diagnostics.push(msg(e)); return finish("refused"); }
}
