/** Root-level symbol IDs exclude absolute checkout paths. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { extractWithDiagnostics } from "../src/extract.js";

describe("root-level file symbol IDs are bare-stem-prefixed", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "graphify-rootsym-"));
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("symbol nodes in a root-level Python file use bare stem as prefix — no absolute dir", async () => {
    // setup.py at project root with a companion file so root is inferred correctly
    const setupFile = join(dir, "setup.py");
    const mainFile = join(dir, "main.py");
    writeFileSync(setupFile, "def run():\n    pass\nclass Builder:\n    pass\n");
    writeFileSync(mainFile, "def entry(): pass\n");

    const { extraction } = await extractWithDiagnostics([setupFile, mainFile]);

    // File node: "setup" (bare stem, no extension, no absolute dir prefix)
    const fileNodes = extraction.nodes.filter((n) => n.label === "setup.py");
    expect(fileNodes.length).toBeGreaterThanOrEqual(1);
    const fileId = fileNodes[0]!.id;
    expect(fileId).toBe("setup");

    // Symbol nodes: must start with "setup_" (not "<absolute_dir>_setup_")
    const setupSymbols = extraction.nodes.filter(
      (n) => n.source_file?.endsWith("setup.py") && n.id !== fileId,
    );
    for (const node of setupSymbols) {
      // Must NOT embed any absolute path fragment
      expect(node.id).not.toMatch(/\/|\\|^[a-z]:/i);
      // Must start with the bare stem prefix
      expect(node.id, `Symbol ${node.label} (${node.id}) must start with 'setup_'`).toMatch(/^setup_/);
    }
  });
});
