// Path confinement, offline URI guard, sha256 helper, and registration types (lot R8).
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { NormalizedOntologyProfile } from "../types.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";

export const FILE_KEYS = ["standards", "layers", "nodes", "relations", "mappings"] as const;
export type RegistrationFileKey = (typeof FILE_KEYS)[number];

export interface RegistrationFileEntry { readonly path: string; readonly sha256: string; }
export interface RegistrationManifest {
  readonly standard: string;
  readonly profile: string;
  readonly scope: string;
  readonly entry_id: string;
  readonly files: Readonly<Record<RegistrationFileKey, RegistrationFileEntry | undefined>> & {
    readonly standards: RegistrationFileEntry;
    readonly layers: RegistrationFileEntry;
    readonly nodes: RegistrationFileEntry;
    readonly relations: RegistrationFileEntry;
  };
  readonly rules_pin?: string;
  readonly profile_hash?: string;
}

export type RegistrationLoadResult =
  | {
      readonly ok: true;
      readonly registrationDir: string;
      readonly manifest: RegistrationManifest;
      readonly boundProfile: NormalizedOntologyProfile;
      readonly files: {
        readonly standardsCsv: string;
        readonly layersCsv: string;
        readonly nodesCsv: string;
        readonly relationsCsv: string;
        readonly mappingsCsv?: string;
      };
      readonly digests: Readonly<Partial<Record<RegistrationFileKey, string>>>;
    }
  | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] };

export const isRegObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
export const failReg = (subjectRef: string, message: string, path?: string): { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] } =>
  ({ ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", subjectRef, message, path ? { path } : undefined)] });

export function isNetworkUri(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const s = value.trim();
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s) || /^(?:https?|ftps?|wss?|ssh|git|file):/i.test(s);
}

export function sha256HexBytes(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function isContained(baseDir: string, target: string, allowEqual: boolean): boolean {
  const rel = relative(baseDir, target);
  if (rel === "" || rel === ".") return allowEqual;
  return !rel.startsWith("..") && !isAbsolute(rel);
}

export function resolveInsideRegistration(
  regDir: string,
  targetPath: string,
  opts?: { readonly allowMissingLeaf?: boolean; readonly requireRelative?: boolean },
): { readonly ok: true; readonly realRegDir: string; readonly targetPath: string } | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] } {
  try {
    if (typeof regDir !== "string" || regDir.trim() === "" || regDir.includes("\0") || isNetworkUri(regDir)) {
      return failReg(REFSTD_PROFILE_ID, "Registration directory must be a local path.");
    }
    if (typeof targetPath !== "string" || targetPath.trim() === "" || targetPath.includes("\0") || isNetworkUri(targetPath)) {
      return failReg("path", "Target path must be a local non-network path.");
    }
    if (!existsSync(regDir) || !statSync(regDir).isDirectory()) return failReg(regDir, "Registration directory does not exist.");
    const realRegDir = realpathSync(regDir);
    if (opts?.requireRelative && (isAbsolute(targetPath) || /^[A-Za-z]:/.test(targetPath) || targetPath.includes("\\"))) {
      return failReg(targetPath, `Registered path "${targetPath}" must be relative to registration directory.`);
    }
    const candidate = resolve(realRegDir, targetPath);
    if (!isContained(realRegDir, candidate, false)) return failReg(targetPath, `Path "${targetPath}" escapes registration directory.`);
    if (opts?.allowMissingLeaf) {
      let cur = candidate;
      while (!existsSync(cur)) { const p = dirname(cur); if (p === cur) break; cur = p; }
      if (!existsSync(cur) || !isContained(realRegDir, realpathSync(cur), true)) {
        return failReg(targetPath, `Path "${targetPath}" escapes registration directory via link.`);
      }
      if (existsSync(candidate) && lstatSync(candidate).isSymbolicLink()) {
        return failReg(targetPath, "Refusing symbolic link target inside registration.");
      }
      return { ok: true, realRegDir, targetPath: candidate };
    }
    if (!existsSync(candidate)) return failReg(targetPath, `Missing registered file "${targetPath}".`);
    const realTarget = realpathSync(candidate);
    if (!isContained(realRegDir, realTarget, false) || !statSync(realTarget).isFile()) {
      return failReg(targetPath, `Path "${targetPath}" is not a contained regular file.`);
    }
    return { ok: true, realRegDir, targetPath: realTarget };
  } catch (err) {
    return failReg("path", err instanceof Error ? err.message : "Failed to resolve path.");
  }
}

export function writeInsideRegistration(
  regDir: string,
  targetPath: string,
  content: string,
): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] } {
  if (typeof content !== "string") return failReg("write", "Output content must be a string.");
  const res = resolveInsideRegistration(regDir, targetPath, { allowMissingLeaf: true });
  if (!res.ok) return res;
  try {
    mkdirSync(dirname(res.targetPath), { recursive: true });
    if (!isContained(res.realRegDir, realpathSync(dirname(res.targetPath)), true)) {
      return failReg(targetPath, "Resolved output parent escaped registration directory.");
    }
    writeFileSync(res.targetPath, content, "utf8");
    return { ok: true, path: res.targetPath };
  } catch (err) {
    return failReg(targetPath, err instanceof Error ? err.message : "Failed to write output inside registration.");
  }
}
