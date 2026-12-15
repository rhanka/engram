import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_SCHEMA } from "../src/eval/judge-ext-input.js";
import type { ExtJudgePayload, MaskedEvent } from "../src/eval/judge-ext-payload-types.js";
import { REASON_ROWS_BY_KIND } from "../src/eval/judge-ext-reasons.js";
import { extUnitPrompt } from "../src/eval/judge-ext-seq-prompt.js";
import { runJudgeExtCli, type ExtSeatRequest } from "../src/eval/judge-ext-seq.js";
import { loadJudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { fakeRuntime } from "./eval-judge-mesh-port-fake.js";

vi.mock("../src/eval/judge-mesh-runtime.js", async (original) => ({
  ...await original<typeof import("../src/eval/judge-mesh-runtime.js")>(),
  loadJudgeMeshRuntime: vi.fn(() => { throw new Error("offline fixture has no mesh runtime"); }),
}));

const text = "Lime bought Mint.";
const sourceSha256 = sha256Hex(text);
const unitId = "a".repeat(64);
const secondId = "b".repeat(64);
const cardDigest = "b".repeat(64);
const sourceExcerpt = { start: 0, end: text.length, text };
const evidence = [{ start: 0, end: text.length, quote: text }] as const;
const item: MaskedEvent = { tx_locus_id: "C0#T1", eventType: "purchase", mentionRole: "current", entity: "Lime", anchors: {}, evidence };
const common = { sourceExcerpt, cardExcerpt: "Purchases qualify when the source reports an acquisition." };
type Payload = Exclude<ExtJudgePayload, { kind: "absence" }>;
const cases = [
  { kind: "event-pair", ...common, itemX: item, itemY: { ...item, entity: "Mint", tx_locus_id: "C0#T2" } },
  { kind: "field-value", ...common, fieldPath: "buyer", valueX: "Lime", valueY: "Mint", tx_locus_ids: ["C0#T1", "C0#T2"],
    quotes: [evidence[0], evidence[0]] },
  { kind: "class", ...common, item },
] as const satisfies readonly Payload[];
const pin = (kind: Payload["kind"]) => ({ promptId: `${kind}-v1`, promptDigest: extUnitPrompt(kind).digest });
const promptPins = { "event-pair": pin("event-pair"), "field-value": pin("field-value"), class: pin("class") };
const firstSeat = "atlas-seat-1", secondSeat = "boreal-seat-1", thirdSeat = "atlas-seat-2";
const seat = (seatId: string, vendor: string) => ({
  provider: "mesh", seatId, vendor, identity: { model: seatId, modelVersion: "1", promptId: "base", promptDigest: unitId },
});
const dirs: string[] = [];
afterEach(() => {
  vi.mocked(loadJudgeMeshRuntime).mockReset();
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});
function fixture(payload: Payload, pins: Partial<typeof promptPins> = promptPins, extra?: Payload, diagnosticOnly: string[] = []) {
  mkdirSync(".tmp", { recursive: true });
  const input = mkdtempSync(".tmp/seq-types-");
  dirs.push(input);
  mkdirSync(join(input, "sources"));
  writeFileSync(join(input, "sources", `${sourceSha256}.txt`), text);
  const units = extra ? [unitId, secondId] : [unitId];
  const manifest = { schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest, units, diagnosticOnly };
  writeFileSync(join(input, "manifest.json"), canonicalBytes(manifest) + "\n");
  const rows = (extra ? [payload, extra] : [payload]).map((item, index) =>
    canonicalBytes({ schema: EXT_INPUT_SCHEMA, unitId: units[index], cardDigest, sourceSha256, kind: item.kind, payload: item }) + "\n");
  writeFileSync(join(input, "units.jsonl"), rows.join(""));
  const entry = {
    id: "synthetic", primaryA: seat(firstSeat, "atlas"), primaryB: seat(secondSeat, "boreal"), tieBreaker: seat(thirdSeat, "atlas"),
    absenceTokens: {}, promptPins: pins,
  };
  const catalog = join(input, "catalog.json");
  writeFileSync(catalog, JSON.stringify({ schema: "engram.eval.judge-catalog/v1", entries: [entry] }));
  return { judgeType: payload.kind === "class" ? "J-CLASS" : "J-EQUIV", input, catalog, entry: entry.id, out: join(input, "out.jsonl") };
}
type Answer = { kind: "answer"; text: string } | { kind: "failed"; subCause: "timeout" | "transport_error" | "malformed_output" };
function fake(...answers: (string | Answer | null)[]) {
  const requests: ExtSeatRequest[] = [];
  const availability = vi.fn(() => {
    if (answers[0] === null) {
      answers.shift();
      return "unavailable" as const;
    }
    return "available" as const;
  });
  const run = (opts: ReturnType<typeof fixture>) => runJudgeExtCli(opts, {
    availability,
    call: (request) => {
      requests.push(request);
      const answer = answers.shift();
      if (answer == null) {
        throw new Error("unexpected call");
      }
      return typeof answer === "string" ? { kind: "answer", text: answer } : answer;
    },
  });
  return { requests, availability, run, seats: () => requests.map(({ seat }) => seat.seatId) };
}
const row = (out: string): unknown => JSON.parse(readFileSync(out, "utf8"));
describe.each(cases)("$kind", (payload) => {
  const [yes, second, third, fourth] = REASON_ROWS_BY_KIND[payload.kind];
  const [no, alternative] = payload.kind === "field-value" ? [second, third] : [third, fourth];
  it("resolves agreement and renders only the closed semantic payload", async () => {
    const opts = fixture(payload);
    const port = fake(JSON.stringify(yes), JSON.stringify(yes));
    await port.run(opts);
    expect(port.seats()).toEqual([firstSeat, secondSeat]);
    expect(row(opts.out)).toMatchObject({ judgeType: opts.judgeType, status: "resolved", verdict: true, tiebreak: null });
    const request = port.requests[0];
    expect(request?.seat.identity).toMatchObject(promptPins[payload.kind]);
    const rendered = extUnitPrompt(payload.kind).prompt(request!.payload);
    expect(JSON.parse(rendered)).toEqual(payload);
    expect(rendered).not.toMatch(/sourceSha256|unitId|cardDigest|provenance|reference|prediction/);
  });
  it.each([yes, alternative])("r1_blinded_third_seat_on_disagreement_with_$reasonCode", async (first) => {
    const opts = fixture(payload);
    const port = fake(JSON.stringify(first), JSON.stringify(no), JSON.stringify(no));
    await port.run(opts);
    expect(port.seats()).toEqual([firstSeat, secondSeat, thirdSeat]);
    const pinned = seat(thirdSeat, "atlas");
    expect(port.requests[2]).toEqual({
      seat: { ...pinned, identity: { ...pinned.identity, ...promptPins[payload.kind] } }, credential: null, payload,
    });
    expect(row(opts.out)).toMatchObject({
      status: "resolved", verdict: false, actionCategory: no.actionCategory, reasonCode: no.reasonCode,
      tiebreak: { seat: thirdSeat, ...no },
    });
  });
  it("records a wrong-kind triple as a typed invalid answer", async () => {
    const opts = fixture(payload);
    const port = fake(JSON.stringify(REASON_ROWS_BY_KIND.absence[0]), JSON.stringify(yes));
    await port.run(opts);
    expect(port.seats()).toEqual([firstSeat, secondSeat]);
    expect(row(opts.out)).toMatchObject({ judgeType: opts.judgeType, status: "invalid-answer", reasonCode: "INVALID_ANSWER_PRIMARY_A" });
  });
  it("refuses missing pins before dispatch or writing", async () => {
    const pins = payload.kind === "event-pair" ? { "field-value": promptPins["field-value"] } : { "event-pair": promptPins["event-pair"] };
    const opts = fixture(payload, pins);
    const port = fake();
    await expect(port.run(opts)).rejects.toMatchObject({ code: "JUDGE_CATALOG_PROMPT_PIN_MISSING" });
    expect(port.seats()).toEqual([]);
    expect(existsSync(opts.out)).toBe(false);
  });
  it("r1_only_requires_the_present_kind_pin", async () => {
    const opts = fixture(payload, { [payload.kind]: pin(payload.kind) });
    const port = fake(JSON.stringify(yes), JSON.stringify(yes));
    await port.run(opts);
    expect(port.seats()).toEqual([firstSeat, secondSeat]);
    expect(row(opts.out)).toMatchObject({ status: "resolved", verdict: true,
      actionCategory: yes.actionCategory, reasonCode: yes.reasonCode,
    });
  });
  it("r1_rejects_well_formed_incorrect_digest_before_dispatch_or_output", async () => {
    const opts = fixture(payload, { ...promptPins, [payload.kind]: { ...pin(payload.kind), promptDigest: unitId } });
    const port = fake(JSON.stringify(yes), JSON.stringify(yes));
    await expect(port.run(opts)).rejects.toMatchObject({ code: "JUDGE_PROMPT_DIGEST_MISMATCH" });
    expect(port.availability).not.toHaveBeenCalled();
    expect(port.seats()).toEqual([]);
    expect(existsSync(opts.out)).toBe(false);
  });
});

it.each([false, true])("r1_mixed_equivalence_validates_both_pins_before_any_call_with_invalid_second_%s", async (invalidSecond) => {
  const event = REASON_ROWS_BY_KIND["event-pair"][0], field = REASON_ROWS_BY_KIND["field-value"][0];
  const pins = { "event-pair": pin("event-pair"), "field-value": pin("field-value") };
  if (invalidSecond) {
    pins["field-value"].promptDigest = secondId;
  }
  const opts = fixture(cases[0], pins, cases[1]);
  const port = fake(...[event, event, field, field].map((answer) => JSON.stringify(answer)));
  if (invalidSecond) {
    await expect(port.run(opts)).rejects.toMatchObject({ code: "JUDGE_PROMPT_DIGEST_MISMATCH" });
    expect(port.availability).not.toHaveBeenCalled();
    expect(port.seats()).toEqual([]);
    expect(existsSync(opts.out)).toBe(false);
  } else {
    await port.run(opts);
    expect(port.requests.map(({ seat }) => seat.identity.promptId)).toEqual(["event-pair-v1", "event-pair-v1", "field-value-v1", "field-value-v1"]);
    expect(readFileSync(opts.out, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line).reasonCode))
      .toEqual([event.reasonCode, field.reasonCode]);
  }
});

