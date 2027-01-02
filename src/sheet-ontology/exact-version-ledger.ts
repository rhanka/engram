import { isEngram0xyVersion } from "./format-version.js";

interface VersionCoordinate {
  readonly owner: string;
  readonly namespace: string;
  readonly family: string;
  readonly version: string;
  readonly schemaDigest?: string;
  readonly contentDigest?: string;
  readonly artifactDigest?: string;
}

/** Reject duplicate coordinates, including reservations for historical bytes. */
export function assertUniqueVersionCoordinates(rows: readonly VersionCoordinate[]): void {
  const occupied = new Map<string, string>();
  for (const { owner, namespace, family, version, schemaDigest, contentDigest, artifactDigest } of rows) {
    const key = JSON.stringify([owner, namespace, family, version]);
    if (!isEngram0xyVersion(version)) throw new Error(`Invalid version coordinate ${key}`);
    const digests = JSON.stringify([schemaDigest, contentDigest, artifactDigest]);
    const previous = occupied.get(key);
    if (previous !== undefined) {
      throw new Error(previous === digests ? `Duplicate version coordinate ${key}` : `Different digests at version coordinate ${key}`);
    }
    occupied.set(key, digests);
  }
}
