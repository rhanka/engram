// C08 follow-up (GraphLM ruling §10): the paired handoff extracts with the plan's grammar pins only.
// Its halves are minted by the P07 occurrence extractor, whose pin resolver is bound to the installed
// package that carries it. A tampered grammar, or a missing one under a tree that also holds a valid
// pin, is refused with BOTH digests: expected and found. Nothing is resolved on the pin's behalf.
// The resolver is exercised from a copy placed inside the package root under test, so no installed tree
// is touched (cf. tests/corpus/handoff.test.ts, whose case needs a built dist; this one does not).
// Scratch roots live under the worktree .tmp/.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANIFEST = JSON.parse(readFileSync(join(REPO, "engram-live/grammar-manifest.json"), "utf8")) as {
  languages: Record<string, { sourcePath: string; sha256: string; bytes: number }>;
};
const PIN = MANIFEST.languages["typescript"] as { sourcePath: string; sha256: string; bytes: number };
const WASM = join(REPO, "node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm");
const ENTRY_TS = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/entry.ts"));
const ROUTE_TS = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/route.ts"));
const shaHex = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

const scratch: string[] = [];
afterEach(() => { while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true }); });
function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c08-pin-"));
  scratch.push(dir);
  return dir;
}

/** The pin resolver re-homed: the installed package root it is bound to is the one it is written into. */
function rehomeResolver(pkg: string): string {
  const dist = join(pkg, "dist"), from = join(REPO, "src/corpus");
  const source = readFileSync(join(from, "occurrences.ts"), "utf8").replace(
    /(\bfrom\s+|\bimport\s*)(["'])(\.\.?\/[^"']+)\2/g,
    (_match, lead: string, quote: string, spec: string) =>
      `${lead}${quote}${relative(dist, resolve(from, spec).replace(/\.js$/, ".ts")).split(sep).join("/")}${quote}`,
  );
  mkdirSync(dist, { recursive: true });
  const path = join(dist, "pin-resolver.ts");
  writeFileSync(path, source);
  return path;
}

interface FakePin { pkg: string; resolver: string; ancestorSha256: string }
/**
 * A package root whose own typescript grammar is tampered, missing, or the pinned bytes. A complete and
 * valid pin always sits in the tree above it: only a resolver bound to this root refuses rather than using
 * that tree. A missing grammar is modelled as an installed dependency that exposes no grammar file, which
 * is what stops Node from resolving one of the copies above this root.
 */
function installedPin(options: { tampered?: boolean; missing?: boolean } = {}): FakePin {
  const root = join(workdir(), "fake-installed"), pkg = join(root, "node_modules/@sentropic/engram");
  mkdirSync(join(pkg, "engram-live"), { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@sentropic/engram", version: "0.0.0-c08-pin" }));
  writeFileSync(join(pkg, "engram-live/grammar-manifest.json"), JSON.stringify({ languages: { typescript: PIN } }));
  const dependency = join(pkg, "node_modules/tree-sitter-typescript");
  mkdirSync(dependency, { recursive: true });
  if (options.missing === true) {
    writeFileSync(join(dependency, "package.json"), JSON.stringify({
      name: "tree-sitter-typescript", version: "0.23.2", exports: { "./tree-sitter-typescript.wasm": "./tree-sitter-typescript.wasm" },
    }));
  } else {
    writeFileSync(join(dependency, "package.json"), JSON.stringify({ name: "tree-sitter-typescript", version: "0.23.2" }));
    copyFileSync(WASM, join(dependency, "tree-sitter-typescript.wasm"));
    if (options.tampered === true) {
      // Same length, one flipped byte: only the digest comparison can refuse these bytes.
      const bytes = readFileSync(join(dependency, "tree-sitter-typescript.wasm"));
      bytes[100] = (bytes[100] as number) ^ 0xff;
      writeFileSync(join(dependency, "tree-sitter-typescript.wasm"), bytes);
    }
  }
  const ancestorWasm = Buffer.from("\0asm\x01\0\0\0c08-ancestor-grammar"), ancestor = join(root, "node_modules/tree-sitter-typescript");
  mkdirSync(ancestor, { recursive: true });
  writeFileSync(join(ancestor, "package.json"), JSON.stringify({ name: "tree-sitter-typescript", version: "0.23.2" }));
  writeFileSync(join(ancestor, "tree-sitter-typescript.wasm"), ancestorWasm);
  mkdirSync(join(root, "engram-live"), { recursive: true });
  writeFileSync(join(root, "engram-live/grammar-manifest.json"), JSON.stringify({ languages: { typescript: {
    ...PIN, sourcePath: "node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm",
    sha256: shaHex(ancestorWasm), bytes: ancestorWasm.length,
  } } }));
  return { pkg, resolver: rehomeResolver(pkg), ancestorSha256: shaHex(ancestorWasm) };
}

interface PinnedModule {
  pinnedTypescriptGrammar: (repoRoot: string) => { sha256: string; bytes: Buffer };
  extractFileOccurrences: (args: Record<string, unknown>) => Promise<{ grammarSha256: string; occurrences: { targetNid: string }[] }>;
}
const load = async (path: string): Promise<PinnedModule> => (await import(path)) as PinnedModule;

/** A half of the pair: the P07 extraction that mints entry --calls--> dispatch for one side. */
function extractHalf(pinned: PinnedModule, pkg: string): Promise<{ grammarSha256: string; occurrences: { targetNid: string }[] }> {
  const dir = workdir(), rootDir = join(dir, "src");
  mkdirSync(rootDir, { recursive: true });
  const entry = join(rootDir, "entry.ts"), route = join(rootDir, "route.ts");
  writeFileSync(entry, ENTRY_TS);
  writeFileSync(route, ROUTE_TS);
  return pinned.extractFileOccurrences({
    repoRoot: pkg, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir,
    plannedBytes: ENTRY_TS, permittedFiles: [entry, route],
  });
}

const caught = async (action: () => unknown): Promise<unknown> => { try { return await action(); } catch (error) { return error; } };
/** The refusal is judged by its name and code: a re-homed module carries its own error class identity. */
function expectRefusal(error: unknown): string {
  expect(error).toMatchObject({ name: "OccurrenceError", code: "corpus-grammar-mismatch" });
  return (error as Error).message;
}

describe("C08 grammar pin", () => {
  it("the resolver bound to an installed package pins that package's own grammar bytes and mints its half", async () => {
    const pin = installedPin(), pinned = await load(pin.resolver);
    const grammar = pinned.pinnedTypescriptGrammar(pin.pkg);
    expect(grammar.sha256).toBe(PIN.sha256);
    expect(grammar.bytes.length).toBe(PIN.bytes);
    const half = await extractHalf(pinned, pin.pkg);
    expect(half.grammarSha256).toBe(PIN.sha256);
    expect(half.occurrences[0]?.targetNid).toBe("route_dispatch");
  });

  it("a tampered grammar refuses the half with the expected AND the found digest", async () => {
    const pin = installedPin({ tampered: true }), pinned = await load(pin.resolver);
    const found = shaHex(readFileSync(join(pin.pkg, PIN.sourcePath)));
    expect(found).not.toBe(PIN.sha256);
    const message = expectRefusal(await caught(() => pinned.pinnedTypescriptGrammar(pin.pkg)));
    expect(message).toContain(`expected sha256:${PIN.sha256}`);
    expect(message).toContain(`found sha256:${found}`);
    const half = expectRefusal(await caught(() => extractHalf(pinned, pin.pkg)));
    expect(half).toContain(`expected sha256:${PIN.sha256}`);
    expect(half).toContain(`found sha256:${found}`);
  });

  it("a missing grammar refuses instead of resolving the valid pin above it: found none", async () => {
    const pin = installedPin({ missing: true }), pinned = await load(pin.resolver);
    const message = expectRefusal(await caught(() => pinned.pinnedTypescriptGrammar(pin.pkg)));
    expect(message).toContain(`expected sha256:${PIN.sha256}`);
    expect(message).toContain("found none");
    expect(message).not.toContain(pin.ancestorSha256);
    const half = expectRefusal(await caught(() => extractHalf(pinned, pin.pkg)));
    expect(half).toContain(`expected sha256:${PIN.sha256}`);
    expect(half).toContain("found none");
    expect(half).not.toContain(pin.ancestorSha256);
  });
});
