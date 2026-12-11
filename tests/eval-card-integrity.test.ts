import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { JUDGE_TYPES } from "../src/eval/judge-types.js";
import { createTrioValidator } from "../src/eval/seat-registry.js";
import { createTaskCardParser } from "../src/eval/task-card-blocks.js";
import {
  assertCardIntegrity,
  verifyCardSuccession,
  verifyPromptPinning,
  type PromptRef,
} from "../src/eval/card-integrity.js";
import { ROWS, classEntry, rawCard, rule } from "./fixtures/eval-task-card.js";

// Supply pinned production rows while keeping the real production parser and trio validator.
vi.mock(import("../src/eval/seat-registry.js"), async (importOriginal) => {
  const registry = await importOriginal();
  const { ROWS } = await import("./fixtures/eval-task-card.js");
  return { ...registry, PRODUCTION_SEAT_REGISTRY: ROWS };
});

const parse = createTaskCardParser(createTrioValidator(ROWS));
const sha = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const marker = "<<<engram.eval.rubric-rules/v1";
const first = rule("A1", 'Keep "it" exactly.');
const second = rule("b1", "Keep the other rule.");
const ids = [first.ruleId, second.ruleId];
const firstLine = JSON.stringify(first) + "\n";
const secondLine = JSON.stringify(second) + "\n";
const block = marker + "\n" + firstLine + secondLine + ">>>engram.eval.rubric-rules/v1\n";
const types = JUDGE_TYPES.map(({ type }) => type);
const seatKeys = ["primaryA", "primaryB", "tieBreaker"] as const;
type SeatKey = (typeof seatKeys)[number];

function fixture() {
  const input = rawCard([first, second], [...ids]);
  const bytes = new Map<string, string>();
  const config = input.judges.judgeConfigs.config;
  for (const seatKey of seatKeys) {
    const seat = config[seatKey]!;
    seat.identity.prompts = Object.fromEntries(types.map((type) => {
      const promptId = `${seatKey}-${type}`;
      const body = `Compiled ${promptId}\n${type === "J-CLASS" ? block : ""}End\n`;
      bytes.set(promptId, body);
      return [type, { promptId, promptDigest: sha(body), rubricVersion: "r1" }];
    }));
  }
  const raw = { ...input, predecessorCardDigest: null as string | null };
  const readPrompt = vi.fn((ref: PromptRef) => bytes.get(ref.promptId) ?? null);
  return { raw, config, bytes, readPrompt };
}

function parsed(raw: unknown) {
  const result = parse(raw);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return result;
}

function changeRubric(f: ReturnType<typeof fixture>, seat: SeatKey, body: string): void {
  const pin = f.config[seat]!.identity.prompts["J-CLASS"]!;
  f.bytes.set(pin.promptId, body);
  pin.promptDigest = sha(body);
}

it("lockstep_non_vacuous_through_real_parser", () => {
  const f = fixture();
  expect(assertCardIntegrity(f.raw, f)).toEqual({
    ok: true, ruleIds: ids, verifiedPromptCount: 3 * types.length,
  });
  expect(f.readPrompt).toHaveBeenCalledTimes(3 * types.length);
  expect(f.readPrompt).toHaveBeenCalledWith({
    judgeConfigId: "config", seatId: "atlas-seat-1", judgeType: "J-CLASS",
    ...f.config.primaryA!.identity.prompts["J-CLASS"],
  });
  f.readPrompt.mockClear();
  Reflect.deleteProperty(f.raw.classes[0]!, "boundaryRules");
  Reflect.deleteProperty(f.raw.toleranceSeed, "boundaryRuleIds");
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason: "classes[0] must include boundaryRules", conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  ["class only", ["A1"], ["b1"]],
  ["seed only", ["A1", "b1", "c1"], ["c1"]],
  ["both directions", ["A1", "B1"], ["B1", "b1"]],
])("lockstep_rule_sets_must_match_across_classes_seed_and_rubric / %s", (_label, seed, conflictingRuleIds) => {
  const f = fixture();
  f.raw.toleranceSeed.boundaryRuleIds = seed;
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "LOCKSTEP_RULE_SET_MISMATCH", conflictingRuleIds,
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it("lockstep_rule_text_digest_mismatch_refused", () => {
  const f = fixture();
  f.raw.classes.push(classEntry("beta", [first]));
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({ ok: true, ruleIds: ids });
  f.raw.classes[1]!.boundaryRules = [rule("A1", 'Keep "it" Exactly.')];
  f.readPrompt.mockClear();
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "LOCKSTEP_RULE_DIGEST_MISMATCH", conflictingRuleIds: ["A1"],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  ["absent block", "Compiled prompt\n", ids],
  ["duplicate block", block + block, []],
  ["duplicate opening marker", block + marker, []],
  ["extra line", block.replace(secondLine, "Extra line\n" + secondLine), []],
  ["removed line", block.replace(secondLine, ""), ["b1"]],
  ["changed text byte", block.replace("exactly", "Exactly"), ["A1"]],
  ["line is only a substring", block.replace(firstLine, "prefix " + firstLine), ["A1"]],
])("rubric_block_recomputed_from_compiled_bytes / %s", (_label, body, conflictingRuleIds) => {
  const f = fixture();
  changeRubric(f, "tieBreaker", body);
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "LOCKSTEP_RUBRIC_UNBOUND", conflictingRuleIds,
  });
});

