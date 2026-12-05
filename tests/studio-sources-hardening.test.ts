/**
 * Lot E-S — the `/sources/*` response contract. A cited document is CORPUS:
 * served inline from the studio's loopback origin it would run script against a
 * token-bearing server. So: nosniff always, sandbox + attachment on active
 * formats, and a size stat BEFORE the read. Cap = `GRAPH_JSON_MAX_BYTES`.
 */
import { closeSync, mkdirSync, mkdtempSync, openSync, ftruncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { GRAPH_JSON_MAX_BYTES } from "../src/graph-size-guard.js";
import { startOntologyStudioServer } from "../src/ontology-studio.js";
import {
  __resetLiveProvenanceCache,
  serveCitedSourceFile,
  serveStudioSource,
  SOURCE_MAX_BYTES,
  studioSourceRoots,
} from "../src/studio-sources.js";

const tempDirs: string[] = [];
const servers: Server[] = [];
const CSP = "sandbox; default-src 'none'";

/** A project root holding one `corpus/` dir, its state dir, and the roots they yield. */
function makeRoot(): { root: string; stateDir: string; roots: string[] } {
  const root = mkdtempSync(join(tmpdir(), "graphify-sources-hardening-"));
  tempDirs.push(root);
  const stateDir = join(root, ".graphify");
  mkdirSync(join(root, "corpus"), { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(join(stateDir, "profile"), { recursive: true });
  writeFileSync(join(stateDir, "graph.json"), JSON.stringify({ nodes: [], edges: [] }));
  writeFileSync(
    join(stateDir, "profile", "profile-state.json"),
    JSON.stringify({ state_dir: stateDir }),
  );
  return { root, stateDir, roots: studioSourceRoots(stateDir) };
}

/** Create a file of `size` bytes without allocating them (sparse). */
function putSparse(root: string, rel: string, size: number): void {
  const fd = openSync(join(root, rel), "w");
  ftruncateSync(fd, size);
  closeSync(fd);
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  __resetLiveProvenanceCache();
});

describe("Lot E-S — the /sources/* size cap", () => {
  it("reuses the graph-file cap instead of inventing a second one", () => {
    expect(SOURCE_MAX_BYTES).toBe(GRAPH_JSON_MAX_BYTES);
  });

  it("refuses an oversized document with 413 BEFORE reading it", () => {
    const { root, roots } = makeRoot();
    putSparse(root, "corpus/huge.pdf", SOURCE_MAX_BYTES + 1);
    const result = serveCitedSourceFile("corpus/huge.pdf", roots);
    expect(result.status).toBe(413);
    expect(result.contentType).toContain("text/plain");
    // Never a partial read: the body is the refusal message, not file bytes.
    expect(String(result.body)).toContain("huge.pdf");
    expect(result.headers?.["x-content-type-options"]).toBe("nosniff");
  });

  // Sparse files, so the real boundary is pinned without allocating 512 MiB.
  it("serves a document of exactly the cap and refuses cap + 1", () => {
    const { root, roots } = makeRoot();
    putSparse(root, "corpus/at-cap.pdf", SOURCE_MAX_BYTES);
    putSparse(root, "corpus/over-cap.pdf", SOURCE_MAX_BYTES + 1);
    const atCap = serveCitedSourceFile("corpus/at-cap.pdf", roots);
    expect(atCap.status).toBe(200);
    expect(Buffer.byteLength(atCap.body)).toBe(SOURCE_MAX_BYTES);
    expect(serveCitedSourceFile("corpus/over-cap.pdf", roots).status).toBe(413);
  });
});

describe("Lot E-S — nosniff on every /sources/* response", () => {
  it("marks a served document, a miss, and the provenance chain", () => {
    const { root, stateDir, roots } = makeRoot();
    writeFileSync(join(root, "corpus/report.md"), "# body\n");
    const nosniff = { "x-content-type-options": "nosniff" };
    expect(serveCitedSourceFile("corpus/report.md", roots).headers).toEqual(nosniff);
    expect(serveCitedSourceFile("corpus/absent.pdf", roots).headers).toEqual(nosniff);
    // Synthesized, not read from disk: its own return path, its own assertion.
    expect(serveStudioSource("provenance.json", stateDir).headers).toEqual(nosniff);
  });
});

describe("Lot E-S — active content is sandboxed and downloaded", () => {
  it("adds CSP sandbox + attachment to html, htm, xhtml, svg and docx", () => {
    const { root, roots } = makeRoot();
    for (const name of ["a.html", "b.htm", "c.xhtml", "d.svg", "e.docx"]) {
      writeFileSync(join(root, "corpus", name), name.endsWith(".docx") ? "PK\u0003\u0004" : "<p>x</p>");
      const headers = serveCitedSourceFile(`corpus/${name}`, roots).headers ?? {};
      expect(headers["content-security-policy"]).toBe(CSP);
      // Bare filename only: the corpus path must not leak into the header.
      expect(headers["content-disposition"]).toBe(`attachment; filename="${name}"`);
      expect(headers["content-disposition"]).not.toContain("corpus/");
      expect(headers["x-content-type-options"]).toBe("nosniff");
    }
  });

  // Every spelling below normalizes to the same file, so all must be sandboxed.
  it("hardens on the RESOLVED file, not the raw spelling of the path", () => {
    const { root, roots } = makeRoot();
    writeFileSync(join(root, "corpus/x.html"), "<script>document.title='pwned'</script>");
    for (const spelling of ["corpus/x.html/", "corpus/x.html ", "corpus/x.html/.", "corpus//x.html"]) {
      const result = serveCitedSourceFile(spelling, roots);
      expect(result.status).toBe(200);
      expect(result.contentType).toContain("text/html");
      expect(result.headers).toEqual({
        "x-content-type-options": "nosniff",
        "content-security-policy": CSP,
        "content-disposition": 'attachment; filename="x.html"',
      });
    }
  });
});

describe("Lot E-S — the headers reach the wire", () => {
  it("sends nosniff, CSP sandbox and attachment for a served .html over HTTP", async () => {
    const { root, stateDir } = makeRoot();
    writeFileSync(join(root, "corpus/x.html"), "<script>document.title='pwned'</script>");
    const profileStatePath = join(stateDir, "profile", "profile-state.json");
    const started = await startOntologyStudioServer({ profileStatePath, host: "127.0.0.1" });
    servers.push(started.server);
    const res = await fetch(`${started.url}/studio/sources/corpus/x.html`);
    expect(res.status).toBe(200);
    await res.body?.cancel();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="x.html"');
  });
});
