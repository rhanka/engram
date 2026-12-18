import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkedAnswerCli } from "../src/linked-answer-cli.js";
import { alpha, input, original, refused, source } from "./linked-sqlite-fixture.js";

const open = vi.hoisted(() => vi.fn(function () { throw Error("unexpected open"); }));
vi.mock("node:sqlite", () => ({ DatabaseSync: open }));

const { partition, snapshot, selectionDigest } = input;
const lock = { partition, snapshot, selectionDigest, generation: original, entries: [alpha], sqlite: ":memory:" };

describe.each(["sqlite", "postgres"])("linked-answer %s validation", store => {
  let dir: string;
  beforeEach(() => {
    mkdirSync(".tmp", { recursive: true });
    dir = mkdtempSync(".tmp/linked-validation-");
    open.mockClear();
    vi.spyOn(Client.prototype, "connect").mockRejectedValue(Error("unexpected connect"));
    vi.spyOn(Client.prototype, "end").mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  function run(question: string, sub?: string[], value: unknown = lock) {
    const locks = join(dir, "locks.json");
    writeFileSync(locks, JSON.stringify({ garden: value }));
    return linkedAnswerCli(question, { ontologySet: "garden", store, sub }, false, locks, "postgres://unused/unused");
  }

  function expectNoDriver() {
    expect(open).not.toHaveBeenCalled();
    expect(Client.prototype.connect).not.toHaveBeenCalled();
  }

  it("reaches the selected driver with a valid request", async () => {
    await refused(run("seed", ["leaf"]), "unavailable_data");
    expect(store === "sqlite" ? open : Client.prototype.connect).toHaveBeenCalledOnce();
  });

  it.each([
    [undefined, undefined], ["x".repeat(257), undefined],
    ["seed", ["x".repeat(257)]], ["seed", ["a", "b", "c", "d"]],
  ] as const)("rejects invalid request %# before driver access", async (question, sub) => {
    await refused(run(question!, sub && [...sub]), "invalid_input");
    expectNoDriver();
  });

  it.each([
    { snapshot: "bad" }, { generation: "bad" }, { selectionDigest: "bad" }, { partition: 1 },
    { partition: "" }, { entries: [] }, { entries: { 0: alpha, length: 1 } }, { entries: [source] },
    { entries: ["bad"] },
  ])("rejects malformed lock %# before driver access", async change => {
    await refused(run("seed", undefined, { ...lock, ...change }), "invalid_input");
    expectNoDriver();
  });

  it("distinguishes a null lock from an absent registry entry", async () => {
    await refused(run("seed", undefined, null), "invalid_input");
    expectNoDriver();
  });
});
