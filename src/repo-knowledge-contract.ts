/**
 * Preserved export/validation entrypoint required by the h2a transfer
 * (velocity-estimator review, transfer table), conserved at this exact path
 * (spec section 9.2). This file is never renamed or removed; the
 * `src/time-reference/` implementation lives behind it.
 *
 * It re-exports the time-reference validators and separately validates the
 * `repo-knowledge@1` profile, the timing schemas and `engram-mapping.json`.
 */

export * from "./time-reference/index.js";

import { createHash } from "node:crypto";

import { deepFreeze } from "./ontology-profile.js";
import { parseFormatVersion } from "./sheet-ontology/format-version.js";
import type { Diagnostic } from "./time-reference/index.js";
import { SUPPORTED_MAPPING_VERSIONS, SUPPORTED_PROFILE_VERSIONS } from "./time-reference/types.js";

export const REPO_KNOWLEDGE_PROFILE_ID = "repo-knowledge";
export const REPO_KNOWLEDGE_PROFILE_VERSION = "1";

export const TIMING_CLOCK_TYPES = [
  "start_to_pr_open",
  "pr_open_to_merge",
  "merge_to_installed",
  "agent_run_elapsed",
  "agent_work_seconds",
  "ci_job_service",
  "ci_envelope",
  "ci_workflow_span",
  "wait_interval",
] as const;

export const APPLICABILITY_VOCABULARY = ["applicable", "conditional-historical", "incomplete"] as const;

