// L14be (SPEC §0.4, §1.4, §3.6, §7.6, §9.2-§9.5, §11, §13.4): closed parsing of
// `engram.eval.judge-run-manifest/v1.1` over the L14bd types (envelope + entry
// point; per-group checks in L14be2 `judge-ext-manifest-groups.ts`). Inherited
// v1 payload members are enforced by delegating a mapped synthetic v1 payload
// to the frozen v1 parser (its schema literal still refuses v1.1 bytes directly,
// §9.3); the extension delta (seat identities, deterministic registry binding,
// cache provenance shape, semantic unresolved rows) is enforced here. Discovery
// is barred on the wire (§0.4). Registered verification stays with L14bg.
// Never throws: every refusal is a coded result.
import { canonicalBytes, digestOfPreimage, parseCanonicalJsonObject } from "../ontology-guardian/canonical.js";
import { compareExtJudgeIdentity } from "./judge-ext-identity.js";
import { checkExtManifestGroups, manifestIdentity, manifestPair, manifestRefusal, requireManifest } from "./judge-ext-manifest-groups.js";
import type { ExtJudgeRunManifest } from "./judge-ext-manifest-types.js";
import { EXT_SEMANTIC_UNRESOLVED_STATUSES } from "./judge-ext-run-ledger.js";
import { judgeRunManifestDigest, parseJudgeRunManifest, type JudgeRunManifestPayload } from "./judge-manifest.js";
import { checkKeys, dig, isObj, nat, type Rec } from "./judge-verify-closed-base.js";
import type { ExtJudgeIdentity } from "./judge-ext-types.js";
export type ExtJudgeRunManifestResult = { readonly ok: true; readonly manifest: ExtJudgeRunManifest } | { readonly ok: false; readonly reason: string };
const REMOVED = ["primaryJudgeFileDigest", "primaryJudgeFileSha256", "auditPrimaryJudgeFileDigest",
  "auditPrimaryJudgeFileSha256", "tieBreakFileDigest", "tieBreakFileSha256"];
const EXT_ONLY = ["diagnosticJudgeUnitCount", "booleanDisagreementUnits", "categoryOnlyDisagreementUnits", "booleanTieBreakKeyCount",
  "categoryTieBreakKeyCount", "categoryOnlyTieBreakKeyCount", "evidenceGroups", "obligationMappings", "budgetScopes", "deterministicRegistry"];
