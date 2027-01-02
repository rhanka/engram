import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ARCHI1_DECLARATION } from "../src/ontology-guardian/archi-profile.js";

it("checks, copies, rechecks and refuses an occupied migration destination", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  const input = join(root, "source.json"), output = join(root, "current.json");
  const original = JSON.stringify(ARCHI1_DECLARATION);
  try {
    await writeFile(input, original, { mode: 0o640 });
    expect(await migrateVersions(input, { check: true })).toMatchObject({ changes: [{ action: "convert", from: "archi@1", to: "archi@0.2.0" }] });
    await expect(readFile(output)).rejects.toMatchObject({ code: "ENOENT" });
    await migrateVersions(input, { out: output });
    expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({ id: "archi@0.2.0" });
    expect(await readFile(input, "utf8")).toBe(original);
    expect(await migrateVersions(output, { check: true })).toMatchObject({ changes: [] });
    await expect(migrateVersions(input, { out: output })).rejects.toThrow(/already exists/);
    expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({ id: "archi@0.2.0" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("converts the C08–09 native diagram and retains its opaque extension", async () => {
  const { migrateNativeDiagram } = await import("../src/versions-migrate/native.js");
  const source = JSON.parse(await readFile("tests/fixtures/generic-v1-minimal-document.json", "utf8"));
  const extensions = [{ namespace: "urn:foreign", schemaVersion: "1", scope: { kind: "document" },
    validation: "preserved-unvalidated", contentHash: "b".repeat(64), source: "<raw/>" }];
  const document = { schemaVersion: { major: 1, minor: 1 }, ports: {}, resources: {}, typeDefinitions: {}, ...source, extensions };
  const target = migrateNativeDiagram(document);
  expect(target).toMatchObject({ profileRefs: ["generic@0.3.0"], schemaVersion: "0.2.0", extensions });
  expect(migrateNativeDiagram(target)).toEqual(target);
  expect(document.profileRefs).toEqual(["generic@1"]);
});

it("checks locked registry bytes and converts a directory without changing its unrelated files", async () => {
  const { canonicalBytes } = await import("../src/ontology-guardian/canonical.js");
  const { legacyArchiBootstrapColumns } = await import("../src/lineage-registry/archi-bootstrap.js");
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const { mkdir } = await import("node:fs/promises");
  const root = await mkdtemp(".tmp/versions-test-");
  const source = join(root, "source"), output = join(root, "output");
  const row = { ...legacyArchiBootstrapColumns(), pinnedRawBytes: [...new TextEncoder().encode(canonicalBytes(ARCHI1_DECLARATION))] };
  try {
    await mkdir(source);
    await writeFile(join(source, "registry.json"), JSON.stringify({ rows: [{ ...row, rawSha256: "stale" }] }));
    await expect(migrateVersions(source, { out: output })).rejects.toThrow(/locked row/);
    await expect(readFile(join(output, "registry.json"))).rejects.toMatchObject({ code: "ENOENT" });
    await writeFile(join(source, "registry.json"), JSON.stringify({ rows: [row] }));
    const payload = Buffer.from([0, 255, 13, 10]);
    await writeFile(join(source, "reference.bin"), payload);
    const successful = await migrateVersions(source, { out: output });
    expect(successful.changes).toHaveLength(1);
    expect(await readFile(join(output, "reference.bin"))).toEqual(payload);
    expect(JSON.parse(await readFile(join(output, "registry.json"), "utf8")).rows[0]).toMatchObject({ templateVersion: "0.2.0", locked: true });
    expect(await migrateVersions(output, { check: true })).toMatchObject({ changes: [] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
