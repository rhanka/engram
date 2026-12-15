import { randomUUID } from "node:crypto";
import { linkSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { failCli } from "./judge-cite-cli-port.js";

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

function lockState(path: string): "missing" | "live" | "stale" {
  let bytes: string;
  try {
    bytes = readFileSync(path, "utf8");
  } catch (error) {
    if (codeOf(error) === "ENOENT") { return "missing"; }
    throw error;
  }
  let owner: { pid?: number } | null;
  try {
    owner = JSON.parse(bytes);
  } catch {
    return failCli("EXT_RUN_LOCKED", "output lock has unreadable ownership");
  }
  const pid = owner?.pid;
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fff_ffff) {
    failCli("EXT_RUN_LOCKED", "output lock has invalid ownership");
  }
  try {
    process.kill(pid, 0);
    return "live";
  } catch (error) {
    if (codeOf(error) === "ESRCH") { return "stale"; }
    if (codeOf(error) === "EPERM") { return "live"; }
    throw error;
  }
}

function publishOwner(candidate: string, path: string): boolean {
  try {
    linkSync(candidate, path);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") { return false; }
    throw error;
  }
}

function claim(candidate: string, path: string): void {
  if (publishOwner(candidate, path)) { return; }
  const state = lockState(path);
  if (state === "missing" && publishOwner(candidate, path)) { return; }
  if (state === "stale") {
    // Serialize reaping so a contender cannot unlink a lock replaced by another reaper.
    // A reaper can also die, so its guard uses the same ownership and recovery protocol.
    const guard = path + ".reap";
    claim(candidate, guard);
    try {
      if (lockState(path) === "stale") { unlinkSync(path); }
      if (publishOwner(candidate, path)) { return; }
    } finally {
      unlinkSync(guard);
    }
  }
  failCli("EXT_RUN_LOCKED", "output is locked by a live process");
}

export function lockExtRun(out: string): () => void {
  const path = out + ".lock";
  const candidate = path + "." + randomUUID();
  // Publish complete ownership metadata atomically, including when two runners start together.
  writeFileSync(candidate, JSON.stringify({ pid: process.pid, startedAt: Date.now() }) + "\n",
    { flag: "wx", mode: 0o600 });
  try {
    claim(candidate, path);
  } finally {
    unlinkSync(candidate);
  }
  return () => unlinkSync(path);
}