it("r1_excluded_kinds_do_not_require_a_prompt_pin", async () => {
  const opts = fixture(cases[0], { "event-pair": pin("event-pair") }, cases[1], [secondId]);
  const yes = JSON.stringify(REASON_ROWS_BY_KIND["event-pair"][0]);
  const port = fake(yes, yes);
  await port.run(opts);
  expect(port.seats()).toEqual([firstSeat, secondSeat]);
  expect(readFileSync(opts.out, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line).status))
    .toEqual(["resolved", "excluded"]);
});

it("r1_corrupt_resume_rejects_field_value_votes_for_an_event_pair_in_a_mixed_run", async () => {
  const opts = fixture(cases[0], promptPins, cases[1]);
  const event = JSON.stringify(REASON_ROWS_BY_KIND["event-pair"][0]);
  const field = REASON_ROWS_BY_KIND["field-value"][0];
  await fake(event, event, JSON.stringify(field), JSON.stringify(field)).run(opts);
  const [first, second] = readFileSync(opts.out, "utf8").split("\n");
  const wrong = JSON.parse(first!);
  wrong.votes = wrong.votes.map((vote: object) => ({ ...vote, ...field }));
  const prior = canonicalBytes({ ...wrong, actionCategory: field.actionCategory, reasonCode: field.reasonCode }) + "\n" + second + "\n";
  writeFileSync(opts.out, prior);
  const port = fake();
  await expect(port.run(opts)).rejects.toMatchObject({ code: "INVALID_EXT_RESUME", message: expect.stringContaining("row 1") });
  expect(port.availability).not.toHaveBeenCalled();
  expect(readFileSync(opts.out, "utf8")).toBe(prior);
});

