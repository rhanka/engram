// L04 replay releases (plan/11 P18; GC:47). Production adapter: `pack-corpus.mjs --replays` runs it standalone and
// `--assemble` runs it before publishing release A, so both delivered replays are written and validated by delivery
// code, never by the test harness. It writes and reads only through the derived installed writer's surface — the
// installed corpus bundle's own primitive implementations — and refuses any release whose shards, release id or
// logical digest differ from the committed L04 expectation.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const LABELS = ["A", "B"];
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const ENVELOPE = ["producer", "release_label", "release_id", "body", "source_plan", "source_versions", "producer_versions", "split_manifest", "policies", "lifecycle", "files"];
const sha = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const refuse = (detail) => { throw new Error(`l04 replay: ${detail}`); };
const files = (dir, base = dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => { const path = join(dir, entry.name); return entry.isDirectory() ? files(path, base) : [relative(base, path).split(sep).join("/")]; });

/** The committed L04 graph: the rows both releases replay, and the envelope facts and digests they are held to. */
export function readL04Golden(goldenPath) {
  if (!existsSync(goldenPath)) refuse(`${goldenPath} is missing`);
  const doc = readJson(goldenPath);
  const out = {};
  for (const label of LABELS) {
    const entry = doc.releases?.[label];
    if (!entry || !entry.manifest || !entry.rows) refuse(`${goldenPath} carries no release ${label}`);
    const manifest = entry.manifest;
    for (const field of ENVELOPE) if (manifest[field] === undefined) refuse(`release ${label} carries no ${field}`);
    if (manifest.release_label !== label) refuse(`release ${label} is labelled ${manifest.release_label}`);
    const logical = manifest.body.logical_state_digest;
    if (!DIGEST.test(manifest.release_id) || !DIGEST.test(logical)) refuse(`release ${label} carries no pinned release id and logical digest`);
    if (!Array.isArray(manifest.files) || manifest.files.length === 0) refuse(`release ${label} pins no shard`);
    for (const file of manifest.files) if (typeof file.path !== "string" || typeof file.sha256 !== "string") refuse(`release ${label} pins a shard without path and sha256`);
    if (Object.keys(entry.rows).length === 0) refuse(`release ${label} replays no table`);
    out[label] = entry;
  }
  return out;
}

/** The seal inputs of one release: the committed envelope facts, the shards just written, and the parent release. */
function sealArgs(manifest, shards, parent) {
  return { parent, producer: manifest.producer, release_label: manifest.release_label,
    cursor_by_authority: manifest.body.cursor_by_authority, ontology: manifest.body.ontology, source_plan: manifest.source_plan,
    source_versions: manifest.source_versions, producer_versions: manifest.producer_versions, split_manifest: manifest.split_manifest,
    policies: manifest.policies, lifecycle: manifest.lifecycle, files: shards };
}

function deliver(writer, profile, entry, dir, parent) {
  const shards = writer.writeCorpusShards(profile, dir, entry.rows);
  const tables = writer.decodeCorpusTables(profile, dir, shards);
  const sealed = writer.sealRelease({ ...sealArgs(entry.manifest, shards, parent), profile, tables });
  writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(sealed, null, 2)}\n`);
  return sealed;
}

/** Every shard's bytes, the release id and the logical digest of both delivered replays, against the pinned graph. */
export function validateL04Replays({ writer, profile, target, goldenPath }) {
  const golden = readL04Golden(goldenPath);
  const validated = {};
  for (const label of LABELS) {
    const dir = join(target, label);
    const manifestPath = join(dir, "manifest.json");
    if (!existsSync(manifestPath)) refuse(`${manifestPath} is missing; both replays are written before a delivery completes`);
    const manifest = readJson(manifestPath);
    const pinned = golden[label].manifest;
    if (manifest.release_label !== label || manifest.producer !== pinned.producer) refuse(`replay ${label} is not the committed producer and label`);
    const onDisk = files(dir).filter((path) => path !== "manifest.json").sort();
    const named = manifest.files.map((file) => file.path).sort();
    if (onDisk.join("\n") !== named.join("\n")) refuse(`replay ${label}: the shards on disk [${onDisk}] are not the manifest's [${named}]`);
    if (manifest.files.length !== pinned.files.length) refuse(`replay ${label} holds ${manifest.files.length} shards, the committed release ${pinned.files.length}`);
    for (const file of manifest.files) {
      if (typeof file.path !== "string" || !DIGEST.test(file.sha256)) refuse(`replay ${label}: ${file.path} carries no sha256`);
      const bytes = readFileSync(join(dir, file.path));
      if (bytes.length !== Number(file.bytes)) refuse(`replay ${label}: ${file.path} holds ${bytes.length} bytes, its catalogue ${file.bytes}`);
      if (sha(bytes) !== file.sha256) refuse(`replay ${label}: ${file.path} on disk is ${sha(bytes)}, its catalogue ${file.sha256}`);
      const pin = pinned.files.find((expected) => expected.path === file.path);
      if (!pin) refuse(`replay ${label}: ${file.path} is not one of the committed L04 shards`);
      if (pin.sha256 !== file.sha256 || Number(pin.bytes) !== Number(file.bytes)) refuse(`replay ${label}: ${file.path} is ${file.sha256}, the committed shard ${pin.sha256}`);
    }
    const tables = writer.decodeCorpusTables(profile, dir, manifest.files);
    const logical = writer.logicalStateDigest(profile, tables);
    if (logical !== manifest.body.logical_state_digest) refuse(`replay ${label}: the shards digest to ${logical}, the manifest carries ${manifest.body.logical_state_digest}`);
    if (logical !== pinned.body.logical_state_digest) refuse(`replay ${label}: the shards digest to ${logical}, the committed L04 release to ${pinned.body.logical_state_digest}`);
    const parent = label === "A" ? null : validated.A.release_id;
    const resealed = writer.sealRelease({ ...sealArgs(manifest, manifest.files, parent), profile, tables });
    if (resealed.release_id !== manifest.release_id) refuse(`replay ${label}: the delivered shards seal to ${resealed.release_id}, the manifest carries ${manifest.release_id}`);
    if (resealed.release_id !== pinned.release_id) refuse(`replay ${label}: the delivered shards seal to ${resealed.release_id}, the committed L04 release is ${pinned.release_id}`);
    if (manifest.body.parent !== pinned.body.parent) refuse(`replay ${label}: parent ${manifest.body.parent} is not the committed ${pinned.body.parent}`);
    if (manifest.body.parent !== parent) refuse(`replay ${label}: parent ${manifest.body.parent} is not release ${parent}`);
    validated[label] = { manifest, tables, release_id: resealed.release_id, logical_state_digest: logical };
  }
  return validated;
}

/** Write both replays through the installed writer when they are absent, then validate the delivered ones. */
export function replayL04Releases({ writer, profile, target, goldenPath }) {
  const golden = readL04Golden(goldenPath);
  const sealed = {};
  for (const label of LABELS) {
    const dir = join(target, label);
    const parent = label === "A" ? null : sealed.A.release_id;
    sealed[label] = existsSync(join(dir, "manifest.json")) ? readJson(join(dir, "manifest.json")) : deliver(writer, profile, golden[label], dir, parent);
  }
  return validateL04Replays({ writer, profile, target, goldenPath });
}
