import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { acquireSharedRebuildLock } from "../src/rebuild-lock.js";

const exec = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (original) => ({
  ...await original<typeof import("node:child_process")>(),
  execFileSync: exec,
}));

afterEach(() => exec.mockReset());

it.each(["unreadable creation date", "expired matching claim"])("reclaims a Windows claim with %s", (kind) => {
  const dir = mkdtempSync(join(process.cwd(), ".rebuild-lock-platform-"));
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...platform, value: "win32" });
  try {
    const claims = join(dir, ".rebuild.lock.d");
    const oldClaim = "4.123.abcdef01-abcd-abcd-abcd-abcdef012345";
    const stale = join(claims, kind === "expired matching claim" ? `${oldClaim}.${Date.now() - 25 * 60 * 60 * 1000}` : oldClaim);
    mkdirSync(claims);
    writeFileSync(stale, "");
    exec.mockImplementation((_exe, args: string[]) => {
      const script = args.at(-1)!;
      if (!script.includes("ProcessId = 4'")) return "456";
      if (kind === "expired matching claim") return "123";
      if (!script.includes('$p -and $p.CreationDate')) throw new Error("CreationDate is null");
      return "";
    });
    const lock = acquireSharedRebuildLock(dir);
    try {
      expect(lock).toBeDefined();
      expect(existsSync(stale)).toBe(false);
    } finally {
      lock?.release();
    }
  } finally {
    Object.defineProperty(process, "platform", platform);
    rmSync(dir, { recursive: true, force: true });
  }
});
