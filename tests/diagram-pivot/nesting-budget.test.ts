import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function readSrc(name: string): string {
  const byUrl = new URL(`../../src/diagram-pivot/${name}`, import.meta.url);
  return existsSync(byUrl) ? readFileSync(byUrl, "utf8") : readFileSync(join(process.cwd(), "src/diagram-pivot", name), "utf8");
}
function counted(text: string): number {
  let inBlock = false; let n = 0;
  for (const raw of text.split("\n")) {
    let s = raw.trim();
    if (inBlock) { if (s.includes("*/")) { inBlock = false; s = s.slice(s.indexOf("*/") + 2).trim(); if (!s) continue; } else continue; }
    if (!s || s.startsWith("//") || s.startsWith("*")) continue;
    if (s.startsWith("/*")) { if (!s.includes("*/", 2)) { inBlock = true; continue; } s = s.slice(s.indexOf("*/") + 2).trim(); if (!s) continue; }
    n += 1;
  }
  return n;
}
describe("nesting file budgets (N3.2)", () => {
  it("keeps project-views.ts within 150 counted lines after extracting occurrence parent resolution", () => {
    const views = readSrc("project-views.ts");
    expect(counted(views)).toBeLessThanOrEqual(150);
    expect(views).toContain('from "./project-occurrence-parent.js"');
    expect(views).not.toContain("function occurrenceParentOf");
  });
  it("keeps project-occurrence-parent.ts within 75 counted lines and owns parent and collapse resolution", () => {
    const parent = readSrc("project-occurrence-parent.ts");
    expect(counted(parent)).toBeLessThanOrEqual(75);
    expect(parent).toContain("export function occurrenceParentOf");
    expect(parent).toContain("export function occurrenceCollapsedOf");
  });
});
