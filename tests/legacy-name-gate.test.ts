import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { parseDocument } from "yaml";

const root = fileURLToPath(new URL("../", import.meta.url));
const legacyName = /graphify/gi;
const count = (text: string) => text.match(legacyName)?.length ?? 0;

function readExceptions(text: string): Record<string, [maxOccurrences: number, reason: string]> {
  // JSON.parse accepts duplicate keys. Check key uniqueness before using it
  // to enforce JSON syntax and read the file.
  const document = parseDocument(text, { schema: "json", uniqueKeys: true });
  if (document.errors.length) throw document.errors[0];
  const entries = JSON.parse(text);
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    throw new Error("Expected an object keyed by exact file paths");
  }
  for (const [path, exception] of Object.entries(entries)) {
    if (!Array.isArray(exception) || exception.length !== 2 ||
        !Number.isSafeInteger(exception[0]) || exception[0] < 1 ||
        typeof exception[1] !== "string" || !exception[1].trim()) {
      throw new Error(`Expected a positive maximum and a reason for ${path}`);
    }
  }
  return entries;
}

function countLegacyNames(relativePath: string): number {
  const path = join(root, relativePath);
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return 0;
  const pathCount = count(relativePath);
  if (entry.isSymbolicLink()) return pathCount + count(readlinkSync(path));
  // Search bytes from binary fixtures as well as text.
  return pathCount + (entry.isFile() ? count(readFileSync(path, "latin1")) : 0);
}

it("rejects duplicate allowlist keys before applying their limits", () => {
  expect(() => readExceptions('{"README.md":[1,"first"],"README.md":[2,"second"]}'))
    .toThrow(/keys must be unique/i);
});

it("allows the legacy Engram name only in the files that still need it", () => {
  const exceptions = readExceptions(
    readFileSync(new URL("./fixtures/legacy-name-allowlist.json", import.meta.url), "utf8"),
  );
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
  const matches = new Map<string, number>();
  for (const path of paths) {
    const occurrences = countLegacyNames(path);
    if (occurrences) matches.set(path, occurrences);
  }
  const allowed = Object.keys(exceptions);
  expect({
    unexpected: [...matches.keys()].filter((path) => !Object.hasOwn(exceptions, path)).sort(),
    stale: allowed.filter((path) => !matches.has(path)).sort(),
    overLimit: allowed.flatMap((path) => {
      const actual = matches.get(path) ?? 0;
      const [maximum, reason] = exceptions[path]!;
      return actual > maximum ? [{ path, actual, maximum, reason }] : [];
    }),
  }).toEqual({ unexpected: [], stale: [], overLimit: [] });
});
