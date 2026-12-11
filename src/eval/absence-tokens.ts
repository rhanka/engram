// EM-M2a1 (SPEC §4 lines 221-255, §7 abstention/failure bias, §8 upstream S2 units): the closed
// absence token list and its parsers (value-level readArticle, run-level validateRunAbsence). The
// list is passed in, so this module loads no card. A run-output row is a closed
// `{ articleId, values?, failureCode?, unread? }` object: free-text absence never reaches a judge or
// scorer, ABSENT_NO_EVIDENCE scores as an abstention, and per-article S2 accounting keeps failed and
// unread inputs in the denominators without dropping gold. The value domain is closed too: strings,
// booleans and finite numbers carry evidence, `null` is the §4 nulled unverifiable quote and stays out
// of the positive count, and every other placeholder — `undefined`, NaN, ±Infinity, object, array,
// function, symbol, bigint — is refused instead of being counted as a value. Array positions are read
// by index, so a sparse token list is refused instead of passing on `Array.every` skipping holes; any
// value inside the `ABSENT_` namespace, whatever its case or surrounding whitespace, is refused unless
// it is an exact member of the closed list. Tallies are null-prototype accumulators, so a card-chosen
// failure code such as `constructor`, `toString` or `__proto__` counts as a plain number. Pure only: no
// port, no clock, no network. Public entry: absence.ts; declaration contract: absence-types.ts.
import type {
  AbsenceRefusal,
  AbsenceTokenVerdict,
  ArticleAccounting,
  ArticleStatus,
  RunAbsenceCounts,
  RunAbsenceValidation,
} from "./absence-types.js";
export const ABSENT_CONFIRMED_SHAPE = "ABSENT_CONFIRMED_SHAPE";
export const ABSENT_NO_EVIDENCE = "ABSENT_NO_EVIDENCE";
// SPEC §4 minimum tokens: a card list that drops one of them is refused, never silently widened.
export const MINIMUM_ABSENCE_TOKENS: readonly string[] = Object.freeze([
  ABSENT_CONFIRMED_SHAPE,
  ABSENT_NO_EVIDENCE,
]);
const TOKEN_SHAPE = /^ABSENT_[A-Z0-9_]+$/;
// The reserved namespace, matched case-insensitively and across surrounding whitespace: a value that
// enters it must be an exact closed-list member, never a "close enough" spelling of one.
const ABSENT_NAMESPACE = /^\s*absent_/i;
const FREE_TEXT_EXACT: readonly string[] = Object.freeze([
  "",
  "-",
  "--",
  "—",
  "?",
  "n/a",
  "na",
  "nil",
  "null",
  "none",
  "undefined",
]);
// Word-boundary prefixes: "Absenteeism rose 12%" and "Nothingness" stay positive prose, "not mentioned" does not.
const FREE_TEXT_PREFIX = /^(?:absent|no (?:evidence|information|results?)|not (?:available|found|mentioned|present|specified|stated)|nothing|unknown)\b/;
const ROW_KEYS: readonly string[] = Object.freeze([
  "articleId",
  "values",
  "failureCode",
  "unread",
]);
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
// Trimming, quote and sentence punctuation removal, whitespace collapse and casefold: "N/A", " n/a. "
// and "Not mentioned" all land on one free-text form.
const isFreeTextAbsence = (value: string): boolean => {
  const text = value.replace(/^[\s"']+|[\s".,!?:;]+$/g, "").replace(/\s+/g, " ").toLowerCase();
  return FREE_TEXT_EXACT.includes(text) || FREE_TEXT_PREFIX.test(text);
};
const refusal = (articleId: string | null, reason: string): AbsenceRefusal => Object.freeze({
  articleId,
  reason,
});
const refusedRun = (refusals: readonly AbsenceRefusal[]): RunAbsenceValidation => Object.freeze({
  ok: false as const,
  refusals: Object.freeze(refusals),
});
const runRefusal = (reason: string): RunAbsenceValidation => refusedRun([refusal(null, reason)]);
const tokenAccepted: AbsenceTokenVerdict = Object.freeze({ ok: true as const });
const tokenRefusal = (reason: string): AbsenceTokenVerdict => Object.freeze({
  ok: false as const,
  reason,
});

export function validateAbsenceTokens(tokens: unknown): AbsenceTokenVerdict {
  if (!Array.isArray(tokens) || tokens.length === 0) return tokenRefusal("absence token list must be a non-empty array");
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!trimmed(token) || !TOKEN_SHAPE.test(token)) return tokenRefusal("absence token list entries must be trimmed ABSENT_[A-Z0-9_]+ tokens");
  }
  if (new Set(tokens).size !== tokens.length) return tokenRefusal("absence token list must hold distinct tokens");
  const missing = MINIMUM_ABSENCE_TOKENS.filter((token) => !tokens.includes(token));
  if (missing.length > 0) return tokenRefusal(`absence token list must include ${missing.join(", ")}`);
  return tokenAccepted;
}

