// Corpus source occurrences: the sink host of the closed core (plan/11 P07). Caller materializes exactly the admitted tree; only the primary file is equality-checked (M-d). P07 stages .ts through the pinned typescript grammar; .tsx selects the TSX config whose grammar is not pinned (M-c).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractJs, setCorpusOccurrenceSink, type CorpusCallOccurrence, type ExtractionResult } from "../extract.js";
import { makeNodeId } from "../node-id.js";
import { utf16RangeToUtf8 } from "./spans.js";
export class OccurrenceError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "OccurrenceError"; } }
export interface OccurrenceCacheStore { load(key: string): unknown; save(key: string, value: unknown): void; }
export interface BoundOccurrence { sourceRef: string; callerNid: string; callee: string; startUtf16: number; endUtf16: number; startUtf8: number; endUtf8: number; occurrence: string; targetNid: string; }
export interface FileOccurrences { sourceRef: string; occurrences: BoundOccurrence[]; cacheHit: boolean; grammarSha256: string; sourceSha256: string; extraction: ExtractionResult; }
export interface OccurrenceArgs { repoRoot: string; sourceRef: string; filePath: string; rootDir: string; plannedBytes: Buffer; permittedFiles: string[]; cache?: OccurrenceCacheStore | null; extractor?: (filePath: string, rootDir: string) => Promise<ExtractionResult>; }
const sha256Hex = (data: Buffer): string => createHash("sha256").update(data).digest("hex");
interface PinnedGrammarEntry { sourcePath: string; sha256: string; bytes: number; }
// Installed resolution (P18 grammar ruling): the pin is a package input, so both the manifest and the wasm come from the
// root of the installed package that carries this module, and an incomplete or differing pin is refused. Nothing above
// that root is consulted: a tree that happens to sit over the installed package never supplies the grammar.
const HERE = dirname(fileURLToPath(import.meta.url));
function installedPackageRoot(): string | null {
  let cur = HERE;
  for (;;) {
    try {
      if ((JSON.parse(readFileSync(join(cur, "package.json"), "utf8")) as { name?: string }).name === "@sentropic/engram") return cur;
    } catch { /* no readable manifest at this level */ }
    const parent = dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}
function grammarManifestAt(root: string): PinnedGrammarEntry {
  let raw: Record<string, unknown>;
  try {
    raw = (JSON.parse(readFileSync(join(root, "engram-live/grammar-manifest.json"), "utf8")) as { languages: Record<string, Record<string, unknown>> }).languages["typescript"] as Record<string, unknown>;
  } catch { throw new OccurrenceError("corpus-grammar-mismatch", `no readable grammar manifest under ${root}`); }
  if (raw === null || typeof raw !== "object" || typeof raw["sourcePath"] !== "string" || typeof raw["sha256"] !== "string" || typeof raw["bytes"] !== "number")
    throw new OccurrenceError("corpus-grammar-mismatch", `the grammar manifest under ${root} carries no complete typescript pin`);
  return raw as unknown as PinnedGrammarEntry;
}
function grammarBytesAt(root: string, entry: PinnedGrammarEntry): Buffer {
  const candidates = [
    () => createRequire(join(root, "package.json")).resolve("tree-sitter-typescript/tree-sitter-typescript.wasm"),
    () => join(root, entry.sourcePath),
  ];
  for (const candidate of candidates) {
    try { return readFileSync(candidate()); } catch { /* the next candidate of this package root */ }
  }
  throw new OccurrenceError("corpus-grammar-mismatch", `the pinned typescript grammar is not installed under ${root}: expected sha256:${entry.sha256}, found none`);
}
export function pinnedTypescriptGrammar(repoRoot: string): { sha256: string; bytes: Buffer } {
  // `repoRoot` is the last resort only when this module runs with no installed package above it (an unpacked build).
  const root = installedPackageRoot() ?? resolve(repoRoot);
  const entry = grammarManifestAt(root);
  const bytes = grammarBytesAt(root, entry);
  const found = sha256Hex(bytes);
  if (bytes.length !== entry.bytes || found !== entry.sha256) throw new OccurrenceError("corpus-grammar-mismatch", `installed typescript grammar differs from the pinned manifest entry of ${root}: expected sha256:${entry.sha256}, found sha256:${found}`);
  return { sha256: entry.sha256, bytes };
}
function fileStemFor(filePath: string, rootDir: string): string {
  const stem = basename(filePath, extname(filePath));
  return resolve(dirname(resolve(filePath))) === resolve(rootDir) ? stem : `${basename(dirname(resolve(filePath)))}.${stem}`;
}
function namedImportSpecifiers(text: string, local: string): Array<{ imported: string; spec: string }> {
  const out: Array<{ imported: string; spec: string }> = [];
  for (const hit of text.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) for (const part of (hit[1] as string).split(",")) { const bits = part.trim().split(/\s+as\s+/); const imp = (bits[0] as string).trim(); if (((bits[1] ?? bits[0]) as string).trim() === local && imp !== "") out.push({ imported: imp, spec: hit[2] as string }); }
  return out;
}
function exportsName(text: string, name: string): boolean {
  if (new RegExp(`export\\s+(?:async\\s+)?(?:function\\s+${name}\\b|(?:const|let|var|class|type|interface)\\s+${name}\\b)`).test(text)) return true;
  for (const hit of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) for (const part of (hit[1] as string).split(",")) if ((part.trim().split(/\s+as\s+/).pop() as string).trim() === name) return true;
  return false;
}
function importedTarget(filePath: string, rootDir: string, local: string, permittedFiles: string[], readText: (p: string) => string): string {
  const permitted = new Set(permittedFiles.map((p) => resolve(p))); const hostText = readText(filePath); const candToImported = new Map<string, string>();
  for (const { imported, spec } of namedImportSpecifiers(hostText, local)) {
    if (!spec.startsWith(".")) continue; const base = resolve(dirname(filePath), spec); const bases = [base];
    if (base.endsWith(".js")) { const s = base.slice(0, -3); bases.push(s, `${s}.ts`, `${s}.tsx`); }
    for (const b of bases) for (const cand of [b, `${b}.ts`, `${b}.tsx`, `${b}.mts`, `${b}.cts`, `${b}.js`]) { const r = resolve(cand); if (permitted.has(r) && !candToImported.has(r)) candToImported.set(r, imported); }
  }
  const exporting = [...candToImported].filter(([p, imp]) => { try { return exportsName(readText(p), imp); } catch { return false; } });
  if (exporting.length > 1) throw new OccurrenceError("corpus-binding-ambiguous", `${local} of ${filePath} has two candidate exports`);
  if (exporting.length === 1) return makeNodeId(fileStemFor(exporting[0]![0] as string, rootDir), exporting[0]![1] as string);
  if (candToImported.size > 0) throw new OccurrenceError("corpus-binding-unresolved", `${local} of ${filePath} is exported by no candidate`);
  throw new OccurrenceError("corpus-binding-outside-tree", `${local} of ${filePath} resolves outside the permitted tree`);
}
interface StoredEntry { version: 1; grammarSha256: string; sourceSha256: string; treeDigest: string; stemBasis: string; occurrences: BoundOccurrence[]; extraction: ExtractionResult; }
function storedEntry(value: unknown): StoredEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>; const x = v["extraction"] as Record<string, unknown> | undefined;
  if (v["version"] !== 1 || typeof v["grammarSha256"] !== "string" || typeof v["sourceSha256"] !== "string" || typeof v["treeDigest"] !== "string" || typeof v["stemBasis"] !== "string" || !Array.isArray(v["occurrences"]) || typeof x !== "object" || x === null || !Array.isArray(x["nodes"]) || !Array.isArray(x["edges"])) return null;
  return v as unknown as StoredEntry;
}
function bindOne(args: OccurrenceArgs, extraction: ExtractionResult, labels: Map<string, string>, occ: CorpusCallOccurrence): BoundOccurrence | null {
  const hits = extraction.edges.filter((e) => e.relation === "calls" && e.source === occ.callerNid && (labels.get(e.target) ?? "").replace(/\(\)$/, "") === occ.calleeName);
  if (hits.length > 1) throw new OccurrenceError("corpus-binding-ambiguous", `${occ.calleeName} of ${occ.sourceFile} has two resolved targets`);
  if (hits.length === 1) { const t = (hits[0] as { target: string }).target; const r = utf16RangeToUtf8(args.plannedBytes, occ.calleeStartUtf16, occ.calleeEndUtf16); return { sourceRef: args.sourceRef, callerNid: occ.callerNid, callee: occ.calleeName, startUtf16: occ.calleeStartUtf16, endUtf16: occ.calleeEndUtf16, startUtf8: r.startUtf8, endUtf8: r.endUtf8, occurrence: `calls@${r.startUtf8}-${r.endUtf8}`, targetNid: t }; }
  let specs: Array<{ imported: string; spec: string }> = [];
  try { specs = namedImportSpecifiers(readFileSync(occ.sourceFile, "utf8"), occ.calleeName); } catch { specs = []; }
  if (specs.length === 0) {
    if (occ.calleeName !== "" && makeNodeId(fileStemFor(occ.sourceFile, args.rootDir), occ.calleeName) === occ.callerNid) { const r = utf16RangeToUtf8(args.plannedBytes, occ.calleeStartUtf16, occ.calleeEndUtf16); return { sourceRef: args.sourceRef, callerNid: occ.callerNid, callee: occ.calleeName, startUtf16: occ.calleeStartUtf16, endUtf16: occ.calleeEndUtf16, startUtf8: r.startUtf8, endUtf8: r.endUtf8, occurrence: `calls@${r.startUtf8}-${r.endUtf8}`, targetNid: occ.callerNid }; }
    return null;
  }
  const targetNid = importedTarget(occ.sourceFile, args.rootDir, occ.calleeName, args.permittedFiles, (p) => readFileSync(p, "utf8"));
  const range = utf16RangeToUtf8(args.plannedBytes, occ.calleeStartUtf16, occ.calleeEndUtf16);
  return { sourceRef: args.sourceRef, callerNid: occ.callerNid, callee: occ.calleeName, startUtf16: occ.calleeStartUtf16, endUtf16: occ.calleeEndUtf16, startUtf8: range.startUtf8, endUtf8: range.endUtf8, occurrence: `calls@${range.startUtf8}-${range.endUtf8}`, targetNid };
}
const treeDigestFor = (permittedFiles: string[]): string => sha256Hex(Buffer.from([...new Set(permittedFiles.map((p) => resolve(p)))].sort().join("\n")));
const copyOccurrences = (list: BoundOccurrence[]): BoundOccurrence[] => list.map((o) => ({ ...o }));
const copyExtraction = (e: ExtractionResult): ExtractionResult => ({ ...e, nodes: e.nodes.map((n) => ({ ...n })), edges: e.edges.map((x) => ({ ...x })) });
export async function extractFileOccurrences(args: OccurrenceArgs): Promise<FileOccurrences> {
  try { new TextDecoder("utf-8", { fatal: true }).decode(args.plannedBytes); } catch { throw new OccurrenceError("corpus-source-not-utf8", `${args.sourceRef} bytes are not valid UTF-8`); }
  const grammar = pinnedTypescriptGrammar(args.repoRoot); const sourceSha256 = sha256Hex(args.plannedBytes); const treeDigest = treeDigestFor(args.permittedFiles); const stemBasis = resolve(args.rootDir);
  const hit = storedEntry(args.cache?.load(args.sourceRef) ?? null);
  if (hit !== null && hit.grammarSha256 === grammar.sha256 && hit.sourceSha256 === sourceSha256 && hit.treeDigest === treeDigest && hit.stemBasis === stemBasis) return { sourceRef: args.sourceRef, occurrences: copyOccurrences(hit.occurrences), cacheHit: true, grammarSha256: grammar.sha256, sourceSha256, extraction: copyExtraction(hit.extraction) };
  let onDisk: Buffer; try { onDisk = readFileSync(args.filePath); } catch { throw new OccurrenceError("corpus-source-missing", `${args.sourceRef} is not materialized at ${args.filePath}`); }
  if (!onDisk.equals(args.plannedBytes)) throw new OccurrenceError("corpus-source-changed", `${args.sourceRef} on-disk bytes differ from the admitted bytes`);
  const seen: CorpusCallOccurrence[] = []; const prev = setCorpusOccurrenceSink({ onCallOccurrence: (o) => { seen.push(o); } });
  if (prev !== null) { setCorpusOccurrenceSink(prev); throw new OccurrenceError("corpus-sink-busy", `${args.sourceRef} extraction overlaps another sink capture`); }
  let extraction: ExtractionResult; try { extraction = await (args.extractor ?? extractJs)(args.filePath, args.rootDir); } finally { setCorpusOccurrenceSink(prev); }
  const labels = new Map(extraction.nodes.map((n) => [n.id, n.label] as const));
  const occurrences = seen.map((o) => bindOne(args, extraction, labels, o)).filter((o): o is BoundOccurrence => o !== null);
  args.cache?.save(args.sourceRef, { version: 1, grammarSha256: grammar.sha256, sourceSha256, treeDigest, stemBasis, occurrences: copyOccurrences(occurrences), extraction: copyExtraction(extraction) });
  return { sourceRef: args.sourceRef, occurrences, cacheHit: false, grammarSha256: grammar.sha256, sourceSha256, extraction };
}
