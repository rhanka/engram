import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// H4: resolve the actual import condition inside a fresh offline pack, never the source twin.
export function packedBrowser(path = "dist/sheet-ontology-browser.js"): Buffer {
  if (!existsSync(path)) throw new Error("build dist first: " + path);
  mkdirSync(".tmp", { recursive: true });
  const dir = mkdtempSync(".tmp/h4-");
  try {
    const file = execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--silent", "--pack-destination", dir], { encoding: "utf8" }).trim();
    const read = (path: string) => execFileSync("tar", ["-xOzf", join(dir, file), "package/" + path]);
    const entry = JSON.parse(read("package.json").toString()).exports["./sheet-ontology/browser"];
    expect(entry.import).toBe("./dist/sheet-ontology-browser.js");
    return read(entry.import.slice(2));
  } finally { rmSync(dir, { recursive: true }); expect(existsSync(dir)).toBe(false); }
}
