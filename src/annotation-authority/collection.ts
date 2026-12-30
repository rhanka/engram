import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, readSync,
  realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { resolveConvertedOrigin } from "../converted-provenance.js";
import { normalizeSourceFilePath } from "../graph.js";
import { loadOntologyProfile, parseOntologyProfile } from "../ontology-profile.js";
import { discoverProjectConfig, loadProjectConfig, parseProjectConfig } from "../project-config.js";
import type { Extraction } from "../types.js";
import type { ClaimDocument } from "./claims.js";
import { withAnnotationJournalLock } from "./journal.js";

export const CLAIM_DOCUMENTS_FILE = "annotation-claims.json";
export function authorityProjectRoot(configPath: string): string {
  const folder = dirname(resolve(configPath));
  return basename(folder) === ".engram" ? dirname(folder) : folder;
}
type Fragment = Pick<Extraction, "nodes" | "edges" | "mentions">;
type CapturedDocument = Omit<ClaimDocument, keyof Fragment> & Fragment;
type UpdateOptions = {
  root?: string; deleted?: readonly string[]; inspected?: readonly string[];
  metadata?: Readonly<Record<string, { docSha?: string; original?: string }>>;
  inventory?: readonly string[];
  preserveCurrent?: boolean;
};

function documentPath(root: string, file: string): string | undefined {
  const path = resolve(root, file);
  const outside = relative(root, path);
  return outside === ".." || outside.startsWith(`..${sep}`) || isAbsolute(outside) ? undefined : path;
}

function checksum(root: string, file: string): string | undefined {
  try {
    const path = documentPath(realpathSync(root), realpathSync(resolve(root, file)));
    if (!path) return undefined;
    const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (!fstatSync(fd).isFile()) return undefined;
      const hash = createHash("sha256");
      const buffer = Buffer.allocUnsafe(64 * 1024);
      for (let n = readSync(fd, buffer); n > 0; n = readSync(fd, buffer)) hash.update(buffer.subarray(0, n));
      return hash.digest("hex");
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (["ENOENT", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) return undefined;
    throw error;
  }
}

export function updateClaimDocuments(previous: readonly ClaimDocument[],
  fragments: readonly Fragment[], options: UpdateOptions = {}): ClaimDocument[] {
  const path = (value: string) => normalizeSourceFilePath(value, options.root) ?? value;
  const fresh = new Map<string, CapturedDocument>();
  const document = (file: string): CapturedDocument => {
    const existing = fresh.get(file);
    if (existing) return existing;
    const target = options.root ? documentPath(options.root, file) : undefined;
    const original = target ? resolveConvertedOrigin(target)?.original : undefined;
    const created: CapturedDocument = { file, nodes: [], edges: [], ...(original ? { original: path(original) } : {}),
      ...options.metadata?.[file] };
    fresh.set(file, created);
    return created;
  };
  for (const fragment of fragments) {
    const nodeSources = new Map<string, string>();
    for (const node of fragment.nodes) {
      if (node.source_file) {
        const file = path(node.source_file);
        nodeSources.set(node.id, file);
        document(file).nodes.push(node);
      }
    }
    for (const edge of fragment.edges) {
      if (edge.source_file) document(path(edge.source_file)).edges.push(edge);
    }
    for (const mention of fragment.mentions ?? []) {
      const file = typeof mention.source_file === "string" ? path(mention.source_file) : nodeSources.get(mention.node_id ?? "");
      if (file) (document(file).mentions ??= []).push(mention);
    }
  }
  for (const file of options.inspected ?? []) document(path(file));
  const deleted = new Set((options.deleted ?? []).map(path));
  const inventory = options.inventory && new Set(options.inventory.map(path));
  for (const doc of fresh.values()) {
    const digest = doc.docSha ?? [...doc.nodes, ...doc.edges].flatMap(item => item.citations ?? [])
      .find(citation => citation.docSha && path(citation.source_file) === doc.file)?.docSha
      ?? (options.root ? checksum(options.root, doc.original ?? doc.file) : undefined);
    if (digest) doc.docSha = digest;
  }
  const previousByFile = new Map(previous.map(doc => [doc.file, doc]));
  return [
    ...previous.filter(doc => !fresh.has(doc.file) && !deleted.has(doc.file) && (!inventory || inventory.has(doc.file))),
    ...[...fresh.values()].filter(doc => !deleted.has(doc.file)).map(doc => {
      const prior = previousByFile.get(doc.file);
      return options.preserveCurrent && doc.docSha && prior?.docSha === doc.docSha ? prior : doc;
    }),
  ].sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
}

export function readClaimDocuments(stateDir: string): ClaimDocument[] {
  const path = join(stateDir, CLAIM_DOCUMENTS_FILE);
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(data) || data.some(doc => !doc || typeof doc.file !== "string"
      || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges))) {
      throw new Error(`Invalid claim documents in ${path}`);
    }
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function writeClaimDocuments(stateDir: string, fragments: readonly Fragment[], options: UpdateOptions): void {
  const path = join(stateDir, CLAIM_DOCUMENTS_FILE);
  withAnnotationJournalLock(path, () => {
    const pending = `${path}.${randomUUID()}.pending`;
    try {
      const documents = updateClaimDocuments(readClaimDocuments(stateDir), fragments, options);
      writeFileSync(pending, JSON.stringify(documents), { flag: "wx" });
      renameSync(pending, path);
    } finally {
      rmSync(pending, { force: true });
    }
  });
}

export function projectAnnotationAuthority(root: string) {
  const { path } = discoverProjectConfig(root);
  if (!path) return undefined;
  try {
    const authoredConfig = parseProjectConfig(readFileSync(path, "utf8"), path);
    if (typeof authoredConfig.profile?.path !== "string") return undefined;
    const profilePath = resolve(dirname(path), authoredConfig.profile.path);
    const authored = parseOntologyProfile(readFileSync(profilePath, "utf8"), profilePath);
    if (!Object.hasOwn(authored, "annotation_authority")) return undefined;
  } catch {
    // Legacy commands can run with no loadable ontology configuration.
    return undefined;
  }
  const config = loadProjectConfig(path);
  const profile = loadOntologyProfile(config.profile.resolvedPath, { projectConfig: config });
  if (profile.annotation_authority === undefined) return undefined;
  return {
    profile, declaration: profile.annotation_authority, registrySources: config.inputs.registrySources,
    stateDir: config.outputs.state_dir,
  };
}

export function captureAnnotationDocuments(root: string, stateDir: string, fragments: readonly Fragment[],
  options: Omit<UpdateOptions, "root"> = {}): void {
  if (projectAnnotationAuthority(root)) writeClaimDocuments(stateDir, fragments, { ...options, root });
}
