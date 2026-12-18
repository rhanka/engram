import { isDeepStrictEqual } from "node:util";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { writeZip } from "../diagram-pivot/zip-write.js";
import { archiveAliases, archiveLinkAlignments, selectLinkAlignments } from "./archive-alignments.js";
import { ontologyPayload } from "./archive-ontology.js";
import { jsonMember, sealManifest, type PayloadMember } from "./archive-wire.js";
import {
  EVOLUTION_MEMBER, MANIFEST_MEMBER, ONTOLOGY_MEMBER, need,
  type ArchiveInput, type ArchiveOptions,
} from "./archive-types.js";
import { evolutionPayload, inventories, safeText, shape, snapshot, versionText } from "./archive-validation.js";
import { verifyArchivedEvolution } from "./evolution.js";
import { replayReview } from "./review.js";

export { readOfflineArchive } from "./archive-read.js";
export {
  ARCHIVE_SCHEMA, ArchiveRefusal, type ArchiveEntity, type ArchiveEvidence, type ArchiveEvolution,
  type ArchiveInput, type ArchiveLink, type ArchiveManifest, type ArchiveOptions, type ArchiveScalar,
  type ArchivedOntology, type FieldDeclaration, type InventoryPin, type MaterializedOntology,
  type OfflineArchive, type PredicateDeclaration,
} from "./archive-types.js";

/**
 * Produces the exact ZIP bytes the Studio host can hand to its download client.
 *
 * Trust model: `manifest.archiveDigest` is an unkeyed SHA-256 over the canonical manifest
 * (which commits to the member digests and provenance). It detects accidental corruption
 * and unsealed tampering, not authenticity: anyone who edits a member and recomputes its
 * member digest and `archiveDigest` produces a self-consistent archive. Only an out-of-band
 * `expectedSha256` pin passed to `readOfflineArchive` authenticates an archive's exact bytes.
 */
export function buildOfflineArchive(input: ArchiveInput, options: ArchiveOptions = {}): Uint8Array {
  shape(input, "scope engramVersion inventories ontology pairs log reviewed evolution");
  shape(options, "includeEvolution");
  need(!Object.hasOwn(options, "includeEvolution") || typeof options.includeEvolution === "boolean");
  const scope = snapshot(input.scope), engramVersion = input.engramVersion;
  need(safeText(scope) && versionText(engramVersion));
  const pins = inventories(snapshot(input.inventories));

  // Recompute the review so provenance and admitted correspondences bind to the same journal.
  const pairs = snapshot(input.pairs);
  const review = replayReview(pairs, snapshot(input.log));
  need(isDeepStrictEqual(review, snapshot(input.reviewed)), "invalid_review_binding");
  const authorized = new Set(pins.map(pin => pin.source));
  const aliases = archiveAliases(review.aliases.map(group => group.filter(([source]) => authorized.has(source)))
    .filter(group => group.length >= 2), pins);
  const ontology = ontologyPayload(snapshot(input.ontology), pins, false);
  const linkAlignments = archiveLinkAlignments(selectLinkAlignments(review, pairs, authorized), pins);
  const archived = { ...ontology, aliases, linkAlignments };
  const payload: PayloadMember[] = [jsonMember(ONTOLOGY_MEMBER, archived)];

  if (options.includeEvolution === true) {
    need(input.evolution !== undefined, "evolution_unavailable");
    const evolution = evolutionPayload(snapshot(input.evolution));
    if (evolution.graph !== undefined) {
      evolution.graph = verifyArchivedEvolution(evolution.graph, evolution.snapshots, {
        ontology: archived, inventories: pins, decisionDigest: review.decisionDigest,
      });
    }
    payload.push(jsonMember(EVOLUTION_MEMBER, evolution));
  }

  const manifest = sealManifest({ scope, engramVersion, inventories: pins, decisionDigest: review.decisionDigest }, payload);
  const zip = writeZip([{ name: MANIFEST_MEMBER, bytes: Buffer.from(canonicalBytes(manifest)) }, ...payload]);
  need(zip.status === "ok", "archive_limit");
  return zip.bytes;
}
