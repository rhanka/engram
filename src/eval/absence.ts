// EM-M2a1 (SPEC §4 lines 221-255, §7 abstention/failure bias, §8 upstream S2 units): the run-output
// absence validator. The closed token list is passed in, so this module loads no card. A run-output
// row is a closed `{ articleId, values?, failureCode?, unread? }` object: free-text absence never
// reaches a judge or scorer, ABSENT_NO_EVIDENCE scores as an abstention, and per-article S2 accounting
// keeps failed and unread inputs in the denominators without dropping gold. Pure only: no port, no
// clock, no network.
export const ABSENT_CONFIRMED_SHAPE = "ABSENT_CONFIRMED_SHAPE";
export const ABSENT_NO_EVIDENCE = "ABSENT_NO_EVIDENCE";
// SPEC §4 minimum tokens: a card list that drops one of them is refused, never silently widened.
export const MINIMUM_ABSENCE_TOKENS: readonly string[] = Object.freeze([ABSENT_CONFIRMED_SHAPE, ABSENT_NO_EVIDENCE]);
const TOKEN_SHAPE = /^ABSENT_[A-Z0-9_]+$/;
const FREE_TEXT_EXACT: readonly string[] = Object.freeze(["", "-", "--", "—", "?", "n/a", "na", "nil", "null", "none", "undefined"]);
const FREE_TEXT_PREFIXES: readonly string[] = Object.freeze(["absent", "no evidence", "no information", "no result",
  "not available", "not found", "not mentioned", "not present", "not specified", "not stated", "nothing", "unknown"]);
export type ArticleStatus = "resolved" | "abstained" | "failed" | "unread";
export interface ArticleAccounting {
  readonly articleId: string; readonly status: ArticleStatus; readonly absenceTokens: readonly string[];
  readonly positiveValues: number; readonly failureCode?: string;
}
export interface RunAbsenceCounts { readonly articles: number; readonly resolved: number; readonly abstained: number; readonly failed: number;
  readonly unread: number; readonly positiveValues: number; readonly absenceTokens: Readonly<Record<string, number>>;
  readonly failureCounts: Readonly<Record<string, number>>; }
export interface AbsenceRefusal { readonly articleId: string | null; readonly reason: string; }
export type RunAbsenceValidation = { readonly ok: true; readonly articles: readonly ArticleAccounting[]; readonly counts: RunAbsenceCounts }
  | { readonly ok: false; readonly refusals: readonly AbsenceRefusal[] };
const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
// Trimming, quote and sentence punctuation removal, whitespace collapse and casefold: "N/A", " n/a. "
// and "Not mentioned" all land on one free-text form.
const isFreeTextAbsence = (value: string): boolean => {
  const text = value.replace(/^[\s"']+|[\s".,!?:;]+$/g, "").replace(/\s+/g, " ").toLowerCase();
  return FREE_TEXT_EXACT.includes(text) || FREE_TEXT_PREFIXES.some((prefix) => text.startsWith(prefix));
};
const bump = (counts: Record<string, number>, key: string): void => { counts[key] = (counts[key] ?? 0) + 1; };

export function validateAbsenceTokens(tokens: unknown): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  if (!Array.isArray(tokens) || tokens.length === 0) return { ok: false, reason: "absence token list must be a non-empty array" };
  const kept = tokens as readonly unknown[];
  if (!kept.every(trimmed)) return { ok: false, reason: "absence token list entries must be trimmed non-empty strings" };
  if (new Set(kept).size !== kept.length) return { ok: false, reason: "absence token list must hold distinct tokens" };
  const missing = MINIMUM_ABSENCE_TOKENS.filter((token) => !kept.includes(token));
  if (missing.length > 0) return { ok: false, reason: `absence token list must include ${missing.join(", ")}` };
  return { ok: true };
}

