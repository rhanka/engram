import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import {
  chmod, lstat, link, mkdir, mkdtemp, open, readdir, readFile, realpath, rm, stat, writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseDocument } from "yaml";

import { isRecord } from "../sheet-ontology/metamodel-rows.js";
import type { SheetTab } from "../sheet-ontology/types.js";
import { migrateArchiJson, migrateArchiMermaid } from "./archi.js";
import { migrateDeclaration, migrateNativeDiagram, type NativeVersionMappings } from "./native.js";
import { migrateRegistryRows } from "./registry.js";
import { migrateSheetTabs } from "./sheets.js";

const run = promisify(execFile);
const sha256Hex = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const MANIFEST = ".engram-versions-migration.json";
type Options = { readonly check: true; readonly out?: never } | { readonly out: string; readonly check?: false };
export type VersionsMigrationOptions = Options & { readonly mappingFile?: string };

interface Change {
  readonly path: string;
  readonly field: string;
  readonly from: unknown;
  readonly to: unknown;
  readonly action: "convert";
  readonly proof: string;
  readonly inputSha256: string;
  readonly outputSha256: string;
}
interface Entry {
  readonly path: string;
  readonly mode: number;
  readonly content?: Buffer;
}
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) { if (missing(error)) return false; throw error; }
}

async function capture(root: string, relative = ""): Promise<Entry[]> {
  const path = join(root, relative);
  const entry = await lstat(path);
  if (await realpath(path) !== path) throw new Error(`Symbolic link or path escape at ${path}`);
  if (entry.isDirectory()) {
    const entries: Entry[] = [{ path: relative, mode: entry.mode & 0o777 }];
    for (const name of (await readdir(path)).sort()) entries.push(...await capture(root, join(relative, name)));
    return entries;
  }
  if (!entry.isFile() || entry.nlink !== 1) throw new Error(`Expected an independent regular file or directory at ${path}`);
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat();
    if (before.ino !== entry.ino || before.dev !== entry.dev || await realpath(path) !== path) throw new Error(`Source path changed during read at ${path}`);
    const content = await handle.readFile();
    const after = await handle.stat();
    if (before.size !== content.length || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || await realpath(path) !== path)
      throw new Error(`Source changed during read at ${path}`);
    return [{ path: relative, mode: entry.mode & 0o777, content }];
  } finally { await handle.close(); }
}

function parse(text: string) {
  const document = parseDocument(text, { strict: true, uniqueKeys: true });
  if (document.errors.length > 0) throw new Error(document.errors[0]!.message);
  return document.toJS({ maxAliasCount: 0 }) as unknown;
}

function convert(value: unknown, mappings?: NativeVersionMappings) {
  if (Array.isArray(value) && value.length > 0 && value.every(tab => isRecord(tab) && typeof tab.name === "string" && Array.isArray(tab.rows))) {
    return { value: migrateSheetTabs(value as SheetTab[], mappings), field: "/tabs/*/rows", from: "Sheet pins in source", to: "0.2.0 Sheet with current pins", proof: "source and target workbook admission" };
  }
  if (!isRecord(value)) return;
  if (Array.isArray(value.tabs)) {
    const result = convert(value.tabs, mappings);
    if (result) return { ...result, value: { ...value, tabs: result.value } };
  }
  if (Object.hasOwn(value, "signature") || Object.hasOwn(value, "seal")) throw new Error("proof-reissue-required");
  if (Array.isArray(value.rows) && value.rows.some(row => isRecord(row) && Object.hasOwn(row, "pinnedRawBytes")))
    return { value: { ...value, rows: migrateRegistryRows(value.rows) }, field: "/rows/*/templateVersion", from: "1.0.0", to: "0.2.0", proof: "locked row and pinned declaration bytes" };
  if ("documentId" in value && "profileRefs" in value && "entities" in value)
    return { value: migrateNativeDiagram(value, mappings), field: "/schemaVersion", from: value.schemaVersion ?? "missing", to: "0.2.0", proof: "native source and destination schemas and view associations" };
  if (typeof value.id === "string" && (/^(archi|archimate|generic|uml|bpmn)@/.test(value.id) || value.id === "openerp")) {
    const target = migrateDeclaration(value) as Record<string, unknown>;
    return { value: target, field: value.id === "openerp" ? "/version" : "/id", from: value.id === "openerp" ? value.version : value.id,
      to: value.id === "openerp" ? target.version : target.id, proof: "exact governed declaration" };
  }
  if (typeof value.format === "string" && /^engram\.(archi|sheet|diagram|codec|carrier)/.test(value.format))
    throw new Error(`Conversion requires the editable source for ${value.format}`);
  if (typeof value.semanticDocumentId === "string" && "entityOccurrences" in value)
    throw new Error("Supply this view with its semantic document and explicit view selector");
  return;
}

