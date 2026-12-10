// EM-M2a1 RED->GREEN (SPEC §4 lines 221-255, §7 abstention/failure bias, §8 upstream S2 units):
// run-output absence validator over the card's closed token list. Free-text absence never reaches a
// judge or scorer, ABSENT_NO_EVIDENCE scores as an abstention, failed/unread articles stay counted.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as absence from "../src/eval/absence.js";
import {
  ABSENT_CONFIRMED_SHAPE, ABSENT_NO_EVIDENCE, MINIMUM_ABSENCE_TOKENS, validateAbsenceTokens, validateRunAbsence,
  type AbsenceRefusal, type RunAbsenceValidation,
} from "../src/eval/absence.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CARD_TOKENS: readonly string[] = [...MINIMUM_ABSENCE_TOKENS, "ABSENT_REDACTED"];
const run = (rows: unknown, tokens: unknown = MINIMUM_ABSENCE_TOKENS): RunAbsenceValidation => validateRunAbsence(rows, tokens);
const REFUSALS = (result: RunAbsenceValidation): readonly AbsenceRefusal[] => {
  if (result.ok) throw new Error("expected the run to be refused");
  return result.refusals;
};
const ACCOUNTING = (result: RunAbsenceValidation): Extract<RunAbsenceValidation, { ok: true }> => {
  if (!result.ok) throw new Error(`unexpected refusal: ${result.refusals.map((entry) => entry.reason).join("; ")}`);
  return result;
};
const TOKEN_REASON = (tokens: unknown): string => {
  const verdict = validateAbsenceTokens(tokens);
  if (verdict.ok) throw new Error("expected the token list to be refused");
  return verdict.reason;
};

