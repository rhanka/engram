// L14be2 (SPEC §9.2-§9.5, §13.4): per-group closed checks for the v1.1 manifest:
// evidence groups (sorted distinct primaries, third consistency, sealed groups
// omit the third, files in population order), file presence iff the population
// is non-empty, budget scopes and obligation mappings sorted unique. Coded
// refusals only; the caller wraps them in its never-throw result.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { compareExtJudgeIdentity, parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { EXT_EVIDENCE_POPULATIONS as POPULATIONS } from "./judge-ext-manifest-types.js";
import { checkKeys, dig, nat, txt, type Rec } from "./judge-verify-closed-base.js";
import type { ExtJudgeIdentity, PrimaryJudges } from "./judge-ext-types.js";
const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA", ORDER = "INVALID_JUDGE_EXT_ORDER", ID = "INVALID_JUDGE_EXT_IDENTITY";
const refusals = [SCHEMA, ORDER, ID, "INVALID_JUDGE_EXT_DIGEST", "INVALID_JUDGE_EXT_BYTES"].map((code) => ({ code, token: Symbol(code) }));
export function requireManifest(condition: unknown, code: string): asserts condition {
  if (!condition) throw refusals.find((refusal) => refusal.code === code)?.token;
}
export const manifestRefusal = (error: unknown): string => refusals.find((refusal) => refusal.token === error)?.code ?? SCHEMA;
export function manifestIdentity(value: unknown): ExtJudgeIdentity {
  const parsed = parseExtJudgeIdentity(value);
  requireManifest(parsed.ok, ID);
  return parsed.identity;
}
export function manifestPair(value: unknown): PrimaryJudges {
  requireManifest(Array.isArray(value) && value.length === 2, ID);
  return [manifestIdentity(value[0]), manifestIdentity(value[1])];
}

const ascending = (values: readonly (string | number)[]) => requireManifest(values.every((v, i) => i === 0 || values[i - 1]! < v), ORDER);

export function checkExtManifestGroups(m: Rec, auditCounts?: readonly number[]): readonly Rec[] {
  const groups = m.evidenceGroups as unknown[], total = m.auditJudgeUnitCount as number;
  requireManifest(auditCounts === undefined ? total === 0 || groups.length === 1 :
    Array.isArray(auditCounts) && auditCounts.length === groups.length && auditCounts.reduce((sum, n) => sum + n, 0) === total, SCHEMA);
  ascending(groups.map((raw, index) => {
    const g = checkKeys(raw, ["budgetScopeId", "primaryJudges", "files"], ["tieBreaker"], "evidence group");
    const [a, b] = manifestPair(g.primaryJudges);
    const tie = Object.hasOwn(g, "tieBreaker") ? manifestIdentity(g.tieBreaker) : undefined;
    requireManifest(a.model !== b.model && compareExtJudgeIdentity(a, b) < 0, ID);
    requireManifest(!tie || (m.partition !== "eval-sealed" && tie.model !== a.model && tie.model !== b.model), ID);
    requireManifest(txt(g.budgetScopeId) && Array.isArray(g.files) && g.files.length > 0, SCHEMA);
    const bindings = g.files.map((f) => checkKeys(f, ["population", "semanticDigest", "fileSha256"], [], "evidence file binding"));
    requireManifest(bindings.every((f) => POPULATIONS.includes(f.population as never) && dig(f.semanticDigest) && dig(f.fileSha256)), SCHEMA);
    ascending(bindings.map((f) => POPULATIONS.indexOf(f.population as never)));
    const count = auditCounts === undefined ? total : auditCounts[index];
    requireManifest(nat(count) && bindings.some((f) => f.population === "audit") === (count! > 0), SCHEMA);
    return canonicalBytes([g.budgetScopeId, [a, b], tie ?? null]);
  }));
  const files = (groups as Rec[]).flatMap((g) => g.files as Rec[]);
  requireManifest(files.some((f) => f.population === "residual") === ((m.residualJudgeUnitCount as number) > 0) &&
    files.some((f) => f.population === "diagnostic") === ((m.diagnosticJudgeUnitCount as number) > 0), SCHEMA);
  ascending((m.budgetScopes as unknown[]).map((raw) => {
    const s = checkKeys(raw, ["budgetScopeId", "headlineCount", "uniqueHeadlineJudgeKeyCount", "kMax"], [], "scope");
    requireManifest(txt(s.budgetScopeId) && nat(s.headlineCount) && nat(s.uniqueHeadlineJudgeKeyCount) && nat(s.kMax), SCHEMA);
    return s.budgetScopeId as string;
  }));
  ascending((m.obligationMappings as unknown[]).map((raw) => {
    const e = checkKeys(raw, ["unitId", "judgeKey", "population"], [], "obligation mapping");
    requireManifest(txt(e.unitId) && dig(e.judgeKey) && POPULATIONS.includes(e.population as never), SCHEMA);
    return e.unitId as string;
  }));
  return files;
}
