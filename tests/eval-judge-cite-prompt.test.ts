// L08b fixr2 (REVIEW-L08b r2 B2; conductor ruling 12/12 01:29): the J-CITE
// prompt contract. The judge owns its system prompt, and the digest covers the
// COMPLETE fixed request template — system prompt, schema framing, rubric and
// the closed input framing labels with their placeholders — rendered from that
// same template. A label rename, a label reorder or a dropped label therefore
// moves the pinned digest, and the rendered bytes are exactly the user message
// the mesh transport sends.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SCRAP_EXTRACT_SYSTEM_PROMPT, scrapExtractUserMessage } from "../src/llm-mesh-core.js";
import {
  buildJudgeCitePrompt, JUDGE_CITE_INPUT_LABELS, JUDGE_CITE_PROMPT_CONTRACT, JUDGE_CITE_PROMPT_TEMPLATE,
  JUDGE_CITE_SYSTEM_PROMPT, JUDGE_EXCERPT_FALLBACK_CHARS, JUDGE_EXCERPT_RADIUS, JUDGE_VERDICT_SCHEMA,
  judgeCitePromptDigest, judgeSourceExcerpt, verdictOutcomeOfText,
} from "../src/eval/judge-cite-prompt.js";
import type { JudgePromptPayload } from "../src/eval/judge-run.js";

const EXPECTED_PROMPT_DIGEST = "1c4fa7d585a99018cb6ede830c90b443a36b5c25b97c511d6f178aeceaa8419f";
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
/** Independent renderer over an arbitrary template, mirroring the contract's substitution rule. */
const renderOf = (template: string, payload: JudgePromptPayload): string => {
  const values: Record<string, string> = {};
  for (const [label, member] of JUDGE_CITE_INPUT_LABELS) {
    values[label] = String(payload[member]);
  }
  return template.replace(/\{\{([^{}]+)\}\}/g, (whole, label: string) => values[label] ?? whole);
};

