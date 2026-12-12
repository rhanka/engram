// Corpus projection verify-split: split and rights against plan and release (plan/11 P17, split by responsibility).
import { dirname, resolve } from "node:path";
import { bindArrowProfile } from "./arrow.js";
import { decodeText, freshChecks, install, loadSealed, msg, readBytes, sha256, type CommandResult } from "./commands-shared.js";
import { digestFor, parseStrictJson } from "./identity.js";
import { logicalStateDigest, type SealedRelease } from "./manifest.js";
import { VERIFY_DOMAIN, boilerplatePolicy, coverageDigestOf, sealReceipt, verifyBody, type ReceiptBody, type SealedReceipt } from "./receipts.js";
import { readCommittedPlan, type CommittedPlanDoc } from "./sources.js";
import { decodeCorpusTables } from "./verify-row-tables.js";
interface SplitViolation { id: string; member_ids: string[]; splits: string[]; }
function splitEvaluation(tables: Record<string, Record<string, unknown>[]>, planDoc: CommittedPlanDoc | null):
  { splits: Record<string, { connected_components: string; supervision_units: string }>; violations: SplitViolation[]; ok: boolean } {
  const sources = tables["sources"] ?? [];
  const parent = new Map<string, string>(sources.map((s) => [s["source_ref"] as string, s["source_ref"] as string]));
  const find = (x: string): string => { const p = parent.get(x) as string; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const union = (a: string, b: string): void => { parent.set(find(a), find(b)); };
  const byKey = new Map<string, string>();
  for (const s of sources) { const ref = s["source_ref"] as string;
    for (const key of [`family:${String(s["family_id"] ?? planDoc?.plan.family_id ?? "")}`, ...(Array.isArray(s["dedup_clusters"]) ? (s["dedup_clusters"] as string[]).map((c) => `cluster:${c}`) : [])]) {
      const known = byKey.get(key); if (known === undefined) byKey.set(key, ref); else union(known, ref); } }
  const splitOf = new Map(sources.map((s) => [s["source_ref"] as string, String(s["split"] ?? "")]));
  const groups = new Map<string, string[]>();
  for (const s of sources) { const r = s["source_ref"] as string; const k = find(r); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const violations: SplitViolation[] = []; const pure: Record<string, number> = { train: 0, validation: 0, test: 0 };
  for (const members of groups.values()) { const sorted = [...members].sort(); const splits = [...new Set(sorted.map((r) => splitOf.get(r) ?? ""))].sort();
    if (splits.length > 1) violations.push({ id: digestFor("engram-corpus/split-component/v1", sorted), member_ids: sorted, splits });
    else if (splits[0] !== undefined && splits[0] in pure) pure[splits[0]] = (pure[splits[0]] ?? 0) + 1; }
  violations.sort((a, b) => (a.id < b.id ? -1 : 1));
  const units: Record<string, number> = { train: 0, validation: 0, test: 0 };
  for (const a of tables["assertions"] ?? []) { const sp = splitOf.get(String(a["source_ref"])); if (sp !== undefined && sp in units) units[sp] = (units[sp] ?? 0) + 1; }
  const splits = Object.fromEntries(["train", "validation", "test"].map((n) => [n, { connected_components: String(pure[n] ?? 0), supervision_units: String(units[n] ?? 0) }]));
  return { splits, violations, ok: violations.length === 0 };
}
export async function runVerifySplit(args: { planPath: string; manifestPath: string }): Promise<CommandResult> {
  const { build } = install(); const seen: Partial<ReceiptBody> = {}; const checks = freshChecks();
  const diagnostics: string[] = [];
  let planBytes: Buffer | null = null; let manifestBytes: Buffer | null = null; let doc: CommittedPlanDoc | null = null;
  try { planBytes = readBytes(resolve(args.planPath), "source-plan"); } catch (e) { diagnostics.push(msg(e)); }
  try { manifestBytes = readBytes(resolve(args.manifestPath), "manifest.json"); } catch (e) { diagnostics.push(msg(e)); }
  const inputs = { source_plan: planBytes ? sha256(planBytes) : null, release_manifest: manifestBytes ? sha256(manifestBytes) : null };
  if (planBytes) { seen.input_sha256 = inputs.source_plan; try { doc = readCommittedPlan(decodeText(planBytes, "source-plan")); } catch (e) { diagnostics.push(msg(e)); } }
  const policy = boilerplatePolicy(doc?.plan.grouping ?? "unknown", doc?.plan.exclusions ?? []);
  let envelope: SealedRelease | null = null; let tables: Record<string, Record<string, unknown>[]> | null = null;
  let bindingOk = true; let splitOk = false; let rightsOk = false;
  let splits: Record<string, { connected_components: string; supervision_units: string }> =
    { train: { connected_components: "0", supervision_units: "0" }, validation: { connected_components: "0", supervision_units: "0" }, test: { connected_components: "0", supervision_units: "0" } };
  let violations: SplitViolation[] = [];
  try {
    if (!manifestBytes) throw new Error(`manifest.json: ${resolve(args.manifestPath)} is missing or unreadable`);
    envelope = parseStrictJson(decodeText(manifestBytes, "manifest.json")) as SealedRelease;
    seen.observed_release_id = (envelope.release_id as string | undefined) ?? null;
    seen.profile_digest = (envelope.body?.["profile_digest"] as string | undefined) ?? null;
    seen.plan_digest = (envelope.body?.["source_plan"] as string | undefined) ?? null;
    seen.scope_ref = (envelope.body?.["scope_ref"] as string | undefined) ?? null; seen.purpose_ref = (envelope.body?.["purpose_ref"] as string | undefined) ?? null;
    seen.input_schema = doc?.schema ?? null;
    let sealed: SealedReceipt | null = null;
    try { sealed = loadSealed(args.manifestPath); seen.expected_release_id = sealed.body["release_id"] ?? null; seen.fragment_catalog_digest = sealed.body["fragment_catalog_digest"] ?? null; }
    catch (e) { bindingOk = false; diagnostics.push(msg(e)); }
    if (sealed) {
      if (seen.expected_release_id !== seen.observed_release_id) { bindingOk = false; diagnostics.push(`release_id: observed ${String(seen.observed_release_id)} does not match the sealed build receipt ${String(seen.expected_release_id)}`); }
      if (sealed.body["input_sha256"] !== inputs.source_plan) { bindingOk = false; diagnostics.push("input_sha256: source plan digest does not match the sealed build receipt"); }
      if (sealed.body["source_plan_digest"] !== seen.plan_digest) { bindingOk = false; diagnostics.push("source_plan_digest: release source_plan child does not match the sealed build receipt"); }
    }
    if (doc && envelope) {
      const sp = envelope.source_plan as unknown as Record<string, unknown>; const p = doc.plan as unknown as Record<string, unknown>;
      const planFields: [string, unknown, unknown][] = ["scope_ref", "purpose_ref", "permitted_use", "family_id", "split", "cutoff_ref", "grouping", "exclusions"]
        .map((k) => [k, sp[k], p[k]]);
      const mismatch = planFields.find(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b));
      if (mismatch) { diagnostics.push(`split: release source_plan.${mismatch[0]} does not match the source plan`); }
      else {
        const pol = envelope.policies as unknown as Record<string, unknown>;
        rightsOk = pol["permitted_use"] === doc.plan.permitted_use && pol["purpose_ref"] === doc.plan.purpose_ref && pol["byte_view"] === "committed-source";
        if (!rightsOk) diagnostics.push("rights: release policies do not match the source plan permitted_use/purpose_ref or byte_view");
      }
    }
    const profile = await bindArrowProfile();
    if (!Array.isArray(envelope.files)) throw new Error("files: manifest.json catalogue is missing");
    tables = decodeCorpusTables(profile, dirname(resolve(args.manifestPath)), envelope.files) as Record<string, Record<string, unknown>[]>;
    seen.coverage_digest = coverageDigestOf(tables["coverage"] ?? []);
    seen.logical_state_digest = logicalStateDigest(profile, tables);
    const ev = splitEvaluation(tables, doc); splits = ev.splits; violations = ev.violations;
    splitOk = ev.ok && bindingsMatchPlan(doc, envelope);
    if (ev.violations.length) diagnostics.push(`split: ${ev.violations.length} connected component(s) cross splits: ${ev.violations.map((v) => v.id).join(", ")}`);
  } catch (e) { diagnostics.push(msg(e)); }
  checks.split = splitOk ? "pass" : "fail"; checks.rights = rightsOk ? "pass" : "fail";
  const result = splitOk && rightsOk && bindingOk && diagnostics.length === 0 ? "pass" : "fail";
  if (result === "fail" && diagnostics.length === 0) diagnostics.push("split: verification failed");
  const body = verifyBody(build, { ...seen, checks, command: "projection verify-split", inputs, policy, result, splits, violations,
    disposition: result === "pass" ? "partial" : "refused", diagnostics });
  return { exitCode: result === "pass" ? 0 : 1, receipt: sealReceipt(body, VERIFY_DOMAIN, true) };
}
function bindingsMatchPlan(doc: CommittedPlanDoc | null, envelope: SealedRelease | null): boolean {
  if (doc === null || envelope === null) return false;
  const sp = envelope.source_plan as unknown as Record<string, unknown>; const p = doc.plan as unknown as Record<string, unknown>;
  return ["scope_ref", "purpose_ref", "permitted_use", "family_id", "split", "cutoff_ref", "grouping", "exclusions"]
    .every((k) => JSON.stringify(sp[k]) === JSON.stringify(p[k]));
}
