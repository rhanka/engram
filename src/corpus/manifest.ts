import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { BoundArrowProfile } from "./arrow.js";
import { digestFor } from "./identity.js";
import type { CorpusShard, CorpusTables } from "./shards.js";
export class ManifestError extends Error {
  constructor(readonly code: string, detail: string) {
    super(`${detail} [${code}]`);
  }
}
const PRODUCERS = ["graphlm-local-fixture", "@sentropic/engram"];
const BYTE_VIEWS = ["synthetic-fixture", "committed-source", "prefix-redacted"];
const FEATURES = ["directed-assertion-occurrences", "exact-utf8-rendition-spans", "explicit-score-basis", "split-and-fragment-lineage", "typed-object-union"];
const ROLES = ["sources", "renditions", "entities", "entity_mappings", "mentions", "assertions",
  "evidence", "assertion_evidence", "hyperedges", "hyperedge_members", "fragments", "coverage"];
const FIXTURE_SCHEMA_SHA256 = "08c829ecdcb6c242458f719e48f3d2ba84f7bc98a1e3d957a33a9da92d509338";
export type Doc = Record<string, unknown>;
export type SealReleaseArgs = { profile: BoundArrowProfile; tables: CorpusTables; parent: string | null; producer: string; release_label: string;
  cursor_by_authority: { authority: string; cursor: string }[]; ontology: { single_valued: string[] }; source_plan: Doc; source_versions: Doc[];
  producer_versions: Doc; split_manifest: Doc; policies: Doc; lifecycle: Doc; files: CorpusShard[] };
export type SealedRelease = Omit<SealReleaseArgs, "profile" | "tables" | "parent" | "ontology" | "cursor_by_authority"> & { body: Doc; release_id: string };
const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isDigest = (v: unknown): v is string => typeof v === "string" && /^sha256:[0-9a-f]{64}$/.test(v);
const isU64 = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]*)$/.test(v) && BigInt(v) <= 18446744073709551615n;
const eqList = (a: unknown, b: readonly string[]): boolean => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);
const strsOk = (v: unknown): boolean => Array.isArray(v) && v.every(isStr) && new Set(v).size === v.length;
const digestsOk = (v: unknown): boolean => Array.isArray(v) && v.every(isDigest) && new Set(v).size === v.length;
const keysOk = (v: unknown, want: readonly string[]): v is Doc => isObj(v)
  && Object.keys(v).length === want.length && want.every((k) => Object.keys(v).includes(k));
const childDigest = (v: unknown): string => `sha256:${createHash("sha256").update(canonicalBytes(v), "utf8").digest("hex")}`;
const pkBytes = (keys: readonly string[], row: Doc): Buffer => Buffer.from(canonicalBytes(keys.map((f) => row[f])), "utf8");
function must(condition: boolean, code: string, detail: string): void {
  if (!condition) {
    throw new ManifestError(code, detail);
  }
}
export function logicalStateDigest(profile: BoundArrowProfile, tables: CorpusTables): string {
  const keyed = Object.fromEntries(profile.tables.map((table) => [table.name,
    [...(tables[table.name] ?? [])].sort((a, b) => Buffer.compare(pkBytes(table.primaryKey, a), pkBytes(table.primaryKey, b)))]));
  return digestFor("engram-corpus/logical-state/v1", keyed);
}
export function deriveProducerSchema(fixtureBytes: Buffer): Buffer {
  const hex = createHash("sha256").update(fixtureBytes).digest("hex");
  must(hex === FIXTURE_SCHEMA_SHA256, "corpus-release-schema-source", `fixture schema digest ${hex} is not the pinned 08c829ec`);
  const doc = JSON.parse(fixtureBytes.toString("utf8")) as Doc;
  const properties = doc["properties"] as Doc;
  properties["producer"] = { enum: [...PRODUCERS] };
  const policyProps = (properties["policies"] as Doc)["properties"] as Doc;
  policyProps["byte_view"] = { enum: [...BYTE_VIEWS] };
  Object.assign(doc, { $id: "urn:engram:schema:corpus-release:v1", title: "Engram corpus producer release envelope v1" });
  doc["description"] = "Engram producer envelope derived from the GraphLM fixture-release v1 schema (plan/11 P14).";
  return Buffer.from(`${JSON.stringify(doc, null, 2)}\n`, "utf8");
}
const okInput = (v: unknown): boolean => keysOk(v, ["source_ref", "uri", "tree", "blob", "raw_sha256", "dedup_clusters"])
  && isStr(v["source_ref"]) && isStr(v["uri"]) && isStr(v["tree"]) && isStr(v["blob"]) && isDigest(v["raw_sha256"]) && strsOk(v["dedup_clusters"]);
