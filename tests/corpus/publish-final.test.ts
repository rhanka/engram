import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { publish } from "../../src/corpus/publish.js";
import { corpusHeadPath, corpusOperationPath, corpusRequestPath, readCorpusHead } from "../../src/storage/corpus-head.js";

const fault = vi.hoisted(() => ({ fullDirectory: "", syncDirectory: "", afterRename: "" }));
const events = vi.hoisted(() => [] as string[]);
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const paths = new Map<number, string>();
  const errno = (code: string) => Object.assign(new Error(code), { code });
  return {
    ...fs,
    openSync: (...args: Parameters<typeof fs.openSync>) => {
      const path = String(args[0]);
      if (args[1] === "w" && dirname(path) === fault.fullDirectory) throw errno("ENOSPC");
      const fd = fs.openSync(...args);
      paths.set(fd, path);
      return fd;
    },
    renameSync: (from: string, to: string) => {
      fs.renameSync(from, to);
      events.push(`rename ${to}`);
    },
    fsyncSync: (fd: number) => {
      const path = paths.get(fd);
      if (path === fault.syncDirectory && (!fault.afterRename || events.includes(`rename ${fault.afterRename}`))) throw errno("EIO");
      fs.fsyncSync(fd);
      events.push(`sync ${path}`);
    },
  };
});

const scratch: string[] = [];
afterEach(() => {
  fault.fullDirectory = fault.syncDirectory = fault.afterRename = "";
  events.length = 0;
  for (const root of scratch.splice(0)) rmSync(root, { force: true, recursive: true });
});

function staged() {
  const headsRoot = mkdtempSync(join(process.cwd(), ".tmp", "c03-final-"));
  scratch.push(headsRoot);
  const releaseId = (hex: string) => `sha256:${hex.repeat(64)}`;
  const a = join(headsRoot, "a.json");
  const b = join(headsRoot, "b.json");
  const firstHead = { release_id: releaseId("a"), generation: "1" };
  for (const [path, digest] of [[a, "a"], [b, "b"]] as const) {
    writeFileSync(path, JSON.stringify({
      release_id: releaseId(digest),
      body: { scope_ref: "graphlm", purpose_ref: "pilot", logical_state_digest: releaseId(digest) },
    }));
  }
  const headPath = corpusHeadPath(headsRoot, "graphlm", "pilot");
  return { headsRoot, a, b, firstHead, headPath, receipt: corpusOperationPath(headPath, "op-a"), pending: corpusRequestPath(headPath) };
}

it("rf_allowlist has no C03 exception in the shared writer fixture", () => {
  const allowances = JSON.parse(readFileSync("tests/fixtures/multi-links/writer-allowlist.json", "utf8")) as Array<{ file: string }>;
  expect(allowances.filter(({ file }) => /^src\/storage\/corpus-head(?:-.*)?\.ts$/.test(file))).toEqual([]);
});

it("rf_implementation fits the 145 physical-line C03 ceiling", () => {
  const files = ["src/corpus/publish.ts", "src/storage/corpus-head.ts", "src/storage/corpus-head-write.ts"];
  const physicalLines = (file: string) => readFileSync(file, "utf8").trimEnd().split("\n").length;
  const entryLines = readFileSync("src/corpus/index.ts", "utf8").split("\n").filter((line) => /GC:242 publish|from "\.\/publish\.js"/.test(line));
  const implementation = files.filter(existsSync).reduce((total, file) => total + physicalLines(file), entryLines.length);
  expect(implementation).toBeLessThanOrEqual(145);
});

it("rf_receipt ENOSPC after head commit reports an uncertain publication", async () => {
  const { a, headsRoot, headPath, firstHead, receipt } = staged();
  fault.fullDirectory = dirname(receipt);
  const error = await publish(a, null, "op-a", { headsRoot }).catch((failure: unknown) => failure);
  expect(readCorpusHead(headPath)).toMatchObject(firstHead);
  expect(existsSync(receipt)).toBe(false);
  expect(error).toMatchObject({ name: "CorpusHeadError", code: "corpus-head-uncertain", message: expect.stringContaining("ENOSPC") });
});

it("rf_parent fsync must succeed on retry even when mkdir already succeeded", async () => {
  const { a, headsRoot, headPath, pending } = staged();
  fault.syncDirectory = dirname(headPath);
  const run = () => publish(a, null, "op-a", { headsRoot });
  await expect(run()).rejects.toMatchObject({ code: "corpus-head-unwritable" });
  expect(existsSync(dirname(pending))).toBe(true);
  await expect(run()).rejects.toMatchObject({ code: "corpus-head-unwritable" });
  expect(existsSync(headPath)).toBe(false);
  fault.syncDirectory = "";
  await expect(run()).resolves.toMatchObject({ body: { status: "published" } });
  const synced = events.indexOf(`sync ${dirname(headPath)}`);
  expect(synced).toBeGreaterThanOrEqual(0);
  expect(synced).toBeLessThan(events.indexOf(`rename ${pending}`));
});

it("rf_visible receipt needs a successful directory fsync before replay or another advance", async () => {
  const { a, b, headsRoot, headPath, firstHead, receipt, pending } = staged();
  fault.syncDirectory = dirname(receipt);
  fault.afterRename = receipt;
  const replayA = () => publish(a, null, "op-a", { headsRoot });
  const advanceB = () => publish(b, firstHead, "op-b", { headsRoot });
  await expect(replayA()).rejects.toMatchObject({ code: "corpus-head-uncertain" });
  const original = JSON.parse(readFileSync(receipt, "utf8"));
  const request = readFileSync(pending, "utf8");
  const replayFailure = await replayA().catch((error: unknown) => error);
  const advanceFailure = await advanceB().catch((error: unknown) => error);
  expect(readFileSync(pending, "utf8")).toBe(request);
  expect(readCorpusHead(headPath)).toMatchObject(firstHead);
  expect(replayFailure).toMatchObject({ code: "corpus-head-uncertain" });
  expect(advanceFailure).toMatchObject({ code: "corpus-head-uncertain" });
  fault.syncDirectory = "";
  events.length = 0;
  await expect(advanceB()).resolves.toMatchObject({ body: { status: "published" } });
  const synced = events.indexOf(`sync ${dirname(receipt)}`);
  expect(synced).toBeGreaterThanOrEqual(0);
  expect(synced).toBeLessThan(events.indexOf(`rename ${pending}`));
  await expect(replayA()).resolves.toEqual(original);
});
