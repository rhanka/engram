// L14be2 (SPEC §9.2-§9.5, §13.4): per-group closed checks for the v1.1 manifest:
// evidence groups (sorted distinct primaries, third consistency, sealed groups
// omit the third, files in population order), file presence iff the population
// is non-empty, budget scopes and obligation mappings sorted unique. Coded
// refusals only; the caller wraps them in its never-throw result.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { compareExtJudgeIdentity, parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { EXT_EVIDENCE_POPULATIONS as POPULATIONS } from "./judge-ext-manifest-types.js";
import { checkKeys, dig, nat, need, txt, type Rec } from "./judge-verify-closed-base.js";
import type { ExtJudgeIdentity } from "./judge-ext-types.js";
const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA", ORDER = "INVALID_JUDGE_EXT_ORDER", ID = "INVALID_JUDGE_EXT_IDENTITY";
const identityOf = (v: unknown): ExtJudgeIdentity => { const r = parseExtJudgeIdentity(v); return r.ok ? r.identity : need(false, ID, r.reason) as never; };
export function checkExtManifestGroups(m: Rec, sealed: boolean): readonly Rec[] {
  const n = (k: string): number => m[k] as number;
  let prevGroup = "", prevScope = "", prevUnit = "";
  (m.evidenceGroups as unknown[]).forEach((raw) => {
    const g = checkKeys(raw, ["budgetScopeId", "primaryJudges", "files"], ["tieBreaker"], "evidence group");
    const pair = [identityOf((g.primaryJudges as unknown[])[0]), identityOf((g.primaryJudges as unknown[])[1])];
    const tie = Object.hasOwn(g, "tieBreaker") ? identityOf(g.tieBreaker) : undefined;
    need(txt(g.budgetScopeId) && Array.isArray(g.files) && g.files.length > 0, SCHEMA, "evidence group malformed");
    need(pair[0]!.model !== pair[1]!.model && compareExtJudgeIdentity(pair[0]!, pair[1]!) < 0, ID,
      "group primaries must be sorted distinct");
    need((tie === undefined || (tie.model !== pair[0]!.model && tie.model !== pair[1]!.model)) && (!sealed || tie === undefined), ID,
      "tie inconsistent");
    let prevPop = -1;
    (g.files as unknown[]).forEach((rawFile) => {
      const f = checkKeys(rawFile, ["population", "semanticDigest", "fileSha256"], [], "evidence file binding");
      need(POPULATIONS.includes(f.population as never) && dig(f.semanticDigest) && dig(f.fileSha256), SCHEMA,
        "evidence file binding malformed");
      const idx = POPULATIONS.indexOf(f.population as never);
      need(idx > prevPop, ORDER, "group files must follow population order");
      prevPop = idx;
    });
    const gkey = canonicalBytes([g.budgetScopeId, pair, tie ?? null]);
    need(prevGroup < gkey, ORDER, "groups sorted unique");
    prevGroup = gkey;
  });
  const files = (m.evidenceGroups as Rec[]).flatMap((g) => g.files as Rec[]);
  const pops = files.map((f) => f.population);
  need(pops.includes("audit") === (n("auditJudgeUnitCount") > 0) && pops.includes("diagnostic") === (n("diagnosticJudgeUnitCount") > 0) &&
    pops.includes("residual") === (n("residualJudgeUnitCount") > 0), SCHEMA, "files present iff populations non-empty");
  (m.budgetScopes as Rec[]).forEach((raw) => {
    const s = checkKeys(raw, ["budgetScopeId", "headlineCount", "uniqueHeadlineJudgeKeyCount", "kMax"], [], "scope");
    need(txt(s.budgetScopeId) && nat(s.headlineCount) && nat(s.uniqueHeadlineJudgeKeyCount) && nat(s.kMax), SCHEMA,
      "budget scope malformed");
    need(prevScope < (s.budgetScopeId as string), ORDER, "budgetScopes must be sorted unique");
    prevScope = s.budgetScopeId as string;
  });
  (m.obligationMappings as unknown[]).forEach((raw) => {
    const e = checkKeys(raw, ["unitId", "judgeKey", "population"], [], "obligation mapping");
    need(txt(e.unitId) && dig(e.judgeKey) && POPULATIONS.includes(e.population as never), SCHEMA, "obligation mapping malformed");
    need(prevUnit < (e.unitId as string), ORDER, "obligationMappings must be sorted unique");
    prevUnit = e.unitId as string;
  });
  return files;
}
