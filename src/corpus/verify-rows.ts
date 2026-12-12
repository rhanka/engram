import type { BoundArrowProfile } from "./arrow.js";
import { checkReleaseEnvelope, type SealedRelease } from "./manifest.js";
import { verifyCorpusFiles } from "./verify-files.js";
import { decodeCorpusTables } from "./verify-row-tables.js";
import { verifyRowJoins } from "./verify-row-joins.js";

/** Verify the sealed release's physical files and decoded logical state before returning its digest. */
export function verifyCorpusRows(profile: BoundArrowProfile, directory: string, release: SealedRelease): string {
  verifyCorpusFiles(profile, directory, release.files);
  const tables = decodeCorpusTables(profile, directory, release.files);
  checkReleaseEnvelope(release, tables, profile);
  verifyRowJoins(tables, release);
  return release.body.logical_state_digest as string;
}
