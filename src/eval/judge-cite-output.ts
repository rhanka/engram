// EM-J3a (SPEC s5.2, s10): evidence output layout for a J-CITE run. Fresh
// files only: targets are preflighted absent, then primary, audit, tie-break
// and manifest bytes publish through the atomic 0600 immutable writer.
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  canonicalFileBytes, failCite, writeImmutable0600, type WriteCleanupFailureHandler,
} from "./judge-bundle-write.js";
import type { CiteFiles } from "./judge-cite-records.js";
import type { JudgeRunManifest } from "./judge-manifest.js";

export interface CiteOutputPaths {
  readonly primaryFilePath: string;
  readonly auditPrimaryFilePath: string | null;
  readonly tieBreakFilePath: string;
  readonly manifestFilePath: string;
}

const PRIMARY_NAME = "judge-verdicts.json";
const AUDIT_NAME = "judge-audit-verdicts.json";
const TIE_NAME = "judge-tiebreak.json";
const MANIFEST_NAME = "judge-run-manifest.json";

function ensureOutDir(outDir: string): void {
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true, mode: 0o700 });
  }
  if (!statSync(outDir).isDirectory()) {
    failCite("out_dir", `output path ${outDir} exists and is not a directory`);
  }
}

function assertTargetsAbsent(outDir: string, names: readonly string[]): void {
  for (const name of names) {
    if (existsSync(join(outDir, name))) {
      failCite("immutable_file_exists", `refusing to overwrite existing evidence file ${name}`);
    }
  }
}

/**
 * All four reserved filenames must be absent whatever this run writes: a
 * stale audit file would otherwise survive beside a manifest that declares
 * no audit evidence. Read-only (no directory creation), so the caller can
 * run it before dispatch; the link-based publish still guards the race.
 */
export function assertCiteTargetsAbsent(outDir: string): void {
  if (existsSync(outDir) && !statSync(outDir).isDirectory()) {
    failCite("out_dir", `output path ${outDir} exists and is not a directory`);
  }
  assertTargetsAbsent(outDir, [PRIMARY_NAME, AUDIT_NAME, TIE_NAME, MANIFEST_NAME]);
}

/**
 * Write primary, audit (when present), tie-break and manifest files in order.
 * `onCleanupFailure` is forwarded to every write: a stranded temp name after
 * publication is reported there and never fails an already-published file.
 */
export function writeCiteFiles(
  outDir: string,
  files: CiteFiles,
  manifest: JudgeRunManifest,
  options?: { readonly onCleanupFailure?: WriteCleanupFailureHandler },
): CiteOutputPaths {
  ensureOutDir(outDir);
  assertCiteTargetsAbsent(outDir);
  const primaryFilePath = join(outDir, PRIMARY_NAME);
  const auditPrimaryFilePath = files.auditFile === null ? null : join(outDir, AUDIT_NAME);
  const tieBreakFilePath = join(outDir, TIE_NAME);
  const manifestFilePath = join(outDir, MANIFEST_NAME);
  const onCleanupFailure = options?.onCleanupFailure;
  writeImmutable0600(primaryFilePath, canonicalFileBytes(files.primaryFile), { syncDir: false, onCleanupFailure });
  if (files.auditFile !== null && auditPrimaryFilePath !== null) {
    writeImmutable0600(auditPrimaryFilePath, canonicalFileBytes(files.auditFile), { syncDir: false, onCleanupFailure });
  }
  writeImmutable0600(tieBreakFilePath, canonicalFileBytes(files.tieFile), { syncDir: false, onCleanupFailure });
  writeImmutable0600(manifestFilePath, canonicalFileBytes(manifest), { onCleanupFailure });
  return { primaryFilePath, auditPrimaryFilePath, tieBreakFilePath, manifestFilePath };
}
