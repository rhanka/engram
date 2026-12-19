import { createHash } from "node:crypto";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { ZipWriteEntry } from "../diagram-pivot/zip-write.js";
import { ARCHIVE_SCHEMA, type ArchiveManifest } from "./archive-types.js";

type Provenance = Pick<ArchiveManifest, "scope" | "engramVersion" | "inventories" | "decisionDigest">;
type PayloadName = ArchiveManifest["members"][number]["name"];
export type PayloadMember = ZipWriteEntry & { name: PayloadName };

export const sha256Bytes = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export function jsonMember(name: PayloadName, value: unknown): PayloadMember {
  return { name, bytes: Buffer.from(canonicalBytes(value)) };
}

/** Commits to the ordered payload digests, provenance and version without self-reference. */
export function sealManifest(provenance: Provenance, entries: readonly PayloadMember[]): ArchiveManifest {
  const unsigned: Omit<ArchiveManifest, "archiveDigest"> = {
    schema: ARCHIVE_SCHEMA, ...provenance,
    members: entries.map(({ name, bytes }) => ({ name, sha256: sha256Bytes(bytes) })),
  };
  return { ...unsigned, archiveDigest: digestOfPreimage(unsigned) };
}
