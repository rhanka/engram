import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat, mkdir, open, readdir, readFile, realpath, rm,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseDocument } from "yaml";

import { isRecord } from "../sheet-ontology/metamodel-rows.js";
import type { SheetTab } from "../sheet-ontology/types.js";
import { migrateArchiJson, migrateArchiMermaid } from "./archi.js";
import { migrateDeclaration, migrateNativeDiagram, migrateOpenerpMapping, type NativeVersionMappings } from "./native.js";
import { migrateRegistryRows } from "./registry.js";
import { migrateSheetTabs } from "./sheets.js";

const sha256Hex = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const MANIFEST = ".engram-versions-migration.json";
const MANIFEST_FORMAT = "engram.versions-migration/0.1.0";
const PENDING = ".engram-versions-incomplete";
export type VersionsMigrationOptions = { readonly check?: boolean; readonly out?: string; readonly mappingFile?: string };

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
type Conversion = Pick<Change, "field" | "from" | "to" | "proof"> & { readonly value: unknown };

interface Entry {
  readonly path: string;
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
  if (entry.isSymbolicLink() || await realpath(path) !== path) throw new Error(`Symbolic link or path escape at ${path}`);
  if (entry.isDirectory()) {
    const entries: Entry[] = [{ path: relative }];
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
    return [{ path: relative, content }];
  } finally { await handle.close(); }
}

function parse(text: string) {
  const document = parseDocument(text, { strict: true, uniqueKeys: true });
  if (document.errors.length > 0) throw new Error(document.errors[0]!.message);
  return document.toJS({ maxAliasCount: 0 }) as unknown;
}

function refuseProof(value: unknown) {
  if (Array.isArray(value)) {
    for (const item of value) refuseProof(item);
  } else if (isRecord(value)) {
    if (["signature", "signatures", "seal"].some(key => Object.hasOwn(value, key)))
      throw new Error("proof-reissue-required");
    for (const child of Object.values(value)) refuseProof(child);
  }
}

async function convert(value: unknown, mappings?: NativeVersionMappings): Promise<Conversion | undefined> {
  if (Array.isArray(value) && value.length > 0 && value.every(tab => isRecord(tab) && typeof tab.name === "string" && Array.isArray(tab.rows))) {
    return { value: migrateSheetTabs(value as SheetTab[], mappings), field: "/tabs/*/rows", from: "Sheet pins in source", to: "0.2.0 Sheet with current pins", proof: "source and target workbook admission" };
  }
  if (!isRecord(value)) return undefined;
  if (Array.isArray(value.tabs)) {
    const result = await convert(value.tabs, mappings);
    if (result) return { ...result, value: { ...value, tabs: result.value } };
  }
  if (Array.isArray(value.rows) && value.rows.some(row => isRecord(row) && Object.hasOwn(row, "pinnedRawBytes")))
    return { value: { ...value, rows: await migrateRegistryRows(value.rows) }, field: "/rows/*/templateVersion", from: "1.0.0", to: "0.2.0", proof: "locked row and pinned declaration bytes" };
  if ("documentId" in value && "profileRefs" in value && "entities" in value)
    return { value: migrateNativeDiagram(value, mappings), field: "/schemaVersion", from: value.schemaVersion ?? "missing", to: "0.2.0", proof: "native source and destination schemas and view associations" };
  if (typeof value.mappingId === "string" && value.mappingId.startsWith("openerp-"))
    return { value: migrateOpenerpMapping(value), field: "/version", from: value.version, to: "0.1.0", proof: "exact governed OpenERP mapping" };
  if (typeof value.id === "string" && (/^(archi|archimate|generic|uml|bpmn)@/.test(value.id) || value.id === "openerp")) {
    const target = migrateDeclaration(value) as Record<string, unknown>;
    return { value: target, field: value.id === "openerp" ? "/version" : "/id", from: value.id === "openerp" ? value.version : value.id,
      to: value.id === "openerp" ? target.version : target.id, proof: "exact governed declaration" };
  }
  if (typeof value.format === "string" && /^engram\.(archi|sheet|diagram|codec|carrier)/.test(value.format))
    throw new Error(`Conversion requires the editable source for ${value.format}`);
  if (typeof value.semanticDocumentId === "string" && "entityOccurrences" in value)
    throw new Error("Supply this view with its semantic document and explicit view selector");
  const markers = ["schemaVersion", "mappingId", "profileRefs", "metamodel", "metamodelVersion", "rows", "tabs", "documentId"];
  const marker = markers.find(key => Object.hasOwn(value, key));
  if (marker || [value.format, value.schema].some(claim => typeof claim === "string" && /^engram[.:]/.test(claim))
      || (typeof value.id === "string" && /^(engram:|erd-ie@|openerp[-@])/.test(value.id))
      || (isRecord(value.document) && isRecord(value.view)))
    throw new Error(`Unsupported Engram input (${marker ?? value.format ?? value.schema ?? value.id ?? "document and view"})`);
  return undefined;
}