// One refusal per malformed row or value: an ABSENT_-shaped token outside the card list is unnormalised
// absence too, and every offending article is reported so a repair pass sees the whole run.
function readArticle(row: unknown, tokens: ReadonlySet<string>): ArticleAccounting | AbsenceRefusal {
  if (!isPlain(row) || !Object.keys(row).every((key) => ROW_KEYS.includes(key)))
    return refusal(null, "article row must be a closed object {articleId, values, failureCode, unread}");
  const articleId = row.articleId;
  if (!trimmed(articleId)) return refusal(null, "articleId must be a trimmed non-empty string");
  const { failureCode: code, unread, values } = row;
  if (code !== undefined && !trimmed(code)) return refusal(articleId, "failureCode must be a trimmed non-empty string when present");
  if (unread !== undefined && typeof unread !== "boolean") return refusal(articleId, "unread must be a boolean when present");
  if (code !== undefined && unread === true) return refusal(articleId, "an article cannot be both failed and unread");
  if (values !== undefined && !Array.isArray(values)) return refusal(articleId, "values must be an array when present");
  const found: string[] = [];
  let positives = 0;
  for (const value of (values ?? []) as readonly unknown[]) {
    if (value === null) continue;
    if (value === undefined || (typeof value === "number" && Number.isNaN(value))) return refusal(articleId, "values must not hold undefined or NaN");
    if (typeof value === "string" && tokens.has(value)) found.push(value);
    else if (typeof value === "string" && TOKEN_SHAPE.test(value)) return refusal(articleId, `absence token ${value} is outside the closed token list`);
    else if (typeof value === "string" && ABSENT_NAMESPACE.test(value)) return refusal(articleId, `malformed absence token ${value}`);
    else if (typeof value === "string" && isFreeTextAbsence(value)) return refusal(articleId, `free-text absence ${JSON.stringify(value)} is unnormalised`);
    else if (typeof value === "string" || typeof value === "boolean") positives += 1;
    else if (typeof value === "number" && Number.isFinite(value)) positives += 1;
    else return refusal(articleId, "values must hold an extractable value: string, boolean or finite number");
  }
  const status: ArticleStatus = code !== undefined ? "failed" : unread === true ? "unread" : found.includes(ABSENT_NO_EVIDENCE) ? "abstained" : "resolved";
  const absenceTokens = Object.freeze([...found]);
  const derived = trimmed(code) ? { failureCode: code } : {};
  return Object.freeze({
    articleId,
    status,
    absenceTokens,
    positiveValues: positives,
    ...derived,
  });
}

export function validateRunAbsence(results: unknown, absenceTokens: unknown): RunAbsenceValidation {
  const verdict = validateAbsenceTokens(absenceTokens);
  if (!verdict.ok) return runRefusal(verdict.reason);
  if (!Array.isArray(results)) return runRefusal("run results must be an array of article rows");
  const tokens: ReadonlySet<string> = new Set(absenceTokens as readonly string[]);
  const seen = new Set<string>();
  const articles: ArticleAccounting[] = [];
  const refusals: AbsenceRefusal[] = [];
  for (const row of results) {
    const reading = readArticle(row, tokens);
    const articleId = reading.articleId;
    // A row that fails validation still reserves its article id, so the duplicate diagnostic is never
    // suppressed by a malformed neighbour.
    const duplicate = articleId !== null && seen.has(articleId);
    if (articleId !== null) seen.add(articleId);
    if (duplicate) refusals.push(refusal(articleId, `duplicate articleId ${articleId}`));
    if ("reason" in reading) refusals.push(reading);
    else if (!duplicate) articles.push(reading);
  }
  if (refusals.length > 0) return refusedRun(refusals);
  // Null-prototype accumulators: `constructor`, `toString` or `__proto__` are valid failure codes and
  // must tally as own numeric properties, never through Object.prototype.
  const statuses: Record<string, number> = Object.create(null);
  const tokenCounts: Record<string, number> = Object.create(null);
  const failures: Record<string, number> = Object.create(null);
  let positives = 0;
  for (const entry of articles) {
    statuses[entry.status] = (statuses[entry.status] ?? 0) + 1;
    positives += entry.positiveValues;
    for (const token of entry.absenceTokens) {
      tokenCounts[token] = (tokenCounts[token] ?? 0) + 1;
    }
    if (entry.failureCode !== undefined) failures[entry.failureCode] = (failures[entry.failureCode] ?? 0) + 1;
  }
  const counts: RunAbsenceCounts = Object.freeze({
    articles: articles.length,
    resolved: statuses.resolved ?? 0,
    abstained: statuses.abstained ?? 0,
    failed: statuses.failed ?? 0,
    unread: statuses.unread ?? 0,
    positiveValues: positives,
    absenceTokens: Object.freeze({ ...tokenCounts }),
    failureCounts: Object.freeze({ ...failures }),
  });
  return Object.freeze({
    ok: true as const,
    articles: Object.freeze(articles),
    counts,
  });
}
