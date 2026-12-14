/** F7 — repo-knowledge@0.1.0: exact timing coordinates and file checksums; legacy repo-knowledge@1 untouched. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { canonicalTimingSchemaVersion, loadRepoKnowledgeNativeRelease, validateEngramMapping, validateRepoKnowledgeProfile, validateTimingSchemas } from "../src/repo-knowledge-contract.js";

const root = new URL("../profiles/repo-knowledge/", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");
const sha256 = (path: string): string => createHash("sha256").update(read(path), "utf8").digest("hex");
const native = JSON.parse(read("0.1.0/manifest.json")) as { schemaVersions: Record<string, string>; files: { path: string; sha256: string }[] };
const legacy = JSON.parse(read("1/manifest.json")) as { schemaVersions: Record<string, number>; files: { path: string; sha256: string }[] };
const published = loadRepoKnowledgeNativeRelease(read);
const LEGACY_MANIFEST_SHA256 = "e46ec547f5c3ec5747a4a7085dbbf06526c6fa90fadbf080730d52fc2144fc98";

it("exposes every frozen timing schema at its exact 0.1.0 coordinate", () => {
  expect(published.ok).toBe(true);
  if (!published.ok) return;
  expect(Object.keys(native.schemaVersions)).toEqual(Object.keys(legacy.schemaVersions));
  for (const key of Object.keys(legacy.schemaVersions)) {
    const coordinate = `engram.time-reference/${key}/0.1.0`;
    expect([native.schemaVersions[key], published.resolve(key)]).toEqual([coordinate, { ok: true, version: coordinate }]);
  }
  const literals = Object.values(JSON.parse(read("1/timing.schema.json")) as Record<string, { properties: { schema: { const: string } } }>).map((schema) => schema.properties.schema.const);
  expect(literals.map(canonicalTimingSchemaVersion).every((coordinate) => coordinate !== null && Object.values(native.schemaVersions).includes(coordinate))).toBe(true);
  expect([canonicalTimingSchemaVersion("engram.time-reference/cohort/2"), published.resolve("cohort/1")]).toEqual([null, { ok: false, code: "unknown-schema" }]);
});
it("pins every frozen file to its preserved checksum and keeps legacy validation", () => {
  expect(native.files.map(({ path }) => path)).toEqual(legacy.files.map(({ path }) => path));
  for (const { path, sha256: digest } of native.files) {
    expect([legacy.files.find((entry) => entry.path === path)?.sha256, sha256(`1/${path}`)]).toEqual([digest, digest]);
  }
  expect(sha256("1/manifest.json")).toBe(LEGACY_MANIFEST_SHA256);
  expect(validateRepoKnowledgeProfile(JSON.parse(read("1/profile.json"))).ok).toBe(true);
  expect(validateTimingSchemas(JSON.parse(read("1/timing.schema.json"))).ok).toBe(true);
  expect(validateEngramMapping(JSON.parse(read("1/engram-mapping.json"))).ok).toBe(true);
  expect(new Set(Object.values(legacy.schemaVersions))).toEqual(new Set([1]));
  expect(validateRepoKnowledgeProfile({ id: "repo-knowledge", version: "0.1.0" }).errors.map(({ code }) => code)).toContain("bad-profile-version");
});
it("refuses a wrong patch, digest, coordinate or frozen bytes with a closed code and never throws", () => {
  const over = (from: string, to: string) => (path: string) => (path === "0.1.0/manifest.json" ? read(path).replace(from, to) : read(path));
  const pins = [['"version": "0.1.0"', '"version": "0.1.1"'], ['"version": "0.1.0"', '"version": "1"'], ["engram.time-reference/cohort/0.1.0", "engram.time-reference/cohort/1"], ['"repo-knowledge"', '"other"']];
  for (const [from, to] of pins) expect(loadRepoKnowledgeNativeRelease(over(from, to))).toEqual({ ok: false, code: "pin-mismatch" });
  const drifted = [over(LEGACY_MANIFEST_SHA256, "0".repeat(64)), (path: string) => (path === "1/timing.schema.json" ? `${read(path)} ` : read(path))];
  for (const source of drifted) expect(loadRepoKnowledgeNativeRelease(source)).toEqual({ ok: false, code: "digest-mismatch" });
  expect(loadRepoKnowledgeNativeRelease(() => "{")).toEqual({ ok: false, code: "invalid-manifest" });
  expect(() => loadRepoKnowledgeNativeRelease(() => { throw new Error("unreadable"); })).not.toThrow();
});
