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
 */
export function writeImmutable0600(
  path: string,
  bytes: string,
  options?: { readonly syncDir?: boolean },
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
    } catch {
      // The destination is already published; a stranded temp name is inert.
    }
    if (options?.syncDir !== false) {
      fsyncDir(dir);
    }
  } catch (error) {
    if (tmpCreated) {
      try {
        unlinkSync(tmp);
      } catch {
        // Best-effort temp cleanup: the destination was never published.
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