it("card_integrity_end_to_end_from_raw_json", () => {
  const f = fixture();
  const fromJson = () => JSON.parse(JSON.stringify(f.raw)) as unknown;
  expect(assertCardIntegrity(fromJson(), f)).toEqual({
    ok: true, ruleIds: ids, verifiedPromptCount: 3 * types.length,
  });
  f.raw.classes[0]!.boundaryRules = [rule("A1", 'Keep "it" Exactly.'), second];
  expect(assertCardIntegrity(fromJson(), f)).toMatchObject({
    ok: false, code: "LOCKSTEP_RUBRIC_UNBOUND", conflictingRuleIds: ["A1"],
  });
});

it.each(types)("prompt_digest_recomputed_from_compiled_bytes / %s", (type) => {
  const f = fixture();
  const pin = f.config.tieBreaker!.identity.prompts[type]!;
  f.bytes.set(pin.promptId, f.bytes.get(pin.promptId)! + "Changed prose");
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "PROMPT_DIGEST_UNVERIFIED", conflictingRuleIds: [],
  });
});

it("reads and verifies all configs", () => {
  const f = fixture();
  const alternate = structuredClone(f.config);
  const pin = alternate.tieBreaker!.identity.prompts["J-CLASS"]!;
  pin.promptId = "alternate-rubric";
  f.bytes.set(pin.promptId, block);
  pin.promptDigest = sha(block);
  Reflect.set(f.raw.judges.judgeConfigs, "alternate", alternate);
  expect(assertCardIntegrity(f.raw, f)).toEqual({
    ok: true, ruleIds: ids, verifiedPromptCount: 6 * types.length,
  });
  f.bytes.set(pin.promptId, block + "changed");
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({ ok: false, code: "PROMPT_DIGEST_UNVERIFIED" });
});

it("refuses missing prompt bytes before hashing", () => {
  const f = fixture();
  f.bytes.delete("tieBreaker-J-CLASS");
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "PROMPT_DIGEST_UNVERIFIED", reason: expect.stringMatching(/^no registered prompt file/),
    conflictingRuleIds: [],
  });
});

it("propagates a pinning refusal unchanged, without rule ids", () => {
  const f = fixture();
  f.bytes.delete("tieBreaker-J-CLASS");
  const verdict = assertCardIntegrity(f.raw, f);
  expect(verdict).not.toHaveProperty("ruleIds");
  expect(verdict).toMatchObject({ ok: false, code: "PROMPT_DIGEST_UNVERIFIED" });
});

it("refuses malformed Unicode even if its replacement bytes match the pin", () => {
  const f = fixture();
  const pin = f.config.tieBreaker!.identity.prompts["J-CITE"]!;
  f.bytes.set(pin.promptId, "\ud800");
  pin.promptDigest = sha("\ufffd");
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "PROMPT_DIGEST_UNVERIFIED", conflictingRuleIds: [],
  });
  f.raw.task.purpose = "\ud800";
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", conflictingRuleIds: [],
  });
});

