// L08b fixr1 (REVIEW-L08b B1/B2, MINOR 1): the J-CITE prompt contract. The
// digest is checked against an independently calculated value and against the
// exact request bytes the transport sends (system message + schema framing +
// template), so a change to any of the three invalidates a pinned seat; the
// source excerpt is a real snapshot window, never a copy of the quote.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SCRAP_EXTRACT_SYSTEM_PROMPT, scrapExtractUserMessage } from "../src/llm-mesh-core.js";
import {
  buildJudgeCitePrompt, JUDGE_CITE_PROMPT_CONTRACT, JUDGE_CITE_PROMPT_TEMPLATE, JUDGE_EXCERPT_FALLBACK_CHARS,
  JUDGE_EXCERPT_UNAVAILABLE, JUDGE_VERDICT_SCHEMA, judgeCitePromptDigest, judgeSourceExcerpt, verdictOutcomeOfText,
} from "../src/eval/judge-cite-prompt.js";
import type { JudgePromptPayload } from "../src/eval/judge-run.js";

const EXPECTED_PROMPT_DIGEST = "45b675ab98760658b303a3e5275f797e05200cea70d4c1e99e2b75946aaa114d";
const SRC = "a".repeat(64);
const sha = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const payloadOf = (over: Partial<JudgePromptPayload> = {}): JudgePromptPayload => ({
  judgeType: "J-CITE",
  judge: { model: "model-a", modelVersion: null, promptDigest: judgeCitePromptDigest() },
  value: "Brighton",
  fieldPath: "office.city",
  quote: "100 Rue B",
  sourceSha256: SRC,
  excerpt: "Le 100 Rue B se trouve a Brighton, pres de la gare.",
  ...over,
});
const framing = scrapExtractUserMessage(JUDGE_VERDICT_SCHEMA, JUDGE_CITE_PROMPT_TEMPLATE);

describe("eval judge cite prompt (L08b fixr1 B1/B2, MINOR 1)", () => {
  it("prompt_digest_binds_the_effective_request_bytes", () => {
    // Independently pinned: any template, schema, framing or system-prompt edit changes this value.
    expect(judgeCitePromptDigest()).toBe(EXPECTED_PROMPT_DIGEST);
    expect(judgeCitePromptDigest()).toBe(sha(JUDGE_CITE_PROMPT_CONTRACT));
    // The contract is exactly what the mesh transport sends: its system message, then its schema framing.
    expect(JUDGE_CITE_PROMPT_CONTRACT).toBe([SCRAP_EXTRACT_SYSTEM_PROMPT, framing].join("\n"));
    expect(JUDGE_CITE_PROMPT_CONTRACT.startsWith(`${SCRAP_EXTRACT_SYSTEM_PROMPT}\nSchema: ${JUDGE_VERDICT_SCHEMA}\n\n`)).toBe(true);
    // Kills a digest over the template alone (the reviewed defect) and over the user message alone.
    expect(judgeCitePromptDigest()).not.toBe(sha(JUDGE_CITE_PROMPT_TEMPLATE));
    expect(judgeCitePromptDigest()).not.toBe(sha(framing));
    expect(judgeCitePromptDigest()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("prompt_carries_the_source_excerpt_as_a_distinct_fourth_input", () => {
    const prompt = buildJudgeCitePrompt(payloadOf());
    const excerpt = "Le 100 Rue B se trouve a Brighton, pres de la gare.";
    expect(prompt).toContain("quote: 100 Rue B");
    expect(prompt).toContain(`source excerpt: ${excerpt}`);
    expect(prompt).toContain("value: Brighton");
    expect(prompt).toContain(`fieldPath: office.city`);
    expect(prompt).toContain(`sourceSha256: ${SRC}`);
    // The excerpt is not the quote: distinct bytes, and the quote alone cannot satisfy the excerpt line.
    expect(prompt).not.toContain(`source excerpt: 100 Rue B\n`);
    expect(buildJudgeCitePrompt(payloadOf({ excerpt: "100 Rue B" }))).not.toBe(prompt);
    expect(buildJudgeCitePrompt(payloadOf())).toBe(prompt);
    expect(prompt.startsWith(JUDGE_CITE_PROMPT_TEMPLATE)).toBe(true);
  });

  it("excerpt_policy_is_a_verbatim_window_of_the_frozen_snapshot", () => {
    const text = `${"a".repeat(500)}100 Rue B${"b".repeat(500)}`;
    const window = judgeSourceExcerpt(text, "100 Rue B");
    expect(window).toBe(`${"a".repeat(300)}100 Rue B${"b".repeat(300)}`);
    expect(window).toContain("100 Rue B");
    expect(judgeSourceExcerpt("100 Rue B at the start", "100 Rue B")).toBe("100 Rue B at the start");
    expect(judgeSourceExcerpt(`x${"c".repeat(900)}`, "100 Rue B")).toBe(("x" + "c".repeat(900)).slice(0, JUDGE_EXCERPT_FALLBACK_CHARS));
    expect(JUDGE_EXCERPT_FALLBACK_CHARS).toBe(600);
    expect(judgeSourceExcerpt(null, "100 Rue B")).toBe(JUDGE_EXCERPT_UNAVAILABLE);
    expect(judgeSourceExcerpt("", "100 Rue B")).toBe(JUDGE_EXCERPT_UNAVAILABLE);
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain(JUDGE_EXCERPT_UNAVAILABLE);
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain("widened by 300 characters each side");
  });

  it("verdict_schema_and_rubric_agree_that_reason_code_is_optional", () => {
    expect(JUDGE_VERDICT_SCHEMA).toContain("\"reasonCode\"?: string");
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain("{\"acceptable\": boolean, \"reasonCode\"?: string}");
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain("reasonCode is optional");
    expect(JUDGE_CITE_PROMPT_TEMPLATE).not.toContain("\"reasonCode\": string");
    expect(verdictOutcomeOfText('{"acceptable":false}')).toEqual({ kind: "verdict", acceptable: false });
  });

  it("verdict_text_parsing_is_closed", () => {
    expect(verdictOutcomeOfText('{"acceptable":true,"reasonCode":"verbatim-support"}')).toEqual(
      { kind: "verdict", acceptable: true, reasonCode: "verbatim-support" },
    );
    expect(verdictOutcomeOfText('```json\n{"acceptable":false,"reasonCode":"no-support"}\n```')).toEqual(
      { kind: "verdict", acceptable: false, reasonCode: "no-support" },
    );
    expect(verdictOutcomeOfText('{"abstained":true}')).toEqual({ kind: "abstained" });
    const malformed = { kind: "failed", subCause: "malformed_output" };
    expect(verdictOutcomeOfText("not json")).toEqual(malformed);
    expect(verdictOutcomeOfText("")).toEqual(malformed);
    expect(verdictOutcomeOfText('{"acceptable":"yes"}')).toEqual(malformed);
    expect(verdictOutcomeOfText('{"acceptable":true,"reasonCode":"contradicted"}')).toEqual(malformed);
    expect(verdictOutcomeOfText('{"acceptable":true,"extra":1}')).toEqual(malformed);
    expect(verdictOutcomeOfText('{"abstained":true,"acceptable":true}')).toEqual(malformed);
    expect(verdictOutcomeOfText('["acceptable"]')).toEqual(malformed);
  });
});
