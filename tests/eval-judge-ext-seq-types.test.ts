import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_SCHEMA } from "../src/eval/judge-ext-input.js";
import type { ExtJudgePayload, MaskedEvent } from "../src/eval/judge-ext-payload-types.js";
import { REASON_ROWS_BY_KIND } from "../src/eval/judge-ext-reasons.js";
import { extUnitPrompt } from "../src/eval/judge-ext-seq-prompt.js";
import { runJudgeExtCli, type ExtSeatRequest } from "../src/eval/judge-ext-seq.js";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
const text = "Lime bought Mint.";
const sourceSha256 = sha256Hex(text);
const unitId = "a".repeat(64);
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
const seat = (seatId: string) => ({
  provider: "mesh", seatId, vendor: seatId, identity: { model: seatId, modelVersion: "1", promptId: "base", promptDigest: unitId },
});
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});
function fixture(payload: Payload, pins: Partial<typeof promptPins> = promptPins) {
  mkdirSync(".tmp", { recursive: true });
  const input = mkdtempSync(".tmp/seq-types-");
  dirs.push(input);
  mkdirSync(join(input, "sources"));
  writeFileSync(join(input, "sources", `${sourceSha256}.txt`), text);
  const manifest = { schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest, units: [unitId], diagnosticOnly: [] };
  writeFileSync(join(input, "manifest.json"), canonicalBytes(manifest) + "\n");
  const unit = { schema: EXT_INPUT_SCHEMA, unitId, cardDigest, sourceSha256, kind: payload.kind, payload };
  writeFileSync(join(input, "units.jsonl"), canonicalBytes(unit) + "\n");
  const entry = {
    id: "synthetic", primaryA: seat("first"), primaryB: seat("second"), tieBreaker: seat("third"), absenceTokens: {}, promptPins: pins,
  };
  const catalog = join(input, "catalog.json");
  writeFileSync(catalog, JSON.stringify({ schema: "engram.eval.judge-catalog/v1", entries: [entry] }));
  return { judgeType: payload.kind === "class" ? "J-CLASS" : "J-EQUIV", input, catalog, entry: entry.id, out: join(input, "out.jsonl") };
}
function fake(...answers: string[]) {
  const requests: ExtSeatRequest[] = [];
  const run = (opts: ReturnType<typeof fixture>) => runJudgeExtCli(opts, {
    availability: () => "available",
    call: (request) => {
      requests.push(request);
      const text = answers.shift();
      if (text === undefined) {
        throw new Error("unexpected call");
      }
      return { kind: "answer", text };
    },
  });
  return { requests, run, seats: () => requests.map(({ seat }) => seat.seatId) };
}
const row = (out: string): unknown => JSON.parse(readFileSync(out, "utf8"));
describe.each(cases)("$kind", (payload) => {
  const [yes, second, third, fourth] = REASON_ROWS_BY_KIND[payload.kind];
  const [no, alternative] = payload.kind === "field-value" ? [second, third] : [third, fourth];
  it("resolves agreement and renders only the closed semantic payload", async () => {
    const opts = fixture(payload);
    const port = fake(JSON.stringify(yes), JSON.stringify(yes));
    await port.run(opts);
    expect(port.seats()).toEqual(["first", "second"]);
    expect(row(opts.out)).toMatchObject({ judgeType: opts.judgeType, status: "resolved", verdict: true, tiebreak: null });
    const request = port.requests[0];
    expect(request?.seat.identity).toMatchObject(promptPins[payload.kind]);
    const rendered = extUnitPrompt(payload.kind).prompt(request?.payload);
    expect(JSON.parse(rendered)).toEqual(payload);
    expect(rendered).not.toMatch(/sourceSha256|unitId|cardDigest|provenance|reference|prediction/);
  });
  it.each([yes, alternative])("uses a blinded third call on disagreement with $reasonCode", async (first) => {
    const opts = fixture(payload);
    const port = fake(JSON.stringify(first), JSON.stringify(no), JSON.stringify(no));
    await port.run(opts);
    expect(port.seats()).toEqual(["first", "second", "third"]);
    expect(port.requests[2]).toEqual({ seat: port.requests[2]?.seat, credential: null, payload });
    expect(row(opts.out)).toMatchObject({ status: "resolved", verdict: false, tiebreak: { seat: "third", ...no } });
  });
  it("records a wrong-kind triple as a typed invalid answer", async () => {
    const opts = fixture(payload);
    const port = fake(JSON.stringify(REASON_ROWS_BY_KIND.absence[0]), JSON.stringify(yes));
    await port.run(opts);
    expect(port.seats()).toEqual(["first", "second"]);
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
});