export const TIMING_SCHEMA_NAMES = [
  "CollectionManifestV1",
  "PullRequestTimingV1",
  "CiCheckBatchV1",
  "CohortV1",
  "QuantileSetV1",
  "TimingSeriesV1",
  "TimingEstimateV1",
  "TimingBudgetV1",
  "FigureProvenanceV1",
  "DeliveryMilestonesV1",
  "InstallationReceiptV1",
  "CommittedExportV1",
  "ReviewWaveManifestV1",
  "ReviewRoundsActualV1",
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Validate the single `repo-knowledge@1` profile (CI + architecture + timing modules). */
export function validateRepoKnowledgeProfile(v: unknown): { ok: boolean; errors: Diagnostic[] } {
  const errors: Diagnostic[] = [];
  if (!isRecord(v)) return { ok: false, errors: [{ code: "bad-type", message: "profile must be an object", path: "" }] };
  if (v["id"] !== REPO_KNOWLEDGE_PROFILE_ID) {
    errors.push({ code: "bad-profile-id", message: `profile id must be ${JSON.stringify(REPO_KNOWLEDGE_PROFILE_ID)}`, path: "id" });
  }
  if (v["version"] !== REPO_KNOWLEDGE_PROFILE_VERSION) {
    errors.push({ code: "bad-profile-version", message: "profile version must be 1", path: "version" });
  }
  const modules = v["modules"];
  if (!isRecord(modules)) {
    errors.push({ code: "bad-type", message: "profile.modules must be an object with ci, architecture and timing", path: "modules" });
  } else {
    for (const name of ["ci", "architecture", "timing"] as const) {
      if (!isRecord(modules[name])) errors.push({ code: "missing-module", message: `profile module ${JSON.stringify(name)} is required`, path: `modules.${name}` });
    }
    const timing = modules["timing"];
    if (isRecord(timing)) {
      const clocks = timing["clockTypes"];
      if (!Array.isArray(clocks) || !(TIMING_CLOCK_TYPES as readonly string[]).every((m) => (clocks as unknown[]).includes(m))) {
        errors.push({ code: "bad-clock-types", message: "timing module must declare the section 3.1 clock types", path: "modules.timing.clockTypes" });
      }
      const appl = timing["applicability"];
      if (!Array.isArray(appl) || (APPLICABILITY_VOCABULARY as readonly string[]).some((a) => !(appl as unknown[]).includes(a))) {
        errors.push({ code: "bad-applicability", message: "timing module must declare the applicability vocabulary", path: "modules.timing.applicability" });
      }
    }
  }
  if (typeof v["owner"] !== "string" || (v["owner"] as string).length === 0) {
    errors.push({ code: "bad-type", message: "profile owner must be a durable handle", path: "owner" });
  }
  if (!["draft", "published", "deprecated", "superseded"].includes(v["lifecycle"] as string)) {
    errors.push({ code: "bad-enum", message: "lifecycle must be draft | published | deprecated | superseded", path: "lifecycle" });
  }
  return { ok: errors.length === 0, errors };
}

/** Walk one schema node: every object is closed, every typed array constrains its elements (section 6.0). */
function checkSchemaClosure(node: unknown, path: string, errors: Diagnostic[]): void {
  if (!isRecord(node)) return;
  if (node["type"] === "object") {
    if (node["additionalProperties"] !== false) {
      errors.push({ code: "open-schema", message: `nested schema ${path} must be closed (additionalProperties: false)`, path });
    }
    const props = node["properties"];
    if (isRecord(props)) {
      for (const k of Object.keys(props)) checkSchemaClosure(props[k], `${path}.properties.${k}`, errors);
    }
  }
  if (node["type"] === "array") {
    if (!isRecord(node["items"])) {
      errors.push({ code: "open-schema", message: `array schema ${path} must constrain its items`, path });
    } else {
      checkSchemaClosure(node["items"], `${path}.items`, errors);
    }
  }
  if (Array.isArray(node["type"])) {
    if (isRecord(node["items"])) checkSchemaClosure(node["items"], `${path}.items`, errors);
  }
}

/** Validate the timing.schema.json document: the 14 closed section 6 schemas. */
export function validateTimingSchemas(v: unknown): { ok: boolean; errors: Diagnostic[] } {
  const errors: Diagnostic[] = [];
  if (!isRecord(v)) return { ok: false, errors: [{ code: "bad-type", message: "timing schemas document must be an object", path: "" }] };
  for (const name of TIMING_SCHEMA_NAMES) {
    const s = v[name];
    if (!isRecord(s)) {
      errors.push({ code: "missing-schema", message: `schema ${name} is required`, path: name });
      continue;
    }
    if (s["type"] !== "object" || s["additionalProperties"] !== false) {
      errors.push({ code: "open-schema", message: `schema ${name} must be a closed object (additionalProperties: false)`, path: name });
    }
    const required = s["required"];
    if (!Array.isArray(required) || !required.includes("schema")) {
      errors.push({ code: "bad-schema", message: `schema ${name} must require its schema literal`, path: `${name}.required` });
    }
    checkSchemaClosure(s, name, errors);
  }
  for (const k of Object.keys(v)) {
    if (!(TIMING_SCHEMA_NAMES as readonly string[]).includes(k)) {
      errors.push({ code: "undeclared-field", message: `undeclared schema ${JSON.stringify(k)}`, path: k });
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Validate engram-mapping.json: the versioned adapter into engram extraction vocabulary. */
export function validateEngramMapping(v: unknown): { ok: boolean; errors: Diagnostic[] } {
  const errors: Diagnostic[] = [];
  if (!isRecord(v)) return { ok: false, errors: [{ code: "bad-type", message: "mapping must be an object", path: "" }] };
  if (typeof v["mappingVersion"] !== "string"
    || !(SUPPORTED_MAPPING_VERSIONS as readonly string[]).includes(v["mappingVersion"] as string)) {
    errors.push({ code: "unsupported-mapping-version", message: `mappingVersion ${JSON.stringify(v["mappingVersion"])} is not a supported mapping pin`, path: "mappingVersion" });
  }
  const pref = v["profile"];
  if (!isRecord(pref) || pref["id"] !== REPO_KNOWLEDGE_PROFILE_ID || typeof pref["version"] !== "string") {
    errors.push({ code: "bad-type", message: "mapping.profile must pin {id: repo-knowledge, version}", path: "profile" });
  } else if (!(SUPPORTED_PROFILE_VERSIONS as readonly string[]).includes(pref["version"] as string)) {
    errors.push({ code: "mapping-profile-mismatch", message: `mapping.profile.version ${JSON.stringify(pref["version"])} does not match a supported profile pin`, path: "profile.version" });
  }
  if (!Array.isArray(v["adapters"])) {
    errors.push({ code: "bad-type", message: "mapping.adapters must be an array", path: "adapters" });
  } else {
    (v["adapters"] as unknown[]).forEach((e, i) => {
      const p = `adapters.${i}`;
      if (!isRecord(e)) {
        errors.push({ code: "bad-type", message: "each adapter must be {timingRecord, extractionTarget}", path: p });
        return;
      }
      for (const k of Object.keys(e)) {
        if (!["timingRecord", "extractionTarget", "note"].includes(k)) {
          errors.push({ code: "undeclared-field", message: `undeclared field ${JSON.stringify(k)} in mapping adapter`, path: `${p}.${k}` });
        }
      }
      for (const f of ["timingRecord", "extractionTarget"] as const) {
        if (typeof e[f] !== "string" || (e[f] as string).length === 0) {
          errors.push({ code: "bad-type", message: `adapter ${f} must be a non-empty string`, path: `${p}.${f}` });
        }
      }
      if ("note" in e && typeof e["note"] !== "string") {
        errors.push({ code: "bad-type", message: "adapter note must be a string", path: `${p}.note` });
      }
    });
  }
  return { ok: errors.length === 0, errors };
}

export const REPO_KNOWLEDGE_NATIVE_VERSION = "0.1.0";
export const REPO_KNOWLEDGE_TIMING_SCHEMA_FAMILY = "engram.time-reference";
/** Closed refusals of the native coordinate: exact to PATCH and digest, never a same-major fallback. */
export type RepoKnowledgeRefusalCode = "invalid-manifest" | "pin-mismatch" | "digest-mismatch" | "unknown-schema";
const textDigest = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const PUBLISHED_TIMING_SCHEMAS = new Set(["timing", "collection-manifest", "pull-request-timing", "ci-check-batch", "cohort", "quantile-set", "timing-series", "timing-estimate", "timing-budget", "delivery-milestones", "installation-receipt", "committed-export", "figure-provenance", "review-wave-manifest", "review-rounds-actual"]);
/** Canonical `0.1.0` coordinate of a published frozen `/1` timing literal; every other spelling has no coordinate. */
export function canonicalTimingSchemaVersion(literal: unknown): string | null {
  const match = typeof literal === "string" ? /^engram\.time-reference\/([a-z][a-z0-9-]*)\/1$/.exec(literal) : null;
  return match !== null && PUBLISHED_TIMING_SCHEMAS.has(match[1]!) ? `${REPO_KNOWLEDGE_TIMING_SCHEMA_FAMILY}/${match[1]}/0.1.0` : null;
}
/** Verify `profiles/repo-knowledge/0.1.0` over the frozen `1/` bytes `read` returns for paths relative to that root. */
export function loadRepoKnowledgeNativeRelease(read: (path: string) => string):
  | { readonly ok: true; readonly coordinates: Readonly<Record<string, string>>; readonly resolve: (key: string) => { readonly ok: true; readonly version: string } | { readonly ok: false; readonly code: "unknown-schema" } }
  | { readonly ok: false; readonly code: RepoKnowledgeRefusalCode } {
  const fail = (code: RepoKnowledgeRefusalCode) => deepFreeze({ ok: false as const, code });
  try {
    const manifest: unknown = JSON.parse(read("0.1.0/manifest.json")); if (!isRecord(manifest)) return fail("invalid-manifest");
    const { profile: declared, nativePin, predecessor, schemaVersions, files } = manifest;
    if (!isRecord(nativePin) || !isRecord(predecessor) || !isRecord(schemaVersions) || !Array.isArray(files)) return fail("invalid-manifest");
    const version = typeof nativePin["version"] === "string" ? parseFormatVersion(nativePin["version"]) : null;
    if (declared !== `${REPO_KNOWLEDGE_PROFILE_ID}@${REPO_KNOWLEDGE_NATIVE_VERSION}` || predecessor["ref"] !== `${REPO_KNOWLEDGE_PROFILE_ID}@${REPO_KNOWLEDGE_PROFILE_VERSION}` || predecessor["artifactVersion"] !== "1.0.0" || predecessor["mappingVersion"] !== SUPPORTED_MAPPING_VERSIONS[0] || nativePin["id"] !== REPO_KNOWLEDGE_PROFILE_ID || nativePin["version"] !== REPO_KNOWLEDGE_NATIVE_VERSION || version === null || !version.ok || version.tuple.join(".") !== REPO_KNOWLEDGE_NATIVE_VERSION) return fail("pin-mismatch");
    const [profileText, frozenText] = [`${REPO_KNOWLEDGE_PROFILE_VERSION}/profile.json`, `${REPO_KNOWLEDGE_PROFILE_VERSION}/manifest.json`].map(read) as [string, string];
    const [profile, frozen] = [profileText, frozenText].map((text): unknown => JSON.parse(text));
    if (!isRecord(profile) || profile["id"] !== REPO_KNOWLEDGE_PROFILE_ID || profile["version"] !== REPO_KNOWLEDGE_PROFILE_VERSION) return fail("pin-mismatch");
    if (nativePin["contentDigest"] !== textDigest(profileText) || predecessor["digest"] !== textDigest(frozenText)) return fail("digest-mismatch");
    if (!isRecord(frozen) || !isRecord(frozen["schemaVersions"]) || !Array.isArray(frozen["files"])) return fail("invalid-manifest");
    if (frozen["profile"] !== predecessor["ref"] || frozen["artifactVersion"] !== predecessor["artifactVersion"] || frozen["mappingVersion"] !== predecessor["mappingVersion"]) return fail("pin-mismatch");
    const keys = Object.keys(frozen["schemaVersions"]);
    if (JSON.stringify(keys) !== JSON.stringify(Object.keys(schemaVersions))) return fail("invalid-manifest");
    for (const key of keys) { const expected = canonicalTimingSchemaVersion(`${REPO_KNOWLEDGE_TIMING_SCHEMA_FAMILY}/${key}/1`); if (frozen["schemaVersions"][key] !== 1 || !expected || schemaVersions[key] !== expected) return fail("pin-mismatch"); }
    if (JSON.stringify(frozen["files"]) !== JSON.stringify(files)) return fail("digest-mismatch");
    for (const { path, sha256 } of files as { path?: unknown; sha256?: unknown }[]) if (typeof path !== "string" || textDigest(read(`${REPO_KNOWLEDGE_PROFILE_VERSION}/${path}`)) !== sha256) return fail("digest-mismatch");
    const coordinates = schemaVersions as Record<string, string>;
    return deepFreeze({ ok: true as const, coordinates, resolve: (key: string) => Object.freeze(Object.hasOwn(coordinates, key) ? { ok: true as const, version: coordinates[key]! } : { ok: false as const, code: "unknown-schema" as const }) });
  } catch { return fail("invalid-manifest"); }
}
