// L14be (SPEC §0.4, §1.4, §3.6, §7.6, §9.2-§9.5, §11, §13.4): closed parsing of
// `engram.eval.judge-run-manifest/v1.1` over the L14bd types (envelope + entry
// point; per-group checks in L14be2 `judge-ext-manifest-groups.ts`). Inherited
// v1 payload members are enforced by delegating a mapped synthetic v1 payload
// to the frozen v1 parser (its schema literal still refuses v1.1 bytes directly,
// §9.3); the extension delta (seat identities, deterministic registry binding,
// cache provenance shape, semantic unresolved rows) is enforced here. Discovery
// is barred on the wire (§0.4). Registered verification stays with L14bg.
// Never throws: every refusal is a coded result.
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { compareExtJudgeIdentity, parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { checkExtManifestGroups } from "./judge-ext-manifest-groups.js";
import type { ExtJudgeRunManifest } from "./judge-ext-manifest-types.js";
import { EXT_SEMANTIC_UNRESOLVED_STATUSES } from "./judge-ext-run-ledger.js";
import { judgeRunManifestDigest, parseJudgeRunManifest, type JudgeRunManifestPayload } from "./judge-manifest.js";
import { checkKeys, dig, isObj, nat, need, type Rec } from "./judge-verify-closed-base.js";
import type { ExtJudgeIdentity } from "./judge-ext-types.js";
export type ExtJudgeRunManifestResult = { readonly ok: true; readonly manifest: ExtJudgeRunManifest } | { readonly ok: false; readonly reason: string };
const REMOVED = ["primaryJudgeFileDigest", "primaryJudgeFileSha256", "auditPrimaryJudgeFileDigest",
  "auditPrimaryJudgeFileSha256", "tieBreakFileDigest", "tieBreakFileSha256"];
const EXT_ONLY = ["diagnosticJudgeUnitCount", "booleanDisagreementUnits", "categoryOnlyDisagreementUnits", "booleanTieBreakKeyCount",
  "categoryTieBreakKeyCount", "categoryOnlyTieBreakKeyCount", "evidenceGroups", "obligationMappings", "budgetScopes", "deterministicRegistry"];
const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA", ID = "INVALID_JUDGE_EXT_IDENTITY", DIG = "INVALID_JUDGE_EXT_DIGEST";
const identityOf = (v: unknown): ExtJudgeIdentity => { const r = parseExtJudgeIdentity(v); return r.ok ? r.identity : need(false, ID, r.reason) as never; };
const v1Id = (i: ExtJudgeIdentity): Rec => ({ model: i.model, modelVersion: i.modelVersion ?? null, promptDigest: i.promptDigest });
const synthEntry = (e: Rec): Rec => {
  if (!EXT_SEMANTIC_UNRESOLVED_STATUSES.some((s) => s === e.status)) {
    return e;
  }
  need(e.stage === "tiebreak" && !("subCause" in e), SCHEMA, "closed tiebreak row");
  return { stage: "tiebreak", status: "budget_cap_stopped" };
};
function parseInner(value: unknown): ExtJudgeRunManifest {
  need(isObj(value), SCHEMA, "manifest must be an object");
  const m = value as Rec;
  need(REMOVED.every((k) => !Object.hasOwn(m, k)), SCHEMA, "extension manifest must not carry v1 file-digest members");
  need(m.schema === "engram.eval.judge-run-manifest/v1.1" && m.claimLevel !== "discovery", SCHEMA, "schema must be v1.1; discovery barred");
  const sealed = m.partition === "eval-sealed";
  const n = (k: string): number => m[k] as number;
  EXT_ONLY.slice(0, 6).forEach((k) => need(nat(m[k]), SCHEMA, `${k} must be a non-negative integer`));
  const primaries = [identityOf((m.primaryJudges as unknown[])[0]), identityOf((m.primaryJudges as unknown[])[1])];
  const tieId = identityOf(m.tieBreaker);
  const seatIds = (m.primarySeats as unknown[]).map((s) => identityOf((s as Rec).identity)).sort(compareExtJudgeIdentity);
  need(canonicalBytes(seatIds) === canonicalBytes(primaries), ID, "primarySeats identities must equal primaryJudges");
  const files = checkExtManifestGroups(m, sealed);
  const reg = checkKeys(m.deterministicRegistry, ["deterministicUnresolvedDigest", "deterministicUnresolvedSha256"], [], "registry binding");
  const mappedProv = (m.inputCacheProvenance as unknown[]).map((raw) => {
    const e = checkKeys(raw, ["manifestDigest", "fileSha256", "partition", "claimLevel"], [], "provenance entry");
    return { manifestDigest: e.manifestDigest, primaryJudgeFileSha256: e.fileSha256, auditPrimaryJudgeFileSha256: null,
      tieBreakFileSha256: null, partition: e.partition, claimLevel: e.claimLevel };
  });
  need(isObj(m.unresolvedLedger), SCHEMA, "unresolvedLedger must be a map");
  const synthUnres = Object.fromEntries(Object.entries(m.unresolvedLedger as Rec).map(([k, e]) =>
    [k, synthEntry(checkKeys(e, ["stage", "status"], ["subCause"], "unresolved entry"))]));
  const firstRes = files.find((f) => f.population === "residual");
  const firstAudit = files.find((f) => f.population === "audit");
  const hasAudit = n("auditJudgeUnitCount") > 0;
  const rd = firstRes?.semanticDigest ?? reg.deterministicUnresolvedDigest;
  const rs = firstRes?.fileSha256 ?? reg.deterministicUnresolvedSha256;
  const synthBase: Rec = { ...m, schema: "engram.eval.judge-run-manifest/v1",
    primarySeats: (m.primarySeats as Rec[]).map((s) => ({ ...s, identity: v1Id(identityOf(s.identity)) })),
    tieBreakerSeat: { ...(m.tieBreakerSeat as Rec), identity: v1Id(identityOf((m.tieBreakerSeat as Rec).identity)) },
    primaryJudgeFileDigest: rd, primaryJudgeFileSha256: rs, tieBreakFileDigest: sealed ? null : rd, tieBreakFileSha256: sealed ? null : rs,
    auditPrimaryJudgeFileDigest: hasAudit ? firstAudit!.semanticDigest : null, auditPrimaryJudgeFileSha256: hasAudit ? firstAudit!.fileSha256 : null,
    inputCacheProvenance: mappedProv, unresolvedLedger: synthUnres, primaryJudges: primaries.map(v1Id), tieBreaker: v1Id(tieId) };
  EXT_ONLY.forEach((k) => { delete synthBase[k]; });
  parseJudgeRunManifest({ ...synthBase, manifestDigest: judgeRunManifestDigest(synthBase as unknown as JudgeRunManifestPayload) });
  const copy: Rec = { ...m };
  delete copy.manifestDigest;
  need(dig(m.manifestDigest) && m.manifestDigest === digestOfPreimage(copy), DIG, "manifestDigest mismatch");
  return value as ExtJudgeRunManifest;
}
export function parseExtJudgeRunManifest(value: unknown): ExtJudgeRunManifestResult {
  try { return { ok: true, manifest: parseInner(value) }; }
  catch (error) { return { ok: false, reason: error instanceof Error ? error.message : "eval-judge-ext-manifest: malformed manifest" }; }
}