async function plan(entries: readonly Entry[], root: string, check: boolean, mappings?: NativeVersionMappings) {
  const changes: Change[] = [];
  const recognized = new Set<string>();
  const archiViews = new Set<string>(), referenced = new Set<string>();
  let sourceManifest: string | undefined;
  const byPath = new Map(entries.map(entry => [entry.path || basename(root), entry.content]));
  function read(name: string, files: ReadonlyMap<string, Buffer | undefined> = byPath) {
    const bytes = files.get(name);
    return bytes ? parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) : undefined;
  }
  async function convertEntry(entry: Entry): Promise<Entry> {
    const name = entry.path || basename(root);
    if (name.endsWith(PENDING)) throw new Error(`Incomplete migration beside ${name}; use its original source`);
    if (!entry.content) return entry;
    if (entry.content.subarray(0, 16).toString() === "SQLite format 3\0" || /\.(sqlite3?|db)(?:-(?:wal|shm))?$/i.test(name))
      throw new Error(`${name}: live SQLite store; export a JSON registry copy with your storage adapter first`);
    if (!/\.(json|yaml|yml|mmd)$/i.test(name)) return entry;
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
      const parsed = parse(text);
      refuseProof(parsed);
      if (entry.path && name.endsWith(MANIFEST) && isRecord(parsed) && parsed.format === MANIFEST_FORMAT) {
        sourceManifest ??= name;
        return entry;
      }
      if (isRecord(parsed) && /^engram\.archi-view\//.test(String(parsed.format))) archiViews.add(name);
      const archi = isRecord(parsed) ? migrateArchiJson(parsed, name, read, referenced) : undefined;
      const next = archi && isRecord(parsed) ? {
        value: archi, field: "/format", from: parsed.format, to: archi.format, proof: "Archi source shape and exact pins",
      } : await convert(parsed, mappings);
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
  }
  const output: Entry[] = [];
  for (const entry of entries) output.push(await convertEntry(entry));
  for (const view of archiViews) {
    if (!referenced.has(view)) throw new Error(`${view}: Archi view requires its verified manifest`);
  }
  if (sourceManifest && !check)
    throw new Error(`${sourceManifest}: Source contains a migration manifest. Use --check here or run --out on the original source`);
  if (!recognized.size) throw new Error("No supported editable diagram, declaration, workbook or registry copy found");
  const stagedFiles = new Map(output.map(entry => [entry.path || basename(root), entry.content]));
  for (const { path } of changes) {
    if (/\.mmd$/i.test(path)) continue;
    const parsed = read(path, stagedFiles);
    const archi = isRecord(parsed) ? migrateArchiJson(parsed, path, name => read(name, stagedFiles)) : undefined;
    const verified = archi ?? (await convert(parsed, mappings))?.value;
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
    return (entry.content ? other.content?.equals(entry.content) === true : other.content === undefined);
  });
}

