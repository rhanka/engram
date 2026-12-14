/** F7 — repo-knowledge@0.1.0: exact timing coordinates and file checksums; legacy repo-knowledge@1 untouched. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { canonicalTimingSchemaVersion, loadRepoKnowledgeNativeRelease, validateEngramMapping, validateRepoKnowledgeProfile, validateTimingSchemas } from "../src/repo-knowledge-contract.js";
const read = (path: string): string => readFileSync(new URL(path, new URL("../profiles/repo-knowledge/", import.meta.url)), "utf8");
const sha256 = (path: string): string => createHash("sha256").update(read(path), "utf8").digest("hex");
const LEGACY_MANIFEST_SHA256 = "e46ec547f5c3ec5747a4a7085dbbf06526c6fa90fadbf080730d52fc2144fc98";
const PUBLISHED_COORDINATES: Record<string, string> = {
  timing: "engram.time-reference/timing/0.1.0", "collection-manifest": "engram.time-reference/collection-manifest/0.1.0", "pull-request-timing": "engram.time-reference/pull-request-timing/0.1.0", "ci-check-batch": "engram.time-reference/ci-check-batch/0.1.0", cohort: "engram.time-reference/cohort/0.1.0", "quantile-set": "engram.time-reference/quantile-set/0.1.0", "timing-series": "engram.time-reference/timing-series/0.1.0", "timing-estimate": "engram.time-reference/timing-estimate/0.1.0",
  "timing-budget": "engram.time-reference/timing-budget/0.1.0", "delivery-milestones": "engram.time-reference/delivery-milestones/0.1.0", "installation-receipt": "engram.time-reference/installation-receipt/0.1.0", "committed-export": "engram.time-reference/committed-export/0.1.0", "figure-provenance": "engram.time-reference/figure-provenance/0.1.0", "review-wave-manifest": "engram.time-reference/review-wave-manifest/0.1.0", "review-rounds-actual": "engram.time-reference/review-rounds-actual/0.1.0",
};
const LEGACY_SCHEMA_LITERALS = [
  "engram.time-reference/collection-manifest/1", "engram.time-reference/pull-request-timing/1", "engram.time-reference/ci-check-batch/1", "engram.time-reference/cohort/1", "engram.time-reference/quantile-set/1", "engram.time-reference/timing-series/1", "engram.time-reference/timing-estimate/1",
  "engram.time-reference/timing-budget/1", "engram.time-reference/figure-provenance/1", "engram.time-reference/delivery-milestones/1", "engram.time-reference/installation-receipt/1", "engram.time-reference/committed-export/1", "engram.time-reference/review-wave-manifest/1", "engram.time-reference/review-rounds-actual/1",
] as const;
const FROZEN_FILES = [["profile.json", "ce83e7c0605d675453cd8e03ae81bafd92af75a8a0dc9cce6b820ae305658e04"], ["timing.schema.json", "6721c5b8c8c832a5788d6fc7139395e48d77f335da74846560877ff2fa62cb24"], ["engram-mapping.json", "8ad522b49a085e0c585dc5b8ad24b5926d1ed6729e1d820e5179ef706aca2de8"]] as const;
const [native, legacy] = [JSON.parse(read("0.1.0/manifest.json")), JSON.parse(read("1/manifest.json"))] as [{ schemaVersions: Record<string, string>; files: { path: string; sha256: string }[] }, { schemaVersions: Record<string, number>; files: { path: string; sha256: string }[] }];

it("exposes every frozen timing schema at its exact 0.1.0 coordinate", () => {
  const published = loadRepoKnowledgeNativeRelease(read);
  expect(published.ok).toBe(true);
  if (!published.ok) return;
  expect([native.schemaVersions, published.coordinates, Object.keys(legacy.schemaVersions)]).toEqual([PUBLISHED_COORDINATES, PUBLISHED_COORDINATES, Object.keys(PUBLISHED_COORDINATES)]);
  for (const [key, coordinate] of Object.entries(PUBLISHED_COORDINATES)) expect([published.resolve(key), legacy.schemaVersions[key], canonicalTimingSchemaVersion(`engram.time-reference/${key}/1`)]).toEqual([{ ok: true, version: coordinate }, 1, coordinate]);
  const literals = Object.values(JSON.parse(read("1/timing.schema.json")) as Record<string, { properties: { schema: { const: string } } }>).map((schema) => schema.properties.schema.const);
  expect(literals).toEqual([...LEGACY_SCHEMA_LITERALS]);
  expect([canonicalTimingSchemaVersion("engram.time-reference/cohort/2"), canonicalTimingSchemaVersion("engram.time-reference/nonexistent/1"), published.resolve("cohort/1")]).toEqual([null, null, { ok: false, code: "unknown-schema" }]);
});
it("pins every frozen file to its preserved checksum and keeps legacy validation", () => {
  const expectedFiles = FROZEN_FILES.map(([path, digest]) => ({ path, sha256: digest }));
  expect([native.files, legacy.files]).toEqual([expectedFiles, expectedFiles]);
  for (const [path, digest] of FROZEN_FILES) expect(sha256(`1/${path}`)).toBe(digest);
  expect(sha256("1/manifest.json")).toBe(LEGACY_MANIFEST_SHA256);
  expect([validateRepoKnowledgeProfile(JSON.parse(read("1/profile.json"))).ok, validateTimingSchemas(JSON.parse(read("1/timing.schema.json"))).ok, validateEngramMapping(JSON.parse(read("1/engram-mapping.json"))).ok]).toEqual([true, true, true]);
  expect(validateRepoKnowledgeProfile({ id: "repo-knowledge", version: "0.1.0" }).errors.map(({ code }) => code)).toContain("bad-profile-version");
});
it("refuses a wrong patch, pin, coordinate, digest or frozen bytes with a closed code and never throws", () => {
  const patchManifest = (mutate: (m: Record<string, any>) => void) => (path: string) => { if (path !== "0.1.0/manifest.json") return read(path); const m = JSON.parse(read(path)) as Record<string, any>; mutate(m); return JSON.stringify(m); };
  const over = (from: string, to: string) => (path: string) => (path === "0.1.0/manifest.json" ? read(path).replace(from, to) : read(path));
  const pins = [['"version": "0.1.0"', '"version": "0.1.1"'], ['"version": "0.1.0"', '"version": "1"'], ["engram.time-reference/cohort/0.1.0", "engram.time-reference/cohort/1"], ['"repo-knowledge"', '"other"']];
  for (const [from, to] of pins) expect(loadRepoKnowledgeNativeRelease(over(from, to))).toEqual({ ok: false, code: "pin-mismatch" });
  const badPins = [(m: Record<string, any>) => { m.predecessor.ref = "1"; }, (m: Record<string, any>) => { m.predecessor.ref = ["repo-knowledge@1"]; }, (m: Record<string, any>) => { m.nativePin.version = ["0.1.0"]; }, (m: Record<string, any>) => { m.predecessor.artifactVersion = "1.0.1"; }, (m: Record<string, any>) => { m.predecessor.mappingVersion = "1.0.1"; }, (m: Record<string, any>) => { delete m.predecessor.artifactVersion; }, (m: Record<string, any>) => { delete m.predecessor.mappingVersion; }];
  for (const mutate of badPins) expect(loadRepoKnowledgeNativeRelease(patchManifest(mutate))).toEqual({ ok: false, code: "pin-mismatch" });
  const drifted = [over(LEGACY_MANIFEST_SHA256, "0".repeat(64)), patchManifest((m) => { m.nativePin.contentDigest = "0".repeat(64); }), (path: string) => (path === "1/timing.schema.json" ? `${read(path)} ` : read(path))];
  for (const source of drifted) expect(loadRepoKnowledgeNativeRelease(source)).toEqual({ ok: false, code: "digest-mismatch" });
  expect(loadRepoKnowledgeNativeRelease(() => "{")).toEqual({ ok: false, code: "invalid-manifest" });
  expect(() => loadRepoKnowledgeNativeRelease(() => { throw new Error("unreadable"); })).not.toThrow();
});