const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA", ID = "INVALID_JUDGE_EXT_IDENTITY", DIG = "INVALID_JUDGE_EXT_DIGEST";
const v1Id = (i: ExtJudgeIdentity): Rec => ({ model: i.model, modelVersion: i.modelVersion ?? null, promptDigest: i.promptDigest });
const synthEntry = (e: Rec): Rec => {
  if (!EXT_SEMANTIC_UNRESOLVED_STATUSES.some((s) => s === e.status)) return e;
  requireManifest(e.stage === "tiebreak" && !("subCause" in e), SCHEMA);
  return { stage: "tiebreak", status: "budget_cap_stopped" };
};
function parseInner(value: unknown, auditCounts?: readonly number[]): ExtJudgeRunManifest {
  requireManifest(isObj(value), SCHEMA);
  canonicalBytes(value);
  const m = value as Rec;
  requireManifest(REMOVED.every((k) => !Object.hasOwn(m, k)), SCHEMA);
  requireManifest(m.schema === "engram.eval.judge-run-manifest/v1.1" && m.claimLevel !== "discovery", SCHEMA);
  const sealed = m.partition === "eval-sealed";
  EXT_ONLY.slice(0, 6).forEach((k) => requireManifest(nat(m[k]), SCHEMA));
  const primaries = manifestPair(m.primaryJudges);
  const tieId = manifestIdentity(m.tieBreaker);
  const seatIds = (m.primarySeats as unknown[]).map((s) => manifestIdentity((s as Rec).identity)).sort(compareExtJudgeIdentity);
  requireManifest(canonicalBytes(seatIds) === canonicalBytes(primaries), ID);
  const tieSeat = manifestIdentity((m.tieBreakerSeat as Rec).identity);
  requireManifest(compareExtJudgeIdentity(tieId, tieSeat) === 0, ID);
  const files = checkExtManifestGroups(m, auditCounts);
  const reg = checkKeys(m.deterministicRegistry, ["deterministicUnresolvedDigest", "deterministicUnresolvedSha256"], [], "registry binding");
  requireManifest(dig(reg.deterministicUnresolvedDigest) && dig(reg.deterministicUnresolvedSha256), DIG);
  const mappedProv = (m.inputCacheProvenance as unknown[]).map((raw) => {
    const e = checkKeys(raw, ["manifestDigest", "fileSha256", "partition", "claimLevel"], [], "provenance entry");
    return { manifestDigest: e.manifestDigest, primaryJudgeFileSha256: e.fileSha256, auditPrimaryJudgeFileSha256: null,
      tieBreakFileSha256: null, partition: e.partition, claimLevel: e.claimLevel };
  });
  requireManifest(isObj(m.unresolvedLedger), SCHEMA);
  const synthUnres = Object.fromEntries(Object.entries(m.unresolvedLedger as Rec).map(([k, e]) =>
    [k, synthEntry(checkKeys(e, ["stage", "status"], ["subCause"], "unresolved entry"))]));
  const firstRes = files.find((f) => f.population === "residual");
  const firstAudit = files.find((f) => f.population === "audit");
  const rd = firstRes?.semanticDigest ?? reg.deterministicUnresolvedDigest;
  const rs = firstRes?.fileSha256 ?? reg.deterministicUnresolvedSha256;
  const synthBase: Rec = { ...m, schema: "engram.eval.judge-run-manifest/v1",
    primarySeats: (m.primarySeats as Rec[]).map((s) => ({ ...s, identity: v1Id(manifestIdentity(s.identity)) })),
    tieBreakerSeat: { ...(m.tieBreakerSeat as Rec), identity: v1Id(tieSeat) },
    primaryJudgeFileDigest: rd, primaryJudgeFileSha256: rs, tieBreakFileDigest: sealed ? null : rd, tieBreakFileSha256: sealed ? null : rs,
    auditPrimaryJudgeFileDigest: firstAudit?.semanticDigest ?? null, auditPrimaryJudgeFileSha256: firstAudit?.fileSha256 ?? null,
    inputCacheProvenance: mappedProv, unresolvedLedger: synthUnres, primaryJudges: primaries.map(v1Id), tieBreaker: v1Id(tieId) };
  EXT_ONLY.forEach((k) => { delete synthBase[k]; });
  parseJudgeRunManifest({ ...synthBase, manifestDigest: judgeRunManifestDigest(synthBase as unknown as JudgeRunManifestPayload) });
  const { manifestDigest, ...payload } = m;
  requireManifest(dig(manifestDigest) && manifestDigest === digestOfPreimage(payload), DIG);
  return value as ExtJudgeRunManifest;
}
function decodeManifest(bytes: Uint8Array): Rec {
  const code = "INVALID_JUDGE_EXT_BYTES";
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { requireManifest(false, code); }
  const parsed = parseCanonicalJsonObject(text.slice(0, -1));
  requireManifest(text.endsWith("\n") && parsed.ok, code);
  return parsed.value;
}
// Supply independently reconstructed audit counts in canonical evidence-group order for a multi-group run with audits.
export function parseExtJudgeRunManifest(value: unknown, auditCounts?: readonly number[]): ExtJudgeRunManifestResult {
  try { return { ok: true, manifest: parseInner(value instanceof Uint8Array ? decodeManifest(value) : value, auditCounts) }; }
  catch (error) { return { ok: false, reason: manifestRefusal(error) }; }
}