async function writeExclusive(path: string, content: Buffer | string, reserved?: () => void) {
  const handle = await open(path, "wx", 0o600);
  try {
    reserved?.();
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function manifestPath(path: string, folder: boolean) {
  return folder ? join(path, MANIFEST) : path + MANIFEST;
}

async function checkComplete(input: string, folder: boolean) {
  for (let path = input; ; path = dirname(path)) {
    if (await exists(path + PENDING)) {
      const complete = await readFile(manifestPath(path, folder || path !== input), "utf8").then(text => {
        try {
          const manifest: unknown = JSON.parse(text);
          return isRecord(manifest) && manifest.format === MANIFEST_FORMAT
            && manifest.output === path && Array.isArray(manifest.changes);
        } catch { return false; }
      }, error => {
        if (missing(error)) return false;
        throw error;
      });
      if (!complete) throw new Error(`Incomplete migration at ${path}. Use the original source and a fresh destination`);
    }
    if (path === dirname(path)) return;
  }
}

/** Plan or install a verified copy. The original path is the rollback source. */
export async function migrateVersions(source: string, options: VersionsMigrationOptions) {
  if ((options.check === true) === (options.out !== undefined) || options.out === "") throw new Error("Choose exactly one of --check or --out <unused-sibling>");
  if (/^postgres(?:ql)?:/i.test(source))
    throw new Error("Live PostgreSQL store; export a JSON registry copy with your storage adapter first");
  const sourcePath = resolve(source);
  const entry = await lstat(sourcePath);
  if (entry.isSymbolicLink()) throw new Error(`Symbolic link at source: ${sourcePath}`);
  const input = await realpath(sourcePath), folder = entry.isDirectory();
  await checkComplete(input, folder);
  const rawMappings = options.mappingFile ? parse(await readFile(options.mappingFile, "utf8")) : undefined;
  if (rawMappings !== undefined && (!isRecord(rawMappings) || Object.keys(rawMappings).some(key => key !== "archimate" && key !== "uml")))
    throw new Error("Mapping file must contain an archimate or uml mapping");
  const snapshot = await capture(input);
  const { output, changes } = await plan(snapshot, input, options.check === true, rawMappings as NativeVersionMappings | undefined);
  const report = { input, changes };
  if (options.check) return report;
  const requested = resolve(options.out!), parent = await realpath(dirname(requested));
  if (parent !== dirname(input)) throw new Error("--out must be an unused sibling of the source");
  const destination = join(parent, basename(requested)), evidence = manifestPath(destination, folder);
  const pending = destination + PENDING;
  for (const path of new Set([destination, pending, ...(folder ? [] : [evidence])])) {
    if (await exists(path)) throw new Error(`Output already exists: ${path}`);
  }
  if (!changes.length) return { ...report, copyWritten: false };
  if (output.some(entry => entry.path === MANIFEST)) throw new Error(`Source uses the reserved filename ${MANIFEST}. Move it before running --out`);
  const manifest = JSON.stringify({ format: MANIFEST_FORMAT, ...report, output: destination, rollbackSource: input }, null, 2) + "\n";
  let reserved = false, marked = false, evidenceReserved = false;
  try {
    await writeExclusive(pending, "", () => { marked = true; });
    if (folder) {
      await mkdir(destination, { mode: 0o700 });
      reserved = true;
      for (const { path, content } of output.slice(1)) {
        const target = join(destination, path);
        if (content) await writeExclusive(target, content);
        else await mkdir(target, { mode: 0o700 });
      }
    } else {
      await writeExclusive(destination, output[0]!.content!, () => { reserved = true; });
    }
    if (!sameSnapshot(output, await capture(destination))) throw new Error("Destination differs from verified output");
    if (!sameSnapshot(snapshot, await capture(input)) || await realpath(sourcePath) !== input)
      throw new Error("Source changed during migration");
    await writeExclusive(evidence, manifest, () => { evidenceReserved = true; });
    await rm(pending);
    return { ...report, output: destination, manifest: evidence };
  } catch (error) {
    if (evidenceReserved && !folder) await rm(evidence, { force: true }).catch(() => {});
    if (reserved) await rm(destination, { recursive: folder, force: true }).catch(() => {});
    if (marked && (!reserved || !await exists(destination).catch(() => true))) await rm(pending, { force: true }).catch(() => {});
    throw error;
  }
}
