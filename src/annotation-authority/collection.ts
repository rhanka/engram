import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { resolveConvertedOrigin } from "../converted-provenance.js";
import { normalizeSourceFilePath } from "../graph.js";
import { loadOntologyProfile } from "../ontology-profile.js";
import { discoverProjectConfig, loadProjectConfig } from "../project-config.js";
import type { Extraction } from "../types.js";
import type { ClaimDocument } from "./claims.js";

export const CLAIM_DOCUMENTS_FILE = "annotation-claims.json";
type Fragment = Pick<Extraction, "nodes" | "edges">;
type UpdateOptions = {
  root?: string; deleted?: readonly string[]; inspected?: readonly string[];
  metadata?: Readonly<Record<string, { docSha?: string; original?: string }>>;
};

export function updateClaimDocuments(previous: readonly ClaimDocument[],
  fragments: readonly Fragment[], options: UpdateOptions = {}): ClaimDocument[] {
  const path = (value: string) => normalizeSourceFilePath(value, options.root) ?? value;
  const fresh = new Map<string, ClaimDocument & Fragment>();
  const document = (file: string) => {
    const existing = fresh.get(file);
    if (existing) return existing;
    const original = options.root ? resolveConvertedOrigin(resolve(options.root, file))?.original : undefined;
    const created = { file, nodes: [], edges: [], ...(original ? { original: path(original) } : {}),
      ...options.metadata?.[file] };
    fresh.set(file, created);
    return created;
  };
  for (const fragment of fragments) {
    for (const node of fragment.nodes) {
      if (node.source_file) document(path(node.source_file)).nodes.push(node);
    }
    for (const edge of fragment.edges) {
      if (edge.source_file) document(path(edge.source_file)).edges.push(edge);
    }
  }
  for (const file of options.inspected ?? []) document(path(file));
  const deleted = new Set((options.deleted ?? []).map(path));
  return [
    ...previous.filter(doc => !fresh.has(doc.file) && !deleted.has(doc.file)),
    ...[...fresh.values()].filter(doc => !deleted.has(doc.file)),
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
  const documents = updateClaimDocuments(readClaimDocuments(stateDir), fragments, options);
  mkdirSync(dirname(path), { recursive: true });
  const pending = `${path}.${randomUUID()}.pending`;
  try {
    writeFileSync(pending, JSON.stringify(documents), { flag: "wx" });
    renameSync(pending, path);
  } finally {
    rmSync(pending, { force: true });
  }
}

export function projectAnnotationAuthority(root: string) {
  const { path } = discoverProjectConfig(root);
  if (!path) return undefined;
  const config = loadProjectConfig(path);
  const profile = loadOntologyProfile(config.profile.resolvedPath, { projectConfig: config });
  if (profile.annotation_authority === undefined) return undefined;
  return { profile, declaration: profile.annotation_authority, registrySources: config.inputs.registrySources };
}

export function captureAnnotationDocuments(root: string, stateDir: string, fragments: readonly Fragment[],
  options: Omit<UpdateOptions, "root"> = {}): void {
  if (projectAnnotationAuthority(root)) writeClaimDocuments(stateDir, fragments, { ...options, root });
}
