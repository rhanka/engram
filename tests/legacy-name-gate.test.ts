import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));
const legacyName = /graphify/i;
const exceptions = JSON.parse(
  readFileSync(new URL("./fixtures/legacy-name-allowlist.json", import.meta.url), "utf8"),
) as Record<string, string>;

function containsLegacyName(relativePath: string): boolean {
  const path = join(root, relativePath);
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return false;
  if (legacyName.test(relativePath)) return true;
  if (entry.isSymbolicLink()) return legacyName.test(readlinkSync(path));
  // Search bytes from binary fixtures as well as text.
  return entry.isFile() && legacyName.test(readFileSync(path, "latin1"));
}

it("allows the legacy Engram name only in the files that still need it", () => {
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
  const matches = new Set([...paths].filter(containsLegacyName));
  const allowed = Object.keys(exceptions);
  expect({
    unexpected: [...matches].filter((path) => !Object.hasOwn(exceptions, path)).sort(),
    stale: allowed.filter((path) => !matches.has(path)).sort(),
    missingReasons: allowed.filter((path) => !exceptions[path]?.trim()).sort(),
  }).toEqual({ unexpected: [], stale: [], missingReasons: [] });
});
