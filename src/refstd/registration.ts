// Local registration YAML validator, sha256 verifier, and profile binder (lot R8).
import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { bindOntologyProfile } from "../ontology-profile.js";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { NormalizedProjectConfig } from "../types.js";
import { REFSTD_PROFILE_ID, loadRefstdProfile, makeRefstdDiagnostic } from "./codes.js";
import {
  FILE_KEYS,
  clonePlain,
  failReg,
  isNetworkUri,
  isRegObj,
  resolveInsideRegistration,
  sha256HexBytes,
  snapshotClosedOpts,
  snapshotStringArray,
  writeInsideRegistration,
  type RegistrationFileEntry,
  type RegistrationFileKey,
  type RegistrationLoadResult,
  type RegistrationManifest,
} from "./registration-paths.js";
import { REFSTD_RULES_DESCRIPTOR, REFSTD_RULES_PIN } from "./rules.js";

export { clonePlain, isNetworkUri, resolveInsideRegistration, sha256HexBytes, snapshotClosedOpts, snapshotStringArray, writeInsideRegistration };
export type { RegistrationFileEntry, RegistrationLoadResult, RegistrationManifest };

export const REGISTRATION_FILENAME = "registration.yaml" as const;
const SHA256_RE = /^[0-9a-f]{64}$/;
const SCOPE_RE = /^private:[^\s/\\]+$/;
const TOP_KEYS = new Set(["standard", "profile", "scope", "entry_id", "files", "rules_pin", "profile_hash"]);
const REQ_FILE_KEYS = ["standards", "layers", "nodes", "relations"] as const;

const diag = (subj: string, msg: string, path: string): EngramDiagnostic =>
  makeRefstdDiagnostic("refstd-input-invalid", subj, msg, { path });

function parseManifest(rawDoc: unknown, diags: EngramDiagnostic[]): RegistrationManifest | null {
  if (!isRegObj(rawDoc)) { diags.push(makeRefstdDiagnostic("refstd-input-invalid", REGISTRATION_FILENAME, "registration.yaml must be a mapping.")); return null; }
  for (const k of Object.keys(rawDoc)) {
    if (!TOP_KEYS.has(k)) diags.push(diag(k, `Unknown registration key "${k}".`, `/${k}`));
  }
  const str = (k: string): string => (typeof rawDoc[k] === "string" ? (rawDoc[k] as string).trim() : "");
  const [standard, profile, scope, entry_id] = [str("standard"), str("profile"), str("scope"), str("entry_id")];
  if (!standard) diags.push(diag("standard", "Registration standard id is required.", "/standard"));
  if (profile !== REFSTD_RULES_DESCRIPTOR.profile) diags.push(diag("profile", `Profile must be "${REFSTD_RULES_DESCRIPTOR.profile}".`, "/profile"));
  if (!SCOPE_RE.test(scope)) diags.push(diag("scope", 'Registration scope must match "private:<tenant>".', "/scope"));
  if (!entry_id) diags.push(diag("entry_id", "Registration entry_id is required.", "/entry_id"));
  if (rawDoc.rules_pin !== undefined && rawDoc.rules_pin !== REFSTD_RULES_PIN.contentDigest) {
    diags.push(diag("rules_pin", "Registration rules_pin does not match REFSTD_RULES_PIN.", "/rules_pin"));
  }
  if (rawDoc.profile_hash !== undefined && (typeof rawDoc.profile_hash !== "string" || !SHA256_RE.test(rawDoc.profile_hash))) {
    diags.push(diag("profile_hash", "Registration profile_hash must be 64 hex chars.", "/profile_hash"));
  }
  const rawFiles = rawDoc.files;
  if (!isRegObj(rawFiles)) { diags.push(diag("files", "Registration files mapping is required.", "/files")); return null; }
  for (const k of Object.keys(rawFiles)) {
    if (!(FILE_KEYS as readonly string[]).includes(k)) diags.push(diag(k, `Unknown registration file entry "${k}".`, `/files/${k}`));
  }
  const files: Partial<Record<RegistrationFileKey, RegistrationFileEntry>> = {};
  for (const k of FILE_KEYS) {
    const entry = rawFiles[k];
    if (entry === undefined) {
      if ((REQ_FILE_KEYS as readonly string[]).includes(k)) diags.push(diag(k, `Missing required file entry "${k}".`, `/files/${k}`));
      continue;
    }
    if (!isRegObj(entry) || Object.keys(entry).some((ek) => ek !== "path" && ek !== "sha256") ||
        typeof entry.path !== "string" || entry.path.trim() === "" || typeof entry.sha256 !== "string" || !SHA256_RE.test(entry.sha256)) {
      diags.push(diag(k, `File entry "${k}" requires relative path and 64-hex sha256.`, `/files/${k}`));
      continue;
    }
    files[k] = { path: entry.path.trim(), sha256: entry.sha256 };
  }
  if (diags.length > 0 || !files.standards || !files.layers || !files.nodes || !files.relations) return null;
  return {
    standard, profile, scope, entry_id,
    files: { standards: files.standards, layers: files.layers, nodes: files.nodes, relations: files.relations, mappings: files.mappings },
    ...(typeof rawDoc.rules_pin === "string" ? { rules_pin: rawDoc.rules_pin } : {}),
    ...(typeof rawDoc.profile_hash === "string" ? { profile_hash: rawDoc.profile_hash } : {}),
  };
}