function plan(entries: readonly Entry[], root: string, mappings?: NativeVersionMappings) {
  const changes: Change[] = [];
  const recognized = new Set<string>();
  const byPath = new Map(entries.map(entry => [entry.path || basename(root), entry.content]));
  function read(name: string, files: ReadonlyMap<string, Buffer | undefined> = byPath) {
    const bytes = files.get(name);
    return bytes ? parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) : undefined;
  }
  const output = entries.map(entry => {
    const name = entry.path || basename(root);
    if (name === MANIFEST || !entry.content || !/\.(json|yaml|yml|mmd)$/i.test(name)) return entry;
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(entry.content);
      if (/\.mmd$/i.test(name)) {
        const result = migrateArchiMermaid(text);
        if (result === undefined) return entry;
        recognized.add(name);
        if (result === text) return entry;
        if (migrateArchiMermaid(result) !== result) throw new Error("Converted Mermaid did not reopen");
        const content = Buffer.from(result);
        changes.push({ path: name, field: "@dl format", from: "engram.archi-mermaid/1", to: "engram.archi-mermaid/0.1.0",
          action: "convert", proof: "canonical Mermaid and exact source pins", inputSha256: sha256Hex(entry.content), outputSha256: sha256Hex(content) });
        return { ...entry, content };
      }
      if (/\.json$/i.test(name)) JSON.parse(text);
      const parsed = parse(text), archi = isRecord(parsed) ? migrateArchiJson(parsed, name, read) : undefined;
      const next = archi && isRecord(parsed) ? {
        value: archi, field: "/format", from: parsed.format, to: archi.format, proof: "Archi source shape and exact pins",
      } : convert(parsed, mappings);
      if (!next) return entry;
      recognized.add(name);
      if (JSON.stringify(parsed) === JSON.stringify(next.value)) return entry;
      const content = Buffer.from(JSON.stringify(next.value, null, 2) + "\n");

      const { field, from, to, proof } = next;
      changes.push({ path: name, field, from, to, proof, action: "convert", inputSha256: sha256Hex(entry.content), outputSha256: sha256Hex(content) });
      return { ...entry, content };
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  if (!recognized.size) throw new Error("No supported editable diagram, declaration, workbook or registry copy found");
  const stagedFiles = new Map(output.map(entry => [entry.path || basename(root), entry.content]));
  for (const { path } of changes) {
    if (/\.mmd$/i.test(path)) continue;
    const parsed = read(path, stagedFiles);
    const archi = isRecord(parsed) ? migrateArchiJson(parsed, path, name => read(name, stagedFiles)) : undefined;
    const verified = archi ?? convert(parsed, mappings)?.value;
    if (verified === undefined || JSON.stringify(verified) !== JSON.stringify(parsed))
      throw new Error(`Converted bytes did not reopen without changes at ${path}`);
  }
  return { output, changes };
}

function sameSnapshot(left: readonly Entry[], right: readonly Entry[]): boolean {
  const byPath = new Map(right.map(entry => [entry.path, entry]));
  return left.length === right.length && left.every(entry => {
    const other = byPath.get(entry.path);
    if (!other) return false;
    return entry.path === other.path && entry.mode === other.mode &&
      (entry.content ? other.content?.equals(entry.content) === true : other.content === undefined);
  });
}

async function writeCopy(root: string, entries: readonly Entry[]) {
  for (const { path, mode, content } of entries) {
    const target = join(root, path);
    if (content) {
      await writeFile(target, content, { flag: "wx", mode });
      await chmod(target, mode);
    } else await mkdir(target, { mode: 0o700 });
  }
  for (const { path, mode, content } of [...entries].reverse()) if (!content) await chmod(join(root, path), mode);
}

/** Plan or install a verified copy. The original path is the rollback source. */
export async function migrateVersions(source: string, options: VersionsMigrationOptions) {
  if (Boolean(options.check) === Boolean(options.out)) throw new Error("Choose exactly one of --check or --out <unused-sibling>");
  const input = resolve(source);
  if (await realpath(input) !== input) throw new Error(`Source path traverses a symbolic link: ${input}`);
  const rawMappings = options.mappingFile ? parse(await readFile(options.mappingFile, "utf8")) : undefined;
  if (rawMappings !== undefined && (!isRecord(rawMappings) || Object.keys(rawMappings).some(key => key !== "archimate" && key !== "uml")))
    throw new Error("Mapping file must contain an archimate or uml mapping");
  const mappings = rawMappings as NativeVersionMappings | undefined;
  const snapshot = await capture(input);
  const { output, changes } = plan(snapshot, input, mappings);
  const report = { input, changes };
  if (options.check || changes.length === 0) return report;
  const destination = resolve(options.out);
  const parent = dirname(input);
  if (dirname(destination) !== parent) throw new Error("--out must be an unused sibling of the source");
  if (await exists(destination)) throw new Error(`Output already exists: ${destination}`);
  const folder = snapshot[0]?.content === undefined;
  const manifestDestination = folder ? join(destination, MANIFEST) : destination + "." + MANIFEST;
  if (!folder && await exists(manifestDestination)) throw new Error(`Manifest already exists: ${manifestDestination}`);
  const manifest = JSON.stringify({ format: "engram.versions-migration/0.1.0", ...report, output: destination, rollbackSource: input }, null, 2) + "\n";
  const stage = await mkdtemp(join(parent, ".engram-versions-"));
  const copy = join(stage, "copy"), evidence = join(stage, "manifest");
  let sidecar = false;
  try {
    if (folder && output.some(entry => entry.path === MANIFEST)) throw new Error("Source already contains a migration manifest");
    const staged = folder
      ? [{ ...output[0]!, mode: 0o700 }, ...output.slice(1), { path: MANIFEST, mode: 0o600, content: Buffer.from(manifest) }]
      : output;
    await writeCopy(copy, staged);
    if (!sameSnapshot(staged, await capture(copy))) throw new Error("Staged copy differs from verified output");
    if (!sameSnapshot(snapshot, await capture(input))) throw new Error("Source changed during migration");
    if (folder) {
      await chmod(copy, output[0]!.mode);
      try { await run("mv", ["-T", "--no-clobber", "--", copy, destination]); }
      catch { throw new Error("Atomic directory migration requires mv with -T and --no-clobber support"); }
      if (await exists(copy)) throw new Error(`Output already exists: ${destination}`);
    } else {
      await writeFile(evidence, manifest, { mode: 0o600, flag: "wx" });
      await link(evidence, manifestDestination);
      sidecar = true;
      await link(copy, destination);
    }
    return { ...report, output: destination, manifest: manifestDestination };
  } catch (error) {
    if (sidecar) await rm(manifestDestination);
    throw error;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
