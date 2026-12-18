import { isUtf8 } from "node:buffer";
import { isUint8Array } from "node:util/types";
import { canonicalBytes, parseCanonicalJsonObject } from "../ontology-guardian/canonical.js";
import { READ_BOUNDS } from "../diagram-pivot/bounds.js";
import { readZip } from "../diagram-pivot/zip-read.js";
import { writeZip, type ZipWriteEntry } from "../diagram-pivot/zip-write.js";
import { archiveAliases, archiveLinkAlignments } from "./archive-alignments.js";
import { ontologyPayload } from "./archive-ontology.js";
import {
  ARCHIVE_SCHEMA, ArchiveRefusal, EVOLUTION_MEMBER, MANIFEST_MEMBER, ONTOLOGY_MEMBER, need,
  type ArchiveManifest, type OfflineArchive,
} from "./archive-types.js";
import { digestText, evolutionPayload, inventories, safeText, versionText } from "./archive-validation.js";
import { sealManifest, sha256Bytes, type PayloadMember } from "./archive-wire.js";
import { EvolutionRefusal, verifyArchivedEvolution } from "./evolution.js";

const byteLength = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "byteLength")!.get!;

function readJson(entry: ZipWriteEntry): Record<string, unknown> {
  need(isUtf8(entry.bytes), "noncanonical_json");
  const result = parseCanonicalJsonObject(Buffer.from(entry.bytes).toString("utf8"));
  need(result.ok, "noncanonical_json");
  return result.value;
}

function readManifest(entry: ZipWriteEntry, payload: readonly PayloadMember[]): ArchiveManifest {
  const value = readJson(entry);
  need(value.schema === ARCHIVE_SCHEMA, "unsupported_schema");
  const { scope, engramVersion, decisionDigest } = value as unknown as ArchiveManifest;
  need(safeText(scope) && versionText(engramVersion) && digestText(decisionDigest), "invalid_manifest");
  let pins: ArchiveManifest["inventories"];
  try {
    pins = inventories(structuredClone(value.inventories));
  } catch (error) {
    if (error instanceof ArchiveRefusal) throw new ArchiveRefusal("invalid_manifest");
    throw new ArchiveRefusal("internal_error");
  }
  const manifest = sealManifest({ scope, engramVersion, decisionDigest, inventories: pins }, payload);
  need(value.archiveDigest === manifest.archiveDigest, "digest_mismatch");
  need(canonicalBytes(value) === canonicalBytes(manifest), "invalid_manifest");
  return manifest;
}

/**
 * Verifies and opens an offline archive. `archiveDigest` is an unkeyed SHA-256 (integrity only,
 * not authenticity); only an out-of-band `expectedSha256` pin (64 lowercase hex characters)
 * authenticates the exact ZIP bytes, including its manifest.
 */
export function readOfflineArchive(bytes: Uint8Array, expectedSha256?: string): OfflineArchive {
  need(isUint8Array(bytes), "unreadable_zip");
  need(byteLength.call(bytes) <= READ_BOUNDS.file.bytes, "read_limit");
  need(expectedSha256 === undefined || digestText(expectedSha256), "invalid_pin");
  let snapshot: Uint8Array;
  try { snapshot = new Uint8Array(bytes); }
  catch { throw new ArchiveRefusal("unreadable_zip"); }
  need(expectedSha256 === undefined || expectedSha256 === sha256Bytes(snapshot), "digest_mismatch");
  const zip = readZip(snapshot);
  need(zip.status === "ok", "unreadable_zip");
  const { entries } = zip;
  const names = entries.map(entry => entry.name).join("\0");
  const base = [MANIFEST_MEMBER, ONTOLOGY_MEMBER].join("\0");
  need(names === base || names === base + "\0" + EVOLUTION_MEMBER, "member_layout");
  const payload = entries.slice(1) as PayloadMember[];
  const manifest = readManifest(entries[0]!, payload);
  // A readable STORED ZIP with these fixed names and bounds always fits the canonical writer.
  const canonicalZip = writeZip(entries);
  need(Buffer.from(snapshot).equals(Buffer.from((canonicalZip as { bytes: Uint8Array }).bytes)), "noncanonical_zip");

  const raw = readJson(payload[0]!);
  const rawEvolution = payload[1] && readJson(payload[1]);
  try {
    const ontology = {
      ...ontologyPayload(structuredClone(raw), manifest.inventories, true),
      aliases: archiveAliases(structuredClone(raw.aliases), manifest.inventories),
      linkAlignments: archiveLinkAlignments(structuredClone(raw.linkAlignments), manifest.inventories),
    };
    need(Buffer.from(payload[0]!.bytes).equals(Buffer.from(canonicalBytes(ontology))));
    if (rawEvolution === undefined) return { manifest, ontology };
    const evolution = evolutionPayload(rawEvolution);
    if (evolution.graph !== undefined) {
      evolution.graph = verifyArchivedEvolution(evolution.graph, evolution.snapshots, {
        ontology, inventories: manifest.inventories, decisionDigest: manifest.decisionDigest,
      });
    }
    need(Buffer.from(payload[1]!.bytes).equals(Buffer.from(canonicalBytes(evolution))));
    return { manifest, ontology, evolution };
  } catch (error) {
    if (error instanceof EvolutionRefusal && (error.code === "integrity_failure" || error.code === "unsupported_version")) {
      throw error;
    }
    if (error instanceof ArchiveRefusal || error instanceof EvolutionRefusal) {
      throw new ArchiveRefusal("invalid_archived_content");
    }
    throw new ArchiveRefusal("internal_error");
  }
}