export function loadAndVerifyRegistration(regDir: string, opts?: { readonly profilePath?: string }): RegistrationLoadResult {
  try {
    const snap = snapshotClosedOpts(opts, ["profilePath"]);
    if (snap === null) return failReg("profile", "Profile options are invalid.");
    const profilePath = snap.profilePath as string | undefined;
    if (profilePath !== undefined && (typeof profilePath !== "string" || isNetworkUri(profilePath))) {
      return failReg("profile", "Profile path must be a local path.");
    }
    const regFile = resolveInsideRegistration(regDir, REGISTRATION_FILENAME, { requireRelative: true });
    if (!regFile.ok) return regFile;
    let rawDoc: unknown;
    try { rawDoc = parseYaml(readFileSync(regFile.targetPath, "utf8")); }
    catch (err) { return failReg(REGISTRATION_FILENAME, err instanceof Error ? err.message : "Invalid YAML."); }
    const diags: EngramDiagnostic[] = [];
    const manifest = parseManifest(rawDoc, diags);
    if (!manifest) return { ok: false, diagnostics: sortDiagnostics(diags) };
    const contents: Partial<Record<RegistrationFileKey, string>> = {};
    const paths: Partial<Record<RegistrationFileKey, string>> = {};
    const digests: Partial<Record<RegistrationFileKey, string>> = {};
    for (const k of FILE_KEYS) {
      const entry = manifest.files[k];
      if (!entry) continue;
      const resolved = resolveInsideRegistration(regFile.realRegDir, entry.path, { requireRelative: true });
      if (!resolved.ok) { diags.push(...resolved.diagnostics); continue; }
      const buf = readFileSync(resolved.targetPath);
      const actual = sha256HexBytes(buf);
      if (actual !== entry.sha256) {
        diags.push(diag(k, `sha256 mismatch for "${k}" (${entry.path}): expected ${entry.sha256}, got ${actual}.`, `/files/${k}/sha256`));
        continue;
      }
      paths[k] = resolved.targetPath;
      digests[k] = actual;
      contents[k] = buf.toString("utf8");
    }
    if (diags.length > 0) return { ok: false, diagnostics: sortDiagnostics(diags) };
    const loaded = loadRefstdProfile(profilePath);
    if (!loaded.ok) return failReg("profile", loaded.reason);
    if (manifest.profile_hash !== undefined && manifest.profile_hash !== loaded.profile.profile_hash) {
      return failReg("profile_hash", "Registration profile_hash does not match loaded reference-standard@1 profile.");
    }
    const registrySources = Object.fromEntries(Object.values(loaded.profile.registries).map((r) => [
      r.source, r.source === "standards" ? paths.standards! : r.source === "layers" ? paths.layers! : paths.nodes!,
    ]));
    const boundProfile = bindOntologyProfile(loaded.profile, { inputs: { registrySources } } as unknown as NormalizedProjectConfig);
    return {
      ok: true, registrationDir: regFile.realRegDir, manifest: clonePlain(manifest), boundProfile: clonePlain(boundProfile), digests: { ...digests },
      files: {
        standardsCsv: contents.standards!, layersCsv: contents.layers!, nodesCsv: contents.nodes!, relationsCsv: contents.relations!,
        ...(contents.mappings !== undefined ? { mappingsCsv: contents.mappings } : {}),
      },
    };
  } catch (err) {
    return failReg(REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Failed to load registration.");
  }
}
