// EM-J3a (SPEC s5.2, s10): the atomic 0600 immutable file writer shared by the
// J-CITE adapter and the v1.1 extension writer (L29). Bytes land in a private
// temp file in the target directory, are fsynced, then published by hard link,
// which atomically refuses any pre-existing destination: evidence is immutable.
// Deviation from rename-based publication (documented, review M1): rename
// would silently overwrite a destination created after the existence
// precheck, so publication is link(2) plus unlink of the temp name instead.
// The precheck is only a fast path; the link is the race guard. A crash
// between link and unlink leaves the temp name sharing the (already fsynced)
// destination inode — harmless and collectable, never partial bytes.
// Cleanup failure after publication is the same non-crash failure mode: the
// destination stays published, so a failed temp unlink is reported
// through the optional `onCleanupFailure` diagnostic (phase "publish", or
// "failure" on the failure path) instead of failing or vanishing silently.
import { randomBytes } from "node:crypto";
import {
  closeSync, existsSync, fchmodSync, fsyncSync, linkSync, openSync, unlinkSync, writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { canonicalBytes } from "../ontology-guardian/canonical.js";

/** The lot's single coded error channel: every refusal carries an `eval-judge-cite` code. */
export function failCite(code: string, message: string): never {
  throw Object.assign(new Error(`eval-judge-cite: ${code}: ${message}`), { code });
}

/** RFC 8785 canonical file bytes with the trailing newline every evidence file carries. */
export function canonicalFileBytes(value: unknown): string {
  return canonicalBytes(value) + "\n";
}

/** A stranded-temp cleanup failure, reported once the write outcome is decided. */
export interface WriteCleanupDiagnostic {
  readonly path: string;
  readonly tmpPath: string;
  readonly phase: "publish" | "failure";
  readonly code: string;
  readonly message: string;
}

/** Sink for `WriteCleanupDiagnostic`s; a throwing sink never masks the write outcome. */
export type WriteCleanupFailureHandler = (diagnostic: WriteCleanupDiagnostic) => void;

export interface WriteImmutable0600Options {
  readonly syncDir?: boolean;
  readonly onCleanupFailure?: WriteCleanupFailureHandler;
}

function errorCodeOf(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string" || code === "") {
    return "unknown";
  }
  return code;
}

function errorMessageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function reportCleanupFailure(
  options: WriteImmutable0600Options | undefined,
  diagnostic: WriteCleanupDiagnostic,
): void {
  const handler = options?.onCleanupFailure;
  if (typeof handler !== "function") {
    return;
  }
  try {
    handler(Object.freeze(diagnostic));
  } catch {
    // A diagnostic sink must never mask the already-decided write outcome.
  }
}

function writeAll(fd: number, bytes: string): void {
  const buffer = Buffer.from(bytes, "utf8");
  let written = 0;
  while (written < buffer.length) {
    const count = writeSync(fd, buffer, written, buffer.length - written);
    if (count <= 0) {
      throw new Error("short write");
    }
    written += count;
  }
}

function fsyncDir(dir: string): void {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Atomically publish `bytes` at `path` with mode 0600, refusing to overwrite.
 * The parent directory must already exist; a failed call leaves no temp file.
 * `syncDir: false` skips the directory fsync for multi-file publishes whose
 * caller syncs the directory once after the last file (the commit point).
 * `onCleanupFailure` receives a `WriteCleanupDiagnostic` when a temp unlink
 * fails after publication (or on the failure path); the published destination
 * and the propagated error are unchanged either way.
 */
export function writeImmutable0600(
  path: string,
  bytes: string,
  options?: WriteImmutable0600Options,
): void {
  if (typeof path !== "string" || path.trim() === "") {
    failCite("write_path", "path must be a trimmed non-empty string");
  }
  if (typeof bytes !== "string") {
    failCite("write_bytes", "bytes must be a string");
  }
  const dir = dirname(path);
  const base = basename(path);
  if (existsSync(path)) {
    failCite("immutable_file_exists", `refusing to overwrite existing evidence file ${base}`);
  }
  const tmp = join(dir, `.${base}.tmp-${process.pid}-${randomBytes(8).toString("hex")}`);
  let tmpCreated = false;
  try {
    const fd = openSync(tmp, "wx", 0o600);
    tmpCreated = true;
    try {
      writeAll(fd, bytes);
      fchmodSync(fd, 0o600);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    linkSync(tmp, path);
    tmpCreated = false;
    try {
      unlinkSync(tmp);
    } catch (error) {
      reportCleanupFailure(options, {
        path,
        tmpPath: tmp,
        phase: "publish",
        code: errorCodeOf(error),
        message: errorMessageOf(error),
      });
    }
    if (options?.syncDir !== false) {
      fsyncDir(dir);
    }
  } catch (error) {
    if (tmpCreated) {
      try {
        unlinkSync(tmp);
      } catch (cleanupError) {
        reportCleanupFailure(options, {
          path,
          tmpPath: tmp,
          phase: "failure",
          code: errorCodeOf(cleanupError),
          message: errorMessageOf(cleanupError),
        });
      }
    }
    const code = (error as { code?: unknown }).code;
    if (code === "EEXIST") {
      failCite("immutable_file_exists", `refusing to overwrite existing evidence file ${base}`);
    }
    if (code === "immutable_file_exists") {
      throw error;
    }
    failCite("write_failed", `${base}: ${(error as Error).message}`);
  }
}