// One refusal per malformed row or value: an ABSENT_-shaped token outside the card list is unnormalised
// absence too, and every offending article is reported so a repair pass sees the whole run.
function readArticle(row: unknown, tokens: ReadonlySet<string>): ArticleAccounting | AbsenceRefusal {
  if (!isPlain(row) || !Object.keys(row).every((key) => ["articleId", "values", "failureCode", "unread"].includes(key)))
    return { articleId: null, reason: "article row must be a closed object {articleId, values, failureCode, unread}" };
  const articleId = row.articleId;
  if (!trimmed(articleId)) return { articleId: null, reason: "articleId must be a trimmed non-empty string" };
  const [code, unread, values] = [row.failureCode, row.unread, row.values];
  if (code !== undefined && !trimmed(code)) return { articleId, reason: "failureCode must be a trimmed non-empty string when present" };
  if (unread !== undefined && typeof unread !== "boolean") return { articleId, reason: "unread must be a boolean when present" };
  if (code !== undefined && unread === true) return { articleId, reason: "an article cannot be both failed and unread" };
  if (values !== undefined && !Array.isArray(values)) return { articleId, reason: "values must be an array when present" };
  const found: string[] = [];
  let positives = 0;
  for (const value of (values ?? []) as readonly unknown[]) {
    if (typeof value === "string" && tokens.has(value)) found.push(value);
    else if (typeof value === "string" && TOKEN_SHAPE.test(value)) return { articleId, reason: `absence token ${value} is outside the closed token list` };
    else if (typeof value === "string" && isFreeTextAbsence(value)) return { articleId, reason: `free-text absence ${JSON.stringify(value)} is unnormalised` };
    else positives += 1;
  }
  const status: ArticleStatus = code !== undefined ? "failed" : unread ? "unread" : found.includes(ABSENT_NO_EVIDENCE) ? "abstained" : "resolved";
  const absenceTokens = Object.freeze([...found]);
  return Object.freeze({ articleId, status, absenceTokens, positiveValues: positives, ...(trimmed(code) ? { failureCode: code } : {}) });
}

function countOf(articles: readonly ArticleAccounting[]): RunAbsenceCounts {
  const of = (status: ArticleStatus): number => articles.filter((entry) => entry.status === status).length;
  const tokens: Record<string, number> = {};
  const failures: Record<string, number> = {};
  articles.forEach((entry) => entry.absenceTokens.forEach((token) => bump(tokens, token)));
  for (const entry of articles) if (entry.failureCode !== undefined) bump(failures, entry.failureCode);
  const positives = articles.reduce((sum, entry) => sum + entry.positiveValues, 0);
  return Object.freeze({ articles: articles.length, resolved: of("resolved"), abstained: of("abstained"), failed: of("failed"),
    unread: of("unread"), positiveValues: positives, absenceTokens: Object.freeze({ ...tokens }), failureCounts: Object.freeze({ ...failures }) });
}

export function validateRunAbsence(results: unknown, absenceTokens: unknown): RunAbsenceValidation {
  const listed = validateAbsenceTokens(absenceTokens);
  if (!listed.ok) return { ok: false, refusals: Object.freeze([{ articleId: null, reason: listed.reason }]) };
  if (!Array.isArray(results)) return { ok: false, refusals: Object.freeze([{ articleId: null, reason: "run results must be an array of article rows" }]) };
  const tokens: ReadonlySet<string> = new Set(absenceTokens as readonly string[]);
  const readings = results.map((row) => readArticle(row, tokens));
  const refusals = readings.filter((entry): entry is AbsenceRefusal => "reason" in entry);
  if (refusals.length > 0) return { ok: false, refusals: Object.freeze(refusals) };
  const articles = readings.filter((entry): entry is ArticleAccounting => "status" in entry);
  if (new Set(articles.map((entry) => entry.articleId)).size !== articles.length)
    return { ok: false, refusals: Object.freeze([{ articleId: null, reason: "run results hold a duplicate articleId" }]) };
  return { ok: true, articles: Object.freeze(articles), counts: countOf(articles) };
}
