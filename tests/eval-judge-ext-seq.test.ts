import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { registerJudgeCommands } from "../src/eval/judge-cite-cli-register.js";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_SCHEMA } from "../src/eval/judge-ext-input.js";
import { ABSENCE_REASON_ROWS } from "../src/eval/judge-ext-reasons.js";
import { runJudgeExtCli, type ExtSeatRequest } from "../src/eval/judge-ext-seq.js";

const a = "a".repeat(64);
const b = "b".repeat(64);
const cardDigest = "c".repeat(64);
const text = "The sample contains blue squares.";
const sourceSha256 = sha256Hex(text);
const payload = { kind: "absence", scope: "whole-source", token: "NO_CIRCLES", checkedRegion: { start: 0, end: text.length, text } };
const [yes, no] = ABSENCE_REASON_ROWS.map((row) => JSON.stringify(row));
const dirs: string[] = [];
const seat = (seatId: string, vendor: string) => ({
  seatId, vendor, provider: "mesh", identity: { model: `model-${seatId}`, modelVersion: "1", promptDigest: a, promptId: "absence-v1" },
});
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});
function fixture(units = [a], diagnosticOnly: string[] = [], sameVendor = false) {
  mkdirSync(".tmp", { recursive: true });
  const input = mkdtempSync(".tmp/ext-seq-");
  dirs.push(input);
  mkdirSync(join(input, "sources"));
  writeFileSync(join(input, "sources", `${sourceSha256}.txt`), text);
  writeFileSync(join(input, "manifest.json"), canonicalBytes({ schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest, units, diagnosticOnly }) + "\n");
  const rows = units.map((unitId) => canonicalBytes({ schema: EXT_INPUT_SCHEMA, unitId, cardDigest, sourceSha256, kind: "absence", payload }) + "\n");
  writeFileSync(join(input, "units.jsonl"), rows.join(""));
  const catalog = join(input, "catalog.json");
  const out = join(input, "out.jsonl");
  const entry = {
    id: "synthetic-v1", absenceTokens: { NO_CIRCLES: "There are no circles." },
    primaryA: seat("first", "one"), primaryB: seat("second", sameVendor ? "one" : "two"), tieBreaker: seat("third", "three"),
  };
  writeFileSync(catalog, JSON.stringify({ schema: "engram.eval.judge-catalog/v1", entries: [entry] }));
  return { judgeType: "J-ABSENCE", input, catalog, entry: entry.id, out };
}
function fake(...answers: (string | undefined)[]) {
  const requests: ExtSeatRequest[] = [];
  const run = async (opts: ReturnType<typeof fixture>) => {
    await runJudgeExtCli(opts, {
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
    return readFileSync(opts.out, "utf8");
  };
  return { run, requests, seats: () => requests.map(({ seat }) => seat.seatId) };
}
it.each(["J-EQUIV", "J-CLASS"])("registers ext-run and refuses %s before reading files", async (judgeType) => {
  const program = new Command();
  registerJudgeCommands(program);
  const args = ["judge", "ext-run", "--judge-type", judgeType, "--input", "missing", "--catalog", "missing", "--entry", "x", "--out", "missing"];
  await expect(program.parseAsync(args, { from: "user" })).rejects.toMatchObject({ code: "JUDGE_TYPE_NOT_YET" });
});
it("resolves agreement after exactly two ordered primary calls", async () => {
  const port = fake(yes, yes);
  const row = JSON.parse(await port.run(fixture()));
  expect(port.seats()).toEqual(["first", "second"]);
  expect(row).toEqual({
    unitId: a, judgeType: "J-ABSENCE", status: "resolved", verdict: true, actionCategory: "ACTION_ABSENCE_CONFIRM",
    reasonCode: "ABSENCE_SUPPORTED", tiebreak: null, catalogEntry: "synthetic-v1", inputDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
    votes: [{ seat: "first", model: "model-first", ...ABSENCE_REASON_ROWS[0] }, { seat: "second", model: "model-second", ...ABSENCE_REASON_ROWS[0] }],
  });
});
it("calls the third seat exactly once on disagreement with the same verdict-blind payload", async () => {
  const port = fake(yes, no, no);
  const row = JSON.parse(await port.run(fixture()));
  expect(port.seats()).toEqual(["first", "second", "third"]);
  expect(port.requests[2]).toEqual({ seat: port.requests[2]?.seat, credential: null, payload });
  expect(row).toMatchObject({ status: "resolved", verdict: false, tiebreak: { seat: "third", ...ABSENCE_REASON_ROWS[1] } });
});
it("records an excluded gate with zero model calls", async () => {
  const port = fake();
  expect(JSON.parse(await port.run(fixture([a], [a])))).toMatchObject({ status: "excluded", reasonCode: "diagnosticOnly", votes: [], tiebreak: null });
  expect(port.seats()).toEqual([]);
});
it("refuses same-vendor primaries before dispatch", async () => {
  const port = fake();
  await expect(port.run(fixture([a], [], true))).rejects.toMatchObject({ code: "CATALOG_PRIMARIES_SAME_VENDOR" });
  expect(port.seats()).toEqual([]);
});
it("records malformed and inconsistent answers with the refusing seat", async () => {
  const port = fake("{", yes, yes, no, '{"acceptable":true,"reasonCode":"ABSENCE_CONTRADICTED","actionCategory":"ACTION_ABSENCE_REJECT"}');
  const rows = (await port.run(fixture([a, b]))).trimEnd().split("\n").map((line) => JSON.parse(line));
  expect(rows).toMatchObject([
    { status: "invalid-answer", reasonCode: "INVALID_ANSWER_PRIMARY_A", votes: [{ seat: "second" }], tiebreak: null },
    { status: "invalid-answer", reasonCode: "INVALID_ANSWER_TIEBREAKER", votes: [{ seat: "first" }, { seat: "second" }], tiebreak: null },
  ]);
});
it("resumes completed units and re-sorts the merged output", async () => {
  const opts = fixture([b, a]);
  const full = await fake(yes, yes, no, no).run(opts);
  expect(full.trimEnd().split("\n").map((line) => JSON.parse(line).unitId)).toEqual([a, b]);
  const [, second] = full.trimEnd().split("\n").map((line) => line + "\n");
  writeFileSync(opts.out, second ?? "");
  const port = fake(yes, yes);
  expect(await port.run(opts)).toBe(full);
  expect(port.seats()).toEqual(["first", "second"]);
});
it("produces byte-identical output on separate fresh runs and skips a finished file", async () => {
  const opts = fixture([b, a]);
  const first = await fake(yes, yes, no, no).run(opts);
  expect(await fake(yes, yes, no, no).run({ ...opts, out: opts.out + ".second" })).toBe(first);
  expect(await fake().run(opts)).toBe(first);
});