it("rejects an unknown judge type anywhere before reading a prompt", () => {
  const f = fixture();
  f.config.tieBreaker!.identity.prompts["J-UNKNOWN"] = f.config.tieBreaker!.identity.prompts["J-CITE"]!;
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason: expect.stringContaining("J-UNKNOWN"), conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  ["null prototype", (pin: object) => Object.setPrototypeOf(pin, null)],
  ["symbol key", (pin: object) => Reflect.set(pin, Symbol("promptPath"), "file")],
  ["hidden key", (pin: object) => Object.defineProperty(pin, "promptPath", { value: "file" })],
  ["missing own key", (pin: object) => Reflect.deleteProperty(pin, "rubricVersion")],
] as const)("refuses malformed real prompt pins / %s", (_label, edit) => {
  const f = fixture();
  edit(f.config.tieBreaker!.identity.prompts["J-CLASS"]!);
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason: expect.stringContaining("J-CLASS] prompt pin must be a closed object"),
    conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  ["promptId", " "],
  ["promptDigest", "invalid-digest"],
  ["rubricVersion", " r1"],
] as const)("refuses an invalid pin %s before reading any prompt", (key, invalid) => {
  const f = fixture();
  f.config.tieBreaker!.identity.prompts["J-CLASS"]![key] = invalid;
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason: expect.stringContaining(`J-CLASS].${key}`), conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  ["judges", (f: ReturnType<typeof fixture>) => f.raw.judges, /judges must be a closed object/],
  ["config map", (f: ReturnType<typeof fixture>) => f.raw.judges.judgeConfigs, /judgeConfigs must be a non-empty object/],
  ["config", (f: ReturnType<typeof fixture>) => f.config, /judgeConfigs\[config\] must be a closed object/],
  ["seat", (f: ReturnType<typeof fixture>) => f.config.primaryA!, /primaryA seat must be a closed object/],
  ["identity", (f: ReturnType<typeof fixture>) => f.config.primaryA!.identity, /primaryA.identity must be a closed object/],
  ["prompt map", (f: ReturnType<typeof fixture>) => f.config.primaryA!.identity.prompts, /prompts key .* is not a judge type/],
] as const)("refuses unknown own keys on prompt containers / %s", (_label, container, reason) => {
  const f = fixture();
  Object.defineProperty(container(f), "hidden", { value: true });
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason, conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  ["config map", (f: ReturnType<typeof fixture>) => f.raw.judges.judgeConfigs, /judgeConfigs must be a non-empty object/],
  ["prompt map", (f: ReturnType<typeof fixture>) => f.config.primaryA!.identity.prompts, /prompts must be an object/],
] as const)("refuses a null-prototype %s", (_label, container, reason) => {
  const f = fixture();
  Object.setPrototypeOf(container(f), null);
  expect(assertCardIntegrity(f.raw, f)).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason, conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

it.each([
  [{ provider: "other" }, /not in the seat registry/],
  [{ seatId: "other" }, /not in the seat registry/],
  [{ model: null }, /unpinned/],
  [{ modelVersion: null }, /unpinned/],
  [{ model: "other" }, /model .* is not the registered/],
  [{ modelVersion: "other" }, /modelVersion .* is not the registered/],
] as const)("seat_identity_must_match_production_registry / %j", (edit, reason) => {
  const f = fixture();
  const rows = [{ ...ROWS[0]!, ...edit }, ...ROWS.slice(1)];
  expect(verifyPromptPinning(parsed(f.raw).card, { rows, readPrompt: f.readPrompt })).toMatchObject({
    ok: false, code: "SEAT_IDENTITY_UNREGISTERED", reason: expect.stringMatching(reason), conflictingRuleIds: [],
  });
  expect(f.readPrompt).not.toHaveBeenCalled();
});

function succession() {
  const { raw: previous } = fixture();
  const { cardDigest } = parsed(previous);
  const next = { ...previous, cardVersion: "1.1.0", predecessorCardDigest: cardDigest };
  const registration = {
    schema: "engram.eval.card-registration/v1",
    taskId: previous.task.taskId,
    cardVersion: previous.cardVersion,
    cardDigest,
  };
  return { previous, next, registration };
}

it("succession_recomputes_digest_and_refuses_self_declared", () => {
  const { previous, next, registration } = succession();
  const success = { ok: true, cardVersion: next.cardVersion, cardDigest: parsed(next).cardDigest };
  expect(verifyCardSuccession(previous, next)).toEqual(success);
  expect(verifyCardSuccession(previous, previous)).toEqual({
    ok: true, cardVersion: previous.cardVersion, cardDigest: registration.cardDigest,
  });
  for (const [prev, candidate] of [
    [{ ...previous, cardDigest: registration.cardDigest }, next],
    [previous, { ...next, cardDigest: registration.cardDigest }],
    [registration, next],
    [Object.defineProperty({ ...previous }, "cardDigest", { value: registration.cardDigest }), next],
  ]) {
    expect(verifyCardSuccession(prev, candidate)).toMatchObject({
      ok: false, code: "CARD_SHAPE_REFUSED", conflictingRuleIds: [],
    });
  }
  const resolve = vi.fn(() => registration);
  expect(verifyCardSuccession(undefined, next, { resolve })).toEqual(success);
  expect(resolve).toHaveBeenCalledExactlyOnceWith(next.predecessorCardDigest);
  resolve.mockClear();
  expect(verifyCardSuccession(undefined, previous, { resolve })).toEqual({
    ok: true, cardVersion: previous.cardVersion, cardDigest: registration.cardDigest,
  });
  expect(resolve).not.toHaveBeenCalled();
  expect(verifyCardSuccession(undefined, next)).toMatchObject({ ok: false, code: "CARD_SUCCESSION_UNBOUND" });
  expect(verifyCardSuccession(undefined, next, { resolve: () => null })).toMatchObject({
    ok: false, code: "CARD_SUCCESSION_UNBOUND",
  });
});

it.each([
  ["schema", { schema: "other" }],
  ["task id", { taskId: " task" }],
  ["version", { cardVersion: "1.00.0" }],
  ["digest", { cardDigest: "bad" }],
  ["extra key", { extra: true }],
  ["missing key", { cardVersion: undefined }],
] as const)("refuses malformed host registration / %s", (label, change) => {
  const { next, registration } = succession();
  const row = { ...registration, ...change };
  if (label === "missing key") {
    Reflect.deleteProperty(row, "cardVersion");
  }
  const reason = label === "missing key" ? "card registration must include cardVersion" : expect.stringMatching(/^card registration/);
  expect(verifyCardSuccession(undefined, next, { resolve: () => row })).toMatchObject({
    ok: false, code: "CARD_SHAPE_REFUSED", reason, conflictingRuleIds: [],
  });
});

it("refuses host registrations with non-plain prototypes or hidden keys", () => {
  const { next, registration } = succession();
  for (const row of [
    Object.assign(Object.create(null), registration),
    Object.defineProperty({ ...registration }, "extra", { value: true }),
    { ...registration, [Symbol("extra")]: true },
    Object.assign(Object.create({ taskId: registration.taskId }), {
      schema: registration.schema, cardVersion: registration.cardVersion, cardDigest: registration.cardDigest,
    }),
  ]) {
    expect(verifyCardSuccession(undefined, next, { resolve: () => row })).toMatchObject({
      ok: false, code: "CARD_SHAPE_REFUSED", conflictingRuleIds: [],
    });
  }
});

it("binds the predecessor digest and task id for both predecessor sources", () => {
  const { previous, next, registration } = succession();
  const wrongDigest = "b".repeat(64);
  const wrongTask = { ...next, task: { ...next.task, taskId: "different-task" } };
  for (const result of [
    verifyCardSuccession(previous, { ...next, predecessorCardDigest: wrongDigest }),
    verifyCardSuccession(previous, wrongTask),
    verifyCardSuccession(undefined, next, { resolve: () => ({ ...registration, cardDigest: wrongDigest }) }),
    verifyCardSuccession(undefined, wrongTask, { resolve: () => registration }),
  ]) {
    expect(result).toMatchObject({ ok: false, code: "CARD_SUCCESSION_UNBOUND", conflictingRuleIds: [] });
  }
  const { predecessorCardDigest: _omitted, ...undeclared } = previous;
  expect(verifyCardSuccession(undefined, undeclared)).toMatchObject({
    ok: false, code: "CARD_SUCCESSION_UNBOUND", conflictingRuleIds: [],
  });
});

it("refuses a registry response carrying a digest other than the looked-up predecessor", () => {
  const { next, registration } = succession();
  const cardDigest = parsed(next).cardDigest;
  expect(cardDigest).not.toBe(next.predecessorCardDigest);
  for (const change of [{ cardVersion: "1.0.0" }, { cardVersion: next.cardVersion }, { taskId: "different-task" }]) {
    expect(verifyCardSuccession(undefined, next, {
      resolve: () => ({ ...registration, cardDigest, ...change }),
    })).toMatchObject({
      ok: false, code: "CARD_SUCCESSION_UNBOUND", reason: expect.stringContaining("registry returned"), conflictingRuleIds: [],
    });
  }
});

it.each([
  ["1.0.0", "1.0.0", false],
  ["1.9.0", "1.10.0", true],
  ["1.10.0", "1.9.9", false],
  ["1.0.9", "1.0.10", true],
  ["1.0.10", "1.0.9", false],
  ["9007199254740993.0.0", "9007199254740992.1.0", false],
  ["9007199254740992.1.0", "9007199254740993.0.0", true],
])("compares versions exactly / %s -> %s", (from, to, ok) => {
  const { previous, next } = succession();
  previous.cardVersion = from;
  next.cardVersion = to;
  next.predecessorCardDigest = parsed(previous).cardDigest;
  const result = verifyCardSuccession(previous, next);
  expect(result).toEqual(ok
    ? { ok: true, cardDigest: parsed(next).cardDigest, cardVersion: to }
    : { ok: false, code: "CARD_SUCCESSION_UNBOUND", reason: expect.stringContaining("must increase"), conflictingRuleIds: [] });
});

it("refuses invalid versions on either full card, including genesis", () => {
  const { previous, next } = succession();
  for (const result of [
    verifyCardSuccession({ ...previous, cardVersion: "1.0" }, next),
    verifyCardSuccession(previous, { ...next, cardVersion: "1.0.0-rc.1" }),
    verifyCardSuccession(undefined, { ...previous, cardVersion: "01.0.0" }),
  ]) {
    expect(result).toMatchObject({
      ok: false, code: "CARD_SHAPE_REFUSED", reason: expect.stringContaining("cardVersion"), conflictingRuleIds: [],
    });
  }
});
