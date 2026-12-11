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
    const duplicate = REFUSALS(run([{ articleId: "a9" }, { articleId: "a9" }]));
    expect(duplicate[0]!.reason).toMatch(/duplicate articleId a9/);
    expect(duplicate[0]!.articleId).toBe("a9");
    const mixed = REFUSALS(run([{ articleId: "a9" }, { articleId: "a9" }, { articleId: "a1", values: ["N/A"] }]));
    expect(mixed.map((entry) => entry.articleId)).toEqual(["a9", "a1"]);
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
    expect(TOKEN_REASON([...MINIMUM_ABSENCE_TOKENS, "N/A"])).toMatch(/ABSENT_/);
    expect(TOKEN_REASON([...MINIMUM_ABSENCE_TOKENS, "custom_absent"])).toMatch(/ABSENT_/);
    expect(TOKEN_REASON([...MINIMUM_ABSENCE_TOKENS, "absent_redacted"])).toMatch(/ABSENT_/);
    expect(TOKEN_REASON([...MINIMUM_ABSENCE_TOKENS, "not mentioned"])).toMatch(/ABSENT_/);
    expect(Object.isFrozen(validateAbsenceTokens(CARD_TOKENS))).toBe(true);
    const widened = [...MINIMUM_ABSENCE_TOKENS, "N/A"];
    expect(REFUSALS(run([{ articleId: "a1", values: ["N/A"] }], widened))[0]!.reason).toMatch(/ABSENT_/);
    expect(TOKEN_REASON([ABSENT_CONFIRMED_SHAPE])).toMatch(new RegExp(ABSENT_NO_EVIDENCE));
    expect(TOKEN_REASON([ABSENT_NO_EVIDENCE])).toMatch(new RegExp(ABSENT_CONFIRMED_SHAPE));
    expect(MINIMUM_ABSENCE_TOKENS).toEqual([ABSENT_CONFIRMED_SHAPE, ABSENT_NO_EVIDENCE]);
    expect(Object.isFrozen(MINIMUM_ABSENCE_TOKENS)).toBe(true);
    const refused = REFUSALS(run([{ articleId: "a1" }], [ABSENT_CONFIRMED_SHAPE]));
    expect(refused[0]!.articleId).toBeNull();
    expect(refused[0]!.reason).toMatch(new RegExp(ABSENT_NO_EVIDENCE));
  });

  it("free_text_absence_prefixes_respect_word_boundaries", () => {
    const prose = ["Absenteeism rose 12%.", "Nothingness and Being", "Unknowns remain in Q4", "absentee ballot"];
    for (const value of prose) {
      const accepted = ACCOUNTING(run([{ articleId: "a1", values: [value] }]));
      expect(accepted.counts.positiveValues).toBe(1);
    }
    const spaced = REFUSALS(run([{ articleId: "a2", values: ["not mentioned anywhere"] }]));
    expect(spaced[0]!.reason).toMatch(/free-text absence/);
    const colon = REFUSALS(run([{ articleId: "a3", values: ["absent: checked region"] }]));
    expect(colon[0]!.reason).toMatch(/free-text absence/);
    const dash = REFUSALS(run([{ articleId: "a4", values: ["unknown - Q4 pending"] }]));
    expect(dash[0]!.reason).toMatch(/free-text absence/);
  });

  it("undefined_and_nan_values_are_refused", () => {
    expect(REFUSALS(run([{ articleId: "a1", values: [undefined] }]))[0]!.reason).toMatch(/undefined or NaN/);
    expect(REFUSALS(run([{ articleId: "a2", values: ["Acme", Number.NaN] }]))[0]!.reason).toMatch(/undefined or NaN/);
    const nulled = ACCOUNTING(run([{ articleId: "a3", values: [null, "Acme"] }]));
    expect(nulled.counts.positiveValues).toBe(1);
    expect(nulled.articles[0]!.positiveValues).toBe(1);
    const onlyNull = ACCOUNTING(run([{ articleId: "a4", values: [null] }]));
    expect(onlyNull.articles[0]!.status).toBe("resolved");
    expect(onlyNull.counts.positiveValues).toBe(0);
    expect(onlyNull.articles[0]!.absenceTokens).toEqual([]);
  });

  it("non_plain_rows_are_refused", () => {
    const dated = Object.assign(new Date(0), { articleId: "a1" });
    expect(REFUSALS(run([dated]))[0]!.reason).toMatch(/closed object/);
    class Row {
      articleId = "a2";
    }
    expect(REFUSALS(run([new Row()]))[0]!.reason).toMatch(/closed object/);
    const mapped = new Map([["articleId", "a3"]]);
    expect(REFUSALS(run([mapped]))[0]!.reason).toMatch(/closed object/);
    const bare = Object.create(null) as Record<string, unknown>;
    bare.articleId = "a3";
    expect(ACCOUNTING(run([bare])).articles[0]!.articleId).toBe("a3");
  });

  it("returned_envelopes_and_refusals_are_frozen", () => {
    const accepted = ACCOUNTING(run([{ articleId: "a1", values: ["Acme"] }]));
    expect(Object.isFrozen(accepted)).toBe(true);
    expect(Object.isFrozen(accepted.articles)).toBe(true);
    const refused = REFUSALS(run([{ articleId: "a1", values: ["N/A"] }]));
    expect(Object.isFrozen(refused)).toBe(true);
    expect(Object.isFrozen(refused[0])).toBe(true);
    expect(Object.isFrozen(validateAbsenceTokens(MINIMUM_ABSENCE_TOKENS))).toBe(true);
    expect(Object.isFrozen(validateAbsenceTokens([]))).toBe(true);
    expect(Object.isFrozen(validateRunAbsence([], MINIMUM_ABSENCE_TOKENS))).toBe(true);
    expect(Object.isFrozen(validateRunAbsence([{ articleId: "a2" }, { articleId: "a2" }], MINIMUM_ABSENCE_TOKENS))).toBe(true);
    const malformed = validateRunAbsence([{ articleId: "a3", values: ["N/A"] }], MINIMUM_ABSENCE_TOKENS);
    expect(Object.isFrozen(malformed)).toBe(true);
    const malformedRefusals = REFUSALS(malformed);
    expect(Object.isFrozen(malformedRefusals)).toBe(true);
    expect(Object.isFrozen(malformedRefusals[0])).toBe(true);
  });

  it("sparse_token_list_is_refused", () => {
    const sparse = new Array<unknown>(3);
    sparse[0] = ABSENT_CONFIRMED_SHAPE;
    sparse[1] = ABSENT_NO_EVIDENCE;
    expect(sparse).toHaveLength(3);
    expect(TOKEN_REASON(sparse)).toMatch(/trimmed ABSENT_/);
    const holed = [ABSENT_CONFIRMED_SHAPE, ABSENT_NO_EVIDENCE];
    delete holed[1];
    expect(TOKEN_REASON(holed)).toMatch(/trimmed ABSENT_/);
    expect(REFUSALS(run([{ articleId: "a1" }], sparse))[0]!.articleId).toBeNull();
  });

  it("malformed_absent_namespace_values_are_refused", () => {
    const malformed = [
      "absent_no_evidence",
      "ABSENT_CONFIRMED_SHAPE ",
      " ABSENT_NO_EVIDENCE",
      "Absent_Confirmed_Shape",
      "ABSENT_no_EVIDENCE",
      "absent_confirmed_shape",
    ];
    for (const value of malformed) {
      const refusals = REFUSALS(run([{ articleId: "a1", values: [value] }]));
      expect(refusals[0]!.reason).toMatch(/malformed absence token/);
      expect(refusals[0]!.articleId).toBe("a1");
    }
    const mixed = REFUSALS(run([{ articleId: "a2", values: ["Acme", "ABSENT_MADE_UP"] }]));
    expect(mixed[0]!.reason).toMatch(/closed token list/);
  });

  it("structured_value_placeholders_are_refused", () => {
    const structured: readonly unknown[] = [
      {},
      [],
      { quote: "Acme acquired Beta in 2019." },
      ["Acme acquired Beta in 2019."],
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      () => "Acme",
    ];
    for (const value of structured) {
      const refusals = REFUSALS(run([{ articleId: "a1", values: [value] }]));
      expect(refusals[0]!.reason).toMatch(/extractable value/);
    }
    const admissible = ACCOUNTING(run([{ articleId: "a2", values: ["Acme", 2019, false, null] }]));
    expect(admissible.counts.positiveValues).toBe(3);
    expect(admissible.articles[0]!.positiveValues).toBe(3);
  });

  it("inherited_property_names_count_as_failure_codes", () => {
    const result = ACCOUNTING(run([
      { articleId: "h1", failureCode: "constructor" },
      { articleId: "h2", failureCode: "toString" },
      { articleId: "h3", failureCode: "__proto__" },
      { articleId: "h4", failureCode: "constructor" },
      { articleId: "h5", failureCode: "__proto__" },
      { articleId: "h6", failureCode: "valueOf" },
    ]));
    expect(result.counts.failed).toBe(6);
    expect(result.counts.failureCounts["constructor"]).toBe(2);
    expect(result.counts.failureCounts["toString"]).toBe(1);
    expect(result.counts.failureCounts["valueOf"]).toBe(1);
    expect(result.counts.failureCounts["__proto__"]).toBe(2);
    expect(Object.keys(result.counts.failureCounts).sort()).toEqual(["__proto__", "constructor", "toString", "valueOf"]);
    expect(Object.isFrozen(result.counts.failureCounts)).toBe(true);
  });

  it("duplicate_diagnostic_survives_a_malformed_row", () => {
    const refusals = REFUSALS(run([{ articleId: "d1", values: ["N/A"] }, { articleId: "d1", values: ["Acme"] }]));
    expect(refusals.map((entry) => entry.reason)).toEqual([
      expect.stringMatching(/free-text absence/),
      expect.stringMatching(/duplicate articleId d1/),
    ]);
    expect(refusals.map((entry) => entry.articleId)).toEqual(["d1", "d1"]);
    const twiceMalformed = REFUSALS(run([{ articleId: "d2", values: ["N/A"] }, { articleId: "d2", values: [""] }]));
    expect(twiceMalformed[1]!.reason).toMatch(/duplicate articleId d2/);
  });
});
