import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { formerName } from "./helpers/former-name.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const pattern = new RegExp(formerName, "gi");
const count = (text: string) => text.match(pattern)?.length ?? 0;

// Track is the only writer of its event log.
const TRACK_LOG = ".track/events.jsonl";

function countFormerName(relativePath: string): number {
  const path = join(root, relativePath);
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return 0;
  const pathCount = count(relativePath);
  if (entry.isSymbolicLink()) return pathCount + count(readlinkSync(path));
  // Search bytes from binary fixtures as well as text.
  return pathCount + (entry.isFile() ? count(readFileSync(path, "latin1")) : 0);
}

it("keeps the former product name out of every file and path", () => {
  const gitOptions = {
    cwd: root,
    encoding: "utf8" as const,
    maxBuffer: 8 * 1024 * 1024,
  };
  const tracked = execFileSync("git", ["ls-files", "--cached", "-z"], gitOptions);
  // The task workspace stores temporary files and diagnostics here. Tracked
  // files are always checked, including any tracked files under this path.
  const untracked = execFileSync(
    "git", ["ls-files", "--others", "--exclude-standard", "-z", "--", ".", ":(exclude,top).tmp/"],
    gitOptions,
  );
  const paths = new Set((tracked + untracked).split("\0").filter(Boolean));
  paths.delete(TRACK_LOG);
  expect(paths.size).toBeGreaterThan(0);
  const matches = [...paths].flatMap((path) => {
    const occurrences = countFormerName(path);
    return occurrences ? [{ path, occurrences }] : [];
  });
  expect(matches).toEqual([]);
});