it("r1_field_value_provenance_is_absent_across_the_rendered_mesh_prompt", async () => {
  const opts = fixture(cases[1]);
  const mesh = fakeRuntime({
    providers: { [firstSeat]: "atlas", [secondSeat]: "boreal", [thirdSeat]: "atlas" },
    behavior: { kind: "text", text: JSON.stringify(REASON_ROWS_BY_KIND["field-value"][0]) },
  });
  vi.mocked(loadJudgeMeshRuntime).mockImplementation(mesh.loader);
  await runJudgeExtCli(opts);
  expect(mesh.generateInputs).toHaveLength(2);
  for (const input of mesh.generateInputs) {
    const { systemPrompt, schema, prompt } = input;
    expect(typeof systemPrompt).toBe("string");
    expect(typeof schema).toBe("string");
    expect(JSON.parse(String(prompt))).toEqual(cases[1]);
    expect(`${systemPrompt}\n${schema}\n${prompt}`).not.toMatch(/sourceSha256|unitId|cardDigest|provenance|reference|prediction|ground.truth|gold/i);
  }
});

const [classYes, , wrongType, wrongRole, notEvent] = REASON_ROWS_BY_KIND.class;
const abstain = "ACTION_ABSTAIN_UNRESOLVED";
it.each([
  { name: "accepting A majority", answers: [classYes, wrongType, classYes], verdict: true, category: classYes.actionCategory, reason: classYes.reasonCode, seats: [firstSeat, secondSeat, thirdSeat] },
  { name: "rejecting A majority", answers: [wrongType, classYes, wrongType], verdict: false, category: wrongType.actionCategory, reason: wrongType.reasonCode, seats: [firstSeat, secondSeat, thirdSeat] },
  { name: "category only A majority", answers: [wrongType, wrongRole, wrongType], verdict: false, category: wrongType.actionCategory, reason: wrongType.reasonCode, seats: [firstSeat, secondSeat, thirdSeat] },
  { name: "three distinct categories", answers: [wrongType, wrongRole, notEvent], verdict: false, category: abstain, reason: null, seats: [firstSeat, secondSeat, thirdSeat] },
  { name: "unavailable primary", answers: [null, classYes], verdict: null, category: abstain, reason: "SEAT_UNAVAILABLE", seats: [secondSeat] },
  { name: "unavailable tiebreak", answers: [classYes, wrongType, null], verdict: false, category: abstain, reason: "SEAT_UNAVAILABLE", seats: [firstSeat, secondSeat] },
  { name: "timed out tiebreak", answers: [classYes, wrongType, { kind: "failed", subCause: "timeout" } as const], verdict: false, category: abstain, reason: "timeout", seats: [firstSeat, secondSeat, thirdSeat] },
])("r1_disagreement_$name", async ({ answers, verdict, category, reason, seats }) => {
  const opts = fixture(cases[2]);
  const port = fake(...answers.map((answer) => answer === null || "kind" in answer ? answer : JSON.stringify(answer)));
  await port.run(opts);
  expect(port.seats()).toEqual(seats);
  expect(row(opts.out)).toMatchObject({
    status: category === abstain ? "unresolved" : "resolved", verdict, actionCategory: category, reasonCode: reason,
  });
  await fake().run(opts);
});
