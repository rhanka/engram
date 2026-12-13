import { createHash } from "node:crypto";

import { parseStrictIJson } from "../ontology-guardian/archi-shapes.js";
import type { Digest } from "../ontology-guardian/types.js";
import type { NormalizedOntologyProfile } from "../types.js";
import { FRAGRANCE_TERM_PREFIX, fragranceTermIri, isFragranceTermId } from "./namespaces.js";

export const FRAGRANCE_CONTEXT_VERSION = "0.1.0";
export const FRAGRANCE_JSON_LD_VERSION = 1.1;

export type FragranceContextCode =
  | "invalid_context"
  | "remote_context_forbidden"
  | "invalid_term_id"
  | "duplicate_term"
  | "missing_term"
  | "unknown_term"
  | "mapping_mismatch"
  | "unknown_type"
  | "digest_mismatch";

export interface FragranceContextDocument {
  readonly "@context": Readonly<Record<string, string | number>>;
}

export interface FragranceContextRefusal {
  readonly ok: false;
  readonly code: FragranceContextCode;
  readonly detail: string;
}

export type FragranceContextBuild =
  | { readonly ok: true; readonly document: FragranceContextDocument }
  | FragranceContextRefusal;

export type FragranceContextVerification =
  | { readonly ok: true; readonly digest: Digest; readonly termIris: Readonly<Record<string, string>> }
  | FragranceContextRefusal;

const REMOTE_IRI = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;

function refuse(code: FragranceContextCode, detail: string): FragranceContextRefusal {
  return { ok: false, code, detail };
}

export function buildFragranceContext(termIds: readonly string[]): FragranceContextBuild {
  const seen = new Set<string>();
  for (const termId of termIds) {
    if (!isFragranceTermId(termId)) {
      return refuse("invalid_term_id", `term ${JSON.stringify(termId)} violates the term-id grammar`);
    }
    if (seen.has(termId)) return refuse("duplicate_term", `term ${termId} is declared twice`);
    seen.add(termId);
  }
  const mapping: Record<string, string | number> = { "@version": FRAGRANCE_JSON_LD_VERSION };
  for (const termId of [...seen].sort()) mapping[termId] = fragranceTermIri(termId);
  return { ok: true, document: { "@context": mapping } };
}

export function parseFragranceContext(raw: string | Uint8Array): FragranceContextBuild {
  const parsed = parseStrictIJson(raw);
  if (!parsed.ok) return refuse("invalid_context", parsed.reason);
  return validateFragranceContext(parsed.value);
}

function validateFragranceContext(parsed: unknown): FragranceContextBuild {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return refuse("invalid_context", "context document must be a JSON object");
  }
  const document = parsed as Record<string, unknown>;
  const keys = Reflect.ownKeys(document);
  if (keys.length !== 1 || keys[0] !== "@context") {
    return refuse("invalid_context", "context document must contain only @context");
  }
  const rawContext = document["@context"];
  if (typeof rawContext === "string") {
    return refuse("remote_context_forbidden", `@context references ${rawContext}`);
  }
  if (typeof rawContext !== "object" || rawContext === null || Array.isArray(rawContext)) {
    return refuse("invalid_context", "@context must be an inline object");
  }
  const mapping: Record<string, string | number> = Object.create(null);
  for (const [key, value] of Object.entries(rawContext as Record<string, unknown>)) {
    if (key.startsWith("@") && key !== "@version") {
      return refuse("remote_context_forbidden", `keyword ${key} is not permitted in a closed local context`);
    }
    if (key === "@version") {
      if (value !== FRAGRANCE_JSON_LD_VERSION) return refuse("invalid_context", "@version must be 1.1");
      mapping[key] = value;
      continue;
    }
    if (typeof value !== "string") return refuse("invalid_context", `term ${key} must map to one IRI string`);
    if (REMOTE_IRI.test(value)) return refuse("remote_context_forbidden", `term ${key} maps to remote IRI ${value}`);
    mapping[key] = value;
  }
  if (mapping["@version"] === undefined) {
    return refuse("invalid_context", "context must declare @version 1.1");
  }
  return { ok: true, document: { "@context": mapping } };
}

export function contextDigest(bytes: string | Uint8Array): Digest {
  return createHash("sha256").update(bytes).digest("hex");
}

export function serialiseFragranceContext(document: FragranceContextDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function verifyFragranceContext(
  profile: NormalizedOntologyProfile,
  source: string | Uint8Array | FragranceContextDocument,
  expectedDigest?: Digest,
): FragranceContextVerification {
  const isText = typeof source === "string" || source instanceof Uint8Array;
  const parsed = isText ? parseFragranceContext(source) : validateFragranceContext(source);
  if (!parsed.ok) return parsed;
  const digest = isText
    ? contextDigest(source)
    : contextDigest(serialiseFragranceContext(parsed.document));
  if (expectedDigest !== undefined && digest !== expectedDigest) {
    return refuse("digest_mismatch", `context digest ${digest} does not match the declared ${expectedDigest}`);
  }
  const mapping = parsed.document["@context"];
  for (const key of Object.keys(mapping)) {
    if (key === "@version") continue;
    if (!isFragranceTermId(key)) return refuse("invalid_term_id", `context key ${JSON.stringify(key)} is not a term id`);
  }
  const declared = Object.keys(profile.node_types).sort();
  for (const term of declared) {
    if (!Object.hasOwn(mapping, term)) return refuse("missing_term", `declared type ${term} has no context term`);
  }
  const declaredSet = new Set(declared);
  const termIris: Record<string, string> = {};
  for (const term of declared) {
    const iri = String(mapping[term]);
    const expected = fragranceTermIri(term);
    if (iri !== expected) return refuse("mapping_mismatch", `${term} maps to ${iri}, expected ${expected}`);
    termIris[term] = iri;
  }
  for (const key of Object.keys(mapping).sort()) {
    if (key !== "@version" && !declaredSet.has(key)) {
      return refuse("unknown_term", `context term ${key} is not a declared type`);
    }
  }
  return { ok: true, digest, termIris };
}

export function resolveFragranceTermIri(
  profile: NormalizedOntologyProfile,
  termId: string,
): { readonly ok: true; readonly iri: string } | FragranceContextRefusal {
  if (!isFragranceTermId(termId)) {
    return refuse("invalid_term_id", `term ${JSON.stringify(termId)} violates the term-id grammar`);
  }
  if (!Object.hasOwn(profile.node_types, termId)) {
    return refuse("unknown_type", `${termId} is not a declared type of ${profile.id}@${profile.version}`);
  }
  return { ok: true, iri: `${FRAGRANCE_TERM_PREFIX}${termId}` };
}