describe("eval judge cite prompt (L08b fixr2 B2)", () => {
  it("prompt_digest_binds_the_complete_fixed_request_template", () => {
    // Independently pinned: any system-prompt, schema, rubric or framing edit changes this value.
    expect(judgeCitePromptDigest()).toBe(EXPECTED_PROMPT_DIGEST);
    expect(judgeCitePromptDigest()).toBe(sha(JUDGE_CITE_PROMPT_CONTRACT));
    // The contract is exactly the transport's own framing followed by our template.
    expect(JUDGE_CITE_PROMPT_CONTRACT).toBe(scrapExtractUserMessage(JUDGE_VERDICT_SCHEMA, JUDGE_CITE_PROMPT_TEMPLATE));
    // Kills a digest over the template alone, over the rubric alone and over the rendered prompt.
    expect(judgeCitePromptDigest()).not.toBe(sha(JUDGE_CITE_PROMPT_TEMPLATE));
    expect(sha(JUDGE_CITE_PROMPT_TEMPLATE)).not.toBe(sha(buildJudgeCitePrompt(payloadOf())));
    expect(judgeCitePromptDigest()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("judge_owns_its_system_prompt_and_never_the_extraction_prompt", () => {
    expect(JUDGE_CITE_PROMPT_TEMPLATE.startsWith(JUDGE_CITE_SYSTEM_PROMPT)).toBe(true);
    expect(JUDGE_CITE_SYSTEM_PROMPT).toContain("J-CITE citation judge");
    expect(JUDGE_CITE_SYSTEM_PROMPT).toContain("never extract");
    expect(JUDGE_CITE_PROMPT_CONTRACT).not.toContain(SCRAP_EXTRACT_SYSTEM_PROMPT);
    expect(JUDGE_CITE_PROMPT_CONTRACT).not.toContain("JSON extraction backend");
    expect(JUDGE_CITE_PROMPT_CONTRACT).not.toContain("scrap");
  });

  it("input_framing_is_rendered_from_the_same_template", () => {
    const payload = payloadOf();
    const prompt = buildJudgeCitePrompt(payload);
    expect(prompt).toBe(renderOf(JUDGE_CITE_PROMPT_TEMPLATE, payload));
    expect(prompt).not.toContain("{{");
    const lines = prompt.split("\n");
    for (const [label, member] of JUDGE_CITE_INPUT_LABELS) {
      expect(lines).toContain(`${label}: ${String(payload[member])}`);
    }
    const positions = JUDGE_CITE_INPUT_LABELS.map(([label]) => lines.findIndex((line) => line.startsWith(`${label}: `)));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions).not.toContain(-1);
    // Single-pass substitution: a value that looks like a placeholder is never expanded.
    const hostile = buildJudgeCitePrompt(payloadOf({ value: "{{excerpt}}" }));
    expect(hostile).toContain("value: {{excerpt}}");
    expect(hostile).not.toContain("value: Le 100 Rue B");
  });

  it("framing_mutations_move_the_digest", () => {
    const rename = JUDGE_CITE_PROMPT_TEMPLATE.replace("value: {{value}}", "proposed value: {{value}}");
    const reorder = JUDGE_CITE_PROMPT_TEMPLATE
      .replace("quote: {{quote}}", "swapped: {{quote}}")
      .replace("fieldPath: {{fieldPath}}", "quote: {{fieldPath}}")
      .replace("swapped: {{quote}}", "fieldPath: {{quote}}");
    const dropped = JUDGE_CITE_PROMPT_TEMPLATE.replace("\nsourceSha256: {{sourceSha256}}", "");
    const digests = [rename, reorder, dropped].map((template) => sha(scrapExtractUserMessage(JUDGE_VERDICT_SCHEMA, template)));
    expect(new Set(digests).size).toBe(3);
    expect(digests).not.toContain(judgeCitePromptDigest());
    expect(reorder).not.toBe(JUDGE_CITE_PROMPT_TEMPLATE);
    expect(dropped).not.toBe(JUDGE_CITE_PROMPT_TEMPLATE);
  });

  it("prompt_carries_the_source_excerpt_as_a_distinct_fourth_input", () => {
    const prompt = buildJudgeCitePrompt(payloadOf());
    const excerpt = "Le 100 Rue B se trouve a Brighton, pres de la gare.";
    expect(prompt).toContain("quote: 100 Rue B");
    expect(prompt).toContain(`source excerpt: ${excerpt}`);
    expect(prompt).toContain("value: Brighton");
    expect(prompt).toContain("fieldPath: office.city");
    expect(prompt).toContain(`sourceSha256: ${SRC}`);
    expect(prompt).not.toContain("source excerpt: 100 Rue B\n");
    expect(buildJudgeCitePrompt(payloadOf({ excerpt: "100 Rue B" }))).not.toBe(prompt);
    expect(buildJudgeCitePrompt(payloadOf())).toBe(prompt);
  });

  it("excerpt_policy_is_a_verbatim_window_of_the_frozen_snapshot", () => {
    const text = `${"a".repeat(500)}100 Rue B${"b".repeat(500)}`;
    const window = judgeSourceExcerpt(text, "100 Rue B");
    expect(window).toBe(`${"a".repeat(JUDGE_EXCERPT_RADIUS)}100 Rue B${"b".repeat(JUDGE_EXCERPT_RADIUS)}`);
    expect(window).toContain("100 Rue B");
    expect(judgeSourceExcerpt("100 Rue B at the start", "100 Rue B")).toBe("100 Rue B at the start");
    const long = `x${"c".repeat(900)}`;
    expect(judgeSourceExcerpt(long, "100 Rue B")).toBe(long.slice(0, JUDGE_EXCERPT_FALLBACK_CHARS));
    expect(JUDGE_EXCERPT_FALLBACK_CHARS).toBe(600);
    expect(() => judgeSourceExcerpt("", "100 Rue B")).toThrow(/source_text_missing/);
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain("widened by 300 characters each side");
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain("sanitizedHtml projected to text");
    expect(JUDGE_CITE_PROMPT_TEMPLATE).toContain("refused before dispatch");
    expect(JUDGE_CITE_PROMPT_TEMPLATE).not.toContain("unavailable-in-bundle");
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