const okVersion = (v: unknown): boolean => keysOk(v, ["source_ref", "source_version", "tree", "blob"])
  && isStr(v["source_ref"]) && isStr(v["source_version"]) && isStr(v["tree"]) && isStr(v["blob"]);
const okCursor = (v: unknown): boolean => keysOk(v, ["authority", "cursor"]) && isStr(v["authority"]) && isU64(v["cursor"]);
const okFile = (v: unknown): boolean => keysOk(v, ["role", "shard", "schema_version", "path", "sha256", "bytes", "rows"]) && ROLES.includes(v["role"] as string)
  && (v["shard"] === 0 || v["shard"] === 1) && v["schema_version"] === 1 && typeof v["path"] === "string"
  && /^[a-z_]+\/shard-[01]\.arrow$/.test(v["path"]) && isDigest(v["sha256"]) && isU64(v["bytes"]) && isU64(v["rows"]);
export function checkReleaseEnvelope(envelope: unknown, tables: CorpusTables, profile: BoundArrowProfile): void {
  const doc = envelope as Doc;
  const child = (name: string): Doc => (isObj(envelope) && isObj(doc[name]) ? (doc[name] as Doc) : {});
  const body = child("body"); const plan = child("source_plan"); const pv = child("producer_versions");
  const splitDoc = child("split_manifest"); const pol = child("policies"); const cursors = (body["cursor_by_authority"] ?? []) as unknown[];
  const shape = keysOk(envelope, ["producer", "release_label", "release_id", "body", "source_plan", "source_versions",
    "producer_versions", "split_manifest", "policies", "lifecycle", "files"])
      && keysOk(body, ["schema", "scope_ref", "purpose_ref", "source_plan", "source_versions_manifest", "cursor_by_authority", "profile_digest",
        "producer_versions", "split_manifest", "policies", "logical_state_digest", "parent", "file_catalog", "required_features", "ontology", "lifecycle"])
      && PRODUCERS.includes(doc["producer"] as string) && isStr(doc["release_label"]) && isDigest(doc["release_id"])
      && body["schema"] === "engram_corpus_release_v1" && isStr(body["scope_ref"]) && isStr(body["purpose_ref"])
      && isDigest(body["source_plan"]) && isDigest(body["source_versions_manifest"]) && isDigest(body["producer_versions"]) && isDigest(body["split_manifest"])
      && isDigest(body["policies"]) && isDigest(body["profile_digest"]) && isDigest(body["logical_state_digest"]) && isDigest(body["file_catalog"])
      && (body["parent"] === null || isDigest(body["parent"])) && eqList(body["required_features"], FEATURES)
      && keysOk(body["ontology"], ["single_valued"]) && strsOk((body["ontology"] as Doc)["single_valued"])
      && Array.isArray(cursors) && cursors.every(okCursor)
      && new Set(cursors.map((c) => `${(c as Doc)["authority"]}\0${(c as Doc)["cursor"]}`)).size === cursors.length
      && keysOk(plan, ["scope_ref", "purpose_ref", "permitted_use", "family_id", "split", "cutoff_ref", "grouping", "exclusions", "inputs"])
      && ["train", "validation", "test"].includes(plan["split"] as string) && isStr(plan["cutoff_ref"]) && isStr(plan["grouping"]) && strsOk(plan["exclusions"])
      && Array.isArray(plan["inputs"]) && (plan["inputs"] as unknown[]).length > 0 && (plan["inputs"] as unknown[]).every(okInput)
      && Array.isArray(doc["source_versions"]) && (doc["source_versions"] as unknown[]).length > 0 && (doc["source_versions"] as unknown[]).every(okVersion)
      && keysOk(pv, ["producer", "derivation", "writer", "arrow"]) && isStr(pv["producer"]) && isStr(pv["derivation"])
      && isStr(pv["writer"]) && isStr(pv["arrow"])
      && keysOk(splitDoc, ["grouping", "family_id", "split", "cutoff_ref", "members"]) && isStr(splitDoc["grouping"]) && isStr(splitDoc["family_id"])
      && ["train", "validation", "test"].includes(splitDoc["split"] as string) && isStr(splitDoc["cutoff_ref"]) && strsOk(splitDoc["members"])
      && keysOk(pol, ["permitted_use", "purpose_ref", "byte_view"]) && isStr(pol["permitted_use"]) && isStr(pol["purpose_ref"])
      && BYTE_VIEWS.includes(pol["byte_view"] as string)
      && keysOk(doc["lifecycle"], ["withdrawn_assertion_ids"]) && digestsOk((doc["lifecycle"] as Doc)["withdrawn_assertion_ids"])
      && Array.isArray(doc["files"]) && (doc["files"] as unknown[]).length === 24 && (doc["files"] as unknown[]).every(okFile);
  must(shape, "corpus-release-shape", "closed envelope shape is refused");
  const paired = (doc["producer"] === "graphlm-local-fixture" && pol["byte_view"] === "synthetic-fixture")
    || (doc["producer"] === "@sentropic/engram" && pol["byte_view"] !== "synthetic-fixture");
  must(paired && pv["producer"] === doc["producer"] && body["scope_ref"] === plan["scope_ref"]
    && body["purpose_ref"] === plan["purpose_ref"] && pol["purpose_ref"] === plan["purpose_ref"]
    && pol["permitted_use"] === plan["permitted_use"] && splitDoc["grouping"] === plan["grouping"]
    && splitDoc["family_id"] === plan["family_id"] && splitDoc["split"] === plan["split"] && splitDoc["cutoff_ref"] === plan["cutoff_ref"],
    "corpus-release-plan", "producer_versions, scope_ref, purpose_ref, policies and split_manifest do not agree with source_plan");
  must(new Set((cursors as Doc[]).map((c) => c["authority"])).size === cursors.length, "corpus-release-cursor", "cursor_by_authority repeats an authority");
  const sources = [...(tables["sources"] ?? [])].sort((a, b) => Buffer.compare(pkBytes(["source_ref"], a), pkBytes(["source_ref"], b)));
  const inputs = sources.map((s) => ({ source_ref: s["source_ref"], uri: s["uri"], tree: s["tree"], blob: s["blob"],
    raw_sha256: s["raw_sha256"], dedup_clusters: s["dedup_clusters"] }));
  const versions = sources.map((s) => ({ source_ref: s["source_ref"], source_version: s["source_version"], tree: s["tree"], blob: s["blob"] }));
  const splitExpected = { grouping: plan["grouping"], family_id: plan["family_id"], split: plan["split"], cutoff_ref: plan["cutoff_ref"],
    members: sources.map((s) => s["source_ref"]) };
  must(canonicalBytes(plan["inputs"]) === canonicalBytes(inputs) && canonicalBytes(doc["source_versions"]) === canonicalBytes(versions)
    && canonicalBytes(splitDoc) === canonicalBytes(splitExpected), "corpus-release-projection",
    "source_plan inputs, source_versions and split_manifest are not the row projection");
  must(((doc["lifecycle"] as Doc)["withdrawn_assertion_ids"] as string[]).every((id) => !(tables["assertions"] ?? []).some((r) => r["assertion_id"] === id)),
    "corpus-release-lifecycle", "withdrawn_assertion_ids are present in the rows");
  must(body["profile_digest"] === profile.profileDigest, "corpus-release-profile", "profile_digest does not hash the exact descriptor");
  must(body["source_plan"] === childDigest(plan) && body["source_versions_manifest"] === childDigest(doc["source_versions"])
    && body["producer_versions"] === childDigest(doc["producer_versions"]) && body["split_manifest"] === childDigest(splitDoc)
    && body["policies"] === childDigest(doc["policies"]) && body["lifecycle"] === childDigest(doc["lifecycle"])
    && body["file_catalog"] === childDigest(doc["files"]), "corpus-release-digest", "a child commitment does not hash its child");
  must(body["logical_state_digest"] === logicalStateDigest(profile, tables)
    && doc["release_id"] === digestFor("engram-corpus/release/v1", body), "corpus-release-logical", "logical_state_digest or release_id does not match");
}
export function sealRelease(args: SealReleaseArgs): SealedRelease {
  const body: Doc = {
    schema: "engram_corpus_release_v1", scope_ref: args.source_plan["scope_ref"], purpose_ref: args.source_plan["purpose_ref"],
    source_plan: childDigest(args.source_plan), source_versions_manifest: childDigest(args.source_versions), parent: args.parent,
    producer_versions: childDigest(args.producer_versions), split_manifest: childDigest(args.split_manifest), policies: childDigest(args.policies),
    lifecycle: childDigest(args.lifecycle), file_catalog: childDigest(args.files), logical_state_digest: logicalStateDigest(args.profile, args.tables),
    profile_digest: args.profile.profileDigest, required_features: [...args.profile.descriptor.requiredFeatures],
    cursor_by_authority: args.cursor_by_authority, ontology: args.ontology,
  };
  const sealed: SealedRelease = {
    producer: args.producer, release_label: args.release_label, release_id: digestFor("engram-corpus/release/v1", body), body,
    source_plan: args.source_plan, source_versions: args.source_versions, producer_versions: args.producer_versions,
    split_manifest: args.split_manifest, policies: args.policies, lifecycle: args.lifecycle, files: args.files,
  };
  checkReleaseEnvelope(sealed, args.tables, args.profile);
  return sealed;
}
export function stageSealedRelease(finalDir: string, build: (stagingDir: string) => void): void {
  const target = resolve(finalDir);
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), `.${basename(target)}.staging-`));
  try {
    build(staging);
    renameSync(staging, target);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}
