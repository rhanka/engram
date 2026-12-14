// L14bc (SPEC §9.2, §9.4.2-9.4.3, §13.4): evidence groups bind one registered primary pair, the
// applicable third identity and one budget scope; residual, audit and diagnostic populations stay
// in separate files, and K_max is computed once per scope over headline occurrences, never reset,
// multiplied or transferred per group. Classification of disagreements is the caller's (L14a/L14ba).
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { computeKMax, type TieBreakBudget } from "./judge-budget.js";
import { compareExtJudgeIdentity, parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { byString } from "./judge-run-closed.js";
import { isPlain, trimmed } from "./task-card.js";
import type { Digest, ExtJudgeIdentity, PrimaryJudges } from "./judge-ext-types.js";
export type ExtEvidencePopulation = "residual" | "audit" | "diagnostic";
export interface ExtEvidenceFileSlot { readonly population: ExtEvidencePopulation; readonly judgeKeys: readonly Digest[]; readonly occurrenceCount: number; }
export interface ExtEvidenceGroup { readonly budgetScopeId: string; readonly primaryJudges: PrimaryJudges;
  readonly tieBreaker?: ExtJudgeIdentity; readonly files: readonly ExtEvidenceFileSlot[]; readonly occurrenceCount: number; }
export interface ExtBudgetScope { readonly budgetScopeId: string; readonly headlineCount: number;
  readonly uniqueHeadlineJudgeKeyCount: number; readonly kMax: number; }
export type ExtRunGroupsResult = { readonly ok: true; readonly groups: readonly ExtEvidenceGroup[]; readonly scopes: readonly ExtBudgetScope[] }
  | { readonly ok: false; readonly reason: string };
const POPULATIONS: readonly ExtEvidencePopulation[] = ["residual", "audit", "diagnostic"];
const OCC_KEYS: readonly string[] = ["judgeKey", "population", "budgetScopeId", "primaryJudges", "tieBreaker"];
type Slot = { keys: Set<Digest>; count: number };
const fail = (reason: string): ExtRunGroupsResult => ({ ok: false, reason: `eval-judge-ext-run-groups: ${reason}` });
export function groupExtRunOccurrences(value: unknown, budget: TieBreakBudget): ExtRunGroupsResult {
  if (!Array.isArray(value)) { return fail("occurrences must be an array"); }
  try { computeKMax(budget, 0); }
  catch { return fail("tieBreakBudget must be a closed tie-break budget"); }
  const groupMap = new Map<string, { s: string; j: PrimaryJudges; t: ExtJudgeIdentity | undefined; files: Map<ExtEvidencePopulation, Slot> }>();
  const scopeMap = new Map<string, { headline: number; keys: Set<Digest> }>();
  for (const raw of value) {
    if (!isPlain(raw) || !Object.keys(raw).every((k) => OCC_KEYS.includes(k))) { return fail("occurrence must be closed"); }
    const judgeKey = raw.judgeKey, population = raw.population as ExtEvidencePopulation, scopeId = raw.budgetScopeId;
    if (!isDigest(judgeKey)) { return fail("judgeKey must be 64 lowercase hexadecimal digits"); }
    if (typeof population !== "string" || !POPULATIONS.includes(population)) { return fail("population must be residual, audit or diagnostic"); }
    if (!trimmed(scopeId)) { return fail("budgetScopeId must be a trimmed non-empty string"); }
    if (!Array.isArray(raw.primaryJudges) || raw.primaryJudges.length !== 2) { return fail("primaryJudges must hold exactly two identities"); }
    const p0 = parseExtJudgeIdentity((raw.primaryJudges as unknown[])[0]), p1 = parseExtJudgeIdentity((raw.primaryJudges as unknown[])[1]);
    if (!p0.ok) { return fail(p0.reason); }
    if (!p1.ok) { return fail(p1.reason); }
    if (p0.identity.model === p1.identity.model) { return fail("primary judge models must differ"); }
    if (compareExtJudgeIdentity(p0.identity, p1.identity) >= 0) { return fail("primaryJudges must be strictly sorted and distinct"); }
    const tieParsed = Object.hasOwn(raw, "tieBreaker") ? parseExtJudgeIdentity(raw.tieBreaker) : undefined;
    if (tieParsed !== undefined && !tieParsed.ok) { return fail(tieParsed.reason); }
    if (tieParsed?.ok && (tieParsed.identity.model === p0.identity.model || tieParsed.identity.model === p1.identity.model)) {
      return fail("tieBreaker must differ from both primaries");
    }
    const tie = tieParsed?.ok ? tieParsed.identity : undefined;
    const groupKey = canonicalBytes([scopeId, [p0.identity, p1.identity], tie ?? null]);
    const grp = groupMap.get(groupKey) ?? { s: scopeId, j: Object.freeze([p0.identity, p1.identity]), t: tie, files: new Map<ExtEvidencePopulation, Slot>() };
    groupMap.set(groupKey, grp);
    const slot = grp.files.get(population) ?? { keys: new Set<Digest>(), count: 0 };
    grp.files.set(population, slot);
    slot.keys.add(judgeKey);
    slot.count += 1;
    const sc = scopeMap.get(scopeId) ?? { headline: 0, keys: new Set<Digest>() };
    scopeMap.set(scopeId, sc);
    if (population !== "diagnostic") { sc.headline += 1; }
    if (population !== "diagnostic") { sc.keys.add(judgeKey); }
  }
  const groups = [...groupMap.entries()].sort((x, y) => byString(x[0], y[0])).map(([, g]) => {
    const files = POPULATIONS.filter((p) => g.files.has(p)).map((p) => { const s = g.files.get(p)!;
      return Object.freeze({ population: p, judgeKeys: Object.freeze([...s.keys].sort(byString)), occurrenceCount: s.count }); });
    return Object.freeze({ budgetScopeId: g.s, primaryJudges: g.j, ...(g.t === undefined ? {} : { tieBreaker: g.t }),
      files: Object.freeze(files), occurrenceCount: files.reduce((n, f) => n + f.occurrenceCount, 0) });
  });
  const scopes = [...scopeMap.entries()].sort((x, y) => byString(x[0], y[0])).map(([id, sc]) =>
    Object.freeze({ budgetScopeId: id, headlineCount: sc.headline, uniqueHeadlineJudgeKeyCount: sc.keys.size, kMax: computeKMax(budget, sc.headline) }));
  return { ok: true, groups: Object.freeze(groups), scopes: Object.freeze(scopes) };
}