describe("eval run absence validator (EM-M2a1, SPEC §4)", () => {
  it("free_text_absence_is_refused", () => {
    const freeText = ["", "   ", "N/A", "n/a", "not mentioned", "Not mentioned.", "none", "unknown", "null", "-", "—", "  not stated "];
    for (const value of freeText) {
      const refusals = REFUSALS(run([{ articleId: "a1", values: [value] }]));
      expect(refusals).toHaveLength(1);
      expect(refusals[0]!.articleId).toBe("a1");
      expect(refusals[0]!.reason).toMatch(/free-text absence/);
    }
    const accepted = ACCOUNTING(run([{ articleId: "a2", values: ["Acme acquired Beta in 2019.", 2019, true] }]));
    expect(accepted.counts.resolved).toBe(1);
    expect(accepted.counts.positiveValues).toBe(3);
    const outside = REFUSALS(run([{ articleId: "a3", values: ["ABSENT_MADE_UP"] }]));
    expect(outside[0]!.reason).toMatch(/closed token list/);
    const cardToken = ACCOUNTING(run([{ articleId: "a4", values: ["ABSENT_REDACTED"] }], CARD_TOKENS));
    expect(cardToken.counts.absenceTokens).toEqual({ ABSENT_REDACTED: 1 });
    expect(cardToken.articles[0]!.status).toBe("resolved");
    const many = REFUSALS(run([{ articleId: "a5", values: ["N/A", "Acme", ""] }, { articleId: "a6", values: ["not mentioned"] }]));
    expect(many.map((entry) => entry.articleId)).toEqual(["a5", "a6"]);
    expect(many[0]!.reason).toMatch(/"N\/A"/);
  });

  it("no_evidence_token_scores_as_abstention", () => {
    const result = ACCOUNTING(run([
      { articleId: "a1", values: ["Acme", ABSENT_NO_EVIDENCE] },
      { articleId: "a2", values: [ABSENT_CONFIRMED_SHAPE] },
      { articleId: "a3", values: ["Acme"] },
    ]));
    expect(result.articles.map((entry) => entry.status)).toEqual(["abstained", "resolved", "resolved"]);
    expect(result.counts).toMatchObject({ articles: 3, abstained: 1, resolved: 2, positiveValues: 2 });
    expect(result.counts.absenceTokens).toEqual({ [ABSENT_NO_EVIDENCE]: 1, [ABSENT_CONFIRMED_SHAPE]: 1 });
    expect(result.articles[0]!.positiveValues).toBe(1);
    expect(result.articles[0]!.absenceTokens).toEqual([ABSENT_NO_EVIDENCE]);
    const both = ACCOUNTING(run([{ articleId: "a4", values: [ABSENT_CONFIRMED_SHAPE, ABSENT_NO_EVIDENCE] }]));
    expect(both.articles[0]!.status).toBe("abstained");
  });

  it("failed_and_unread_articles_counted_not_dropped", () => {
    const rows = [
      { articleId: "a1", failureCode: "S2_FETCH_FAILED" },
      { articleId: "a2", failureCode: "S2_FETCH_FAILED", unread: false },
      { articleId: "a3", unread: true },
      { articleId: "a4", values: ["Acme"] },
      { articleId: "a5", values: [], failureCode: "S2_TIMEOUT" },
    ];
    const result = ACCOUNTING(run(rows));
    expect(result.articles.map((entry) => entry.status)).toEqual(["failed", "failed", "unread", "resolved", "failed"]);
    expect(result.counts).toMatchObject({ articles: 5, failed: 3, unread: 1, resolved: 1, abstained: 0, positiveValues: 1 });
    expect(result.counts.failureCounts).toEqual({ S2_FETCH_FAILED: 2, S2_TIMEOUT: 1 });
    const buckets = result.counts.failed + result.counts.unread + result.counts.abstained + result.counts.resolved;
    expect(buckets).toBe(rows.length);
    const unreadWithValue = ACCOUNTING(run([{ articleId: "a6", unread: true, values: ["Acme"] }]));
    expect(unreadWithValue.articles[0]!.status).toBe("unread");
    expect(unreadWithValue.counts.positiveValues).toBe(1);
    const contradiction = REFUSALS(run([{ articleId: "a7", failureCode: "S2_TIMEOUT", unread: true }]));
    expect(contradiction[0]!.reason).toMatch(/both failed and unread/);
    expect(REFUSALS(run([{ articleId: "a8", failureCode: "" }]))[0]!.reason).toMatch(/failureCode/);
    expect(REFUSALS(run([{ articleId: "" }]))[0]!.reason).toMatch(/articleId/);
    expect(REFUSALS(run([{ articleId: "a9" }, { articleId: "a9" }]))[0]!.reason).toMatch(/duplicate articleId/);
    expect(REFUSALS(run([{ articleId: "a10", values: "N/A" }]))[0]!.reason).toMatch(/values must be an array/);
    expect(REFUSALS(run([{ articleId: "a11", extra: 1 }]))[0]!.reason).toMatch(/closed object/);
    expect(REFUSALS(run("no rows"))[0]!.articleId).toBeNull();
    expect(Object.isFrozen(result.counts)).toBe(true);
    expect(Object.isFrozen(result.counts.failureCounts)).toBe(true);
    expect(Object.isFrozen(result.articles[0])).toBe(true);
  });

  it("absence_validator_zero_port_calls", () => {
    expect(validateRunAbsence.length).toBe(2);
    const untouched = (): never => { throw new Error("the absence validator takes no port"); };
    const port = new Proxy({ fetch: untouched }, { get: untouched, has: untouched });
    const widened = validateRunAbsence as unknown as (rows: unknown, tokens: unknown, third: unknown) => RunAbsenceValidation;
    expect(ACCOUNTING(widened([{ articleId: "a1", values: ["Acme"] }], MINIMUM_ABSENCE_TOKENS, port)).counts.resolved).toBe(1);
    // @ts-expect-error the public signature is (results, absenceTokens) and takes no port
    expect(ACCOUNTING(validateRunAbsence([{ articleId: "a2" }], MINIMUM_ABSENCE_TOKENS, port)).counts.articles).toBe(1);
    expect(Object.keys(absence).sort()).toEqual([
      "ABSENT_CONFIRMED_SHAPE", "ABSENT_NO_EVIDENCE", "MINIMUM_ABSENCE_TOKENS", "validateAbsenceTokens", "validateRunAbsence",
    ]);
    const source = readFileSync(join(ROOT, "src/eval/absence.ts"), "utf8");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\bfetch\s*\(|\bnode:|["']https?:\/\//);
    expect(source).not.toMatch(/\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(/);
  });

  it("absence_token_list_is_closed_and_minimum_bound", () => {
    expect(validateAbsenceTokens(MINIMUM_ABSENCE_TOKENS)).toEqual({ ok: true });
    expect(validateAbsenceTokens(CARD_TOKENS)).toEqual({ ok: true });
    expect(validateAbsenceTokens([]).ok).toBe(false);
    expect(validateAbsenceTokens(undefined).ok).toBe(false);
    expect(validateAbsenceTokens("ABSENT_CONFIRMED_SHAPE").ok).toBe(false);
    expect(TOKEN_REASON([ABSENT_CONFIRMED_SHAPE, ABSENT_CONFIRMED_SHAPE])).toMatch(/distinct/);
    expect(TOKEN_REASON([ABSENT_CONFIRMED_SHAPE, " "])).toMatch(/trimmed/);
    expect(TOKEN_REASON([ABSENT_CONFIRMED_SHAPE, " ABSENT_NO_EVIDENCE"])).toMatch(/trimmed/);
    expect(TOKEN_REASON([ABSENT_CONFIRMED_SHAPE])).toMatch(new RegExp(ABSENT_NO_EVIDENCE));
    expect(TOKEN_REASON([ABSENT_NO_EVIDENCE])).toMatch(new RegExp(ABSENT_CONFIRMED_SHAPE));
    expect(MINIMUM_ABSENCE_TOKENS).toEqual([ABSENT_CONFIRMED_SHAPE, ABSENT_NO_EVIDENCE]);
    expect(Object.isFrozen(MINIMUM_ABSENCE_TOKENS)).toBe(true);
    const refused = REFUSALS(run([{ articleId: "a1" }], [ABSENT_CONFIRMED_SHAPE]));
    expect(refused[0]!.articleId).toBeNull();
    expect(refused[0]!.reason).toMatch(new RegExp(ABSENT_NO_EVIDENCE));
  });
});
