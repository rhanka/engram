import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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

it("skips its file and folder manifests during folder checks and refuses to copy them", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    const work = join(root, "work"), sub = join(work, "sub"), copy = join(work, "sub-copy");
    const source = join(work, "source.json"), current = join(work, "current.json");
    const out = join(root, "work-copy");
    await mkdir(sub, { recursive: true });
    await writeFile(source, JSON.stringify(ARCHI1_DECLARATION));
    await writeFile(join(sub, "source.json"), JSON.stringify(ARCHI1_DECLARATION));
    await migrateVersions(source, { out: current });
    await migrateVersions(sub, { out: copy });

    expect(await migrateVersions(work, { check: true })).toMatchObject({ changes: [{ path: "source.json" }, { path: join("sub", "source.json") }] });
    expect(await migrateVersions(copy, { check: true })).toMatchObject({ changes: [] });
    for (const [folder, destination] of [[work, out], [copy, join(work, "another-copy")]] as const) {
      await expect(migrateVersions(folder, { out: destination })).rejects.toThrow(/migration manifest.*--check.*original source/i);
      await expect(readFile(destination)).rejects.toMatchObject({ code: "ENOENT" });
    }
    await writeFile(join(copy, ".engram-versions-migration.json"), JSON.stringify({ schema: "engram:unsupported" }));
    await expect(migrateVersions(copy, { check: true })).rejects.toThrow(/Unsupported Engram input \(engram:unsupported\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("checks incomplete migration markers above files and subfolders", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    const source = join(root, "source"), output = join(root, "output");
    const sub = join(output, "sub"), file = join(sub, "document.json");
    await mkdir(join(source, "sub"), { recursive: true });
    await writeFile(join(source, "sub", "document.json"), JSON.stringify(ARCHI1_DECLARATION));
    await migrateVersions(source, { out: output });
    await writeFile(output + ".engram-versions-incomplete", "");
    expect(await migrateVersions(file, { check: true })).toMatchObject({ changes: [] });
    await rm(join(output, ".engram-versions-migration.json"));
    await expect(migrateVersions(file, { check: true })).rejects.toThrow(/Incomplete migration.*output/);
    await expect(migrateVersions(sub, { check: true })).rejects.toThrow(/Incomplete migration.*output/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("refuses Archi JSON sources whose relation endpoints are out of order", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    await cp("tests/fixtures/archi/joint-r2", root, { recursive: true });
    const path = join(root, "document.json");
    const document = JSON.parse(await readFile(path, "utf8"));
    const relation = Object.values<{ endpoints: unknown[] }>(document.relations)[0]!;
    relation.endpoints.reverse();
    await writeFile(path, JSON.stringify(document));
    await expect(migrateVersions(root, { check: true })).rejects.toThrow(/endpoints must follow declared role order/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("requires the generic profile pin for an Archi JSON legend", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    await cp("tests/fixtures/archi/joint-r2", root, { recursive: true });
    const path = join(root, "view-specs", "roles.json");
    const view = JSON.parse(await readFile(path, "utf8"));
    const tint = JSON.parse(await readFile("tests/fixtures/archi/joint-r2-teintes/view-specs/roles-teintes.json", "utf8"));
    await writeFile(path, JSON.stringify({ ...view, legend: tint.legend }));
    await expect(migrateVersions(root, { check: true })).rejects.toThrow(/legend requires.*generic.*pin/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("checks locked registry bytes and converts a directory without changing its unrelated files", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  const source = join(root, "source"), output = join(root, "output");
  const frozen = JSON.parse(await readFile("tests/fixtures/archi-1.0.0-locked-row.json", "utf8"));
  const row = { ...frozen, pinnedRawBytes: [...Buffer.from(frozen.pinnedRawBytes)] };
  try {
    await mkdir(source);
    await writeFile(join(source, "registry.json"), JSON.stringify({ rows: [{ ...row, rawSha256: "sha256:" + "0".repeat(64) }] }));
    await expect(migrateVersions(source, { out: output })).rejects.toThrow(/rawSha256/);
    await expect(readFile(join(output, "registry.json"))).rejects.toMatchObject({ code: "ENOENT" });
    await writeFile(join(source, "registry.json"), JSON.stringify({ rows: [row] }));
    const payload = Buffer.from([0, 255, 13, 10]);
    await writeFile(join(source, "reference.bin"), payload);
    const successful = await migrateVersions(source, { out: output });
    expect(successful.changes).toHaveLength(1);
    expect(await readFile(join(output, "reference.bin"))).toEqual(payload);
    expect(JSON.parse(await readFile(join(output, "registry.json"), "utf8")).rows[0]).toMatchObject({ templateVersion: "0.2.0", locked: true });
    expect(await migrateVersions(output, { check: true })).toMatchObject({ changes: [] });
    const migrated = JSON.parse(await readFile(join(output, "registry.json"), "utf8")).rows[0];
    const second = join(root, "second");
    for (const dependency of [
      { pinnedRawBytes: [...Buffer.from('{"pin":"archi@1"}')] },
      { parentPin: row.templateDigestSha256.slice(7) },
      { composedLineagePins: [{ lineage: "archi", templateId: "archi", templateVersion: "1.0.0" }] },
    ]) {
      await writeFile(join(output, "registry.json"), JSON.stringify({ rows: [migrated, {
        ...migrated, lineage: "engram", templateId: "example", ...dependency,
      }] }));
      await expect(migrateVersions(output, { out: second })).rejects.toThrow(/rows.*example.*dependent requires reissue/);
    }
    await writeFile(join(output, "registry.json"), JSON.stringify({ rows: [migrated, {
      ...migrated, lineage: "engram", templateId: "example", rawSha256: "sha256:" + "0".repeat(64),
    }] }));
    await expect(migrateVersions(output, { out: second })).rejects.toThrow(/rows.*rawSha256/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("refuses signed workbooks and unknown Engram files before creating an output", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  const source = join(root, "source"), output = join(root, "output");
  try {
    await mkdir(source);
    await writeFile(join(source, "archi.json"), JSON.stringify(ARCHI1_DECLARATION));
    const extra = join(source, "extra.json");
    for (const claim of ["signature", "signatures", "seal"]) {
      await writeFile(extra, JSON.stringify({ tabs: [{ name: "test", rows: [] }], [claim]: [] }));
      await expect(migrateVersions(source, { out: output })).rejects.toThrow(/extra.json: proof-reissue-required/);
    }
    await writeFile(extra, JSON.stringify({ mappingId: "unknown" }));
    await expect(migrateVersions(source, { out: output })).rejects.toThrow(/extra.json.*mappingId/);
    await expect(readFile(output)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.skipIf(process.platform === "win32")("allows a symlinked parent and publishes the file manifest last", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    await mkdir(join(root, "actual"));
    await symlink("actual", join(root, "alias"), "dir");
    const source = join(root, "alias", "source.json"), output = join(root, "alias", "output.json");
    await writeFile(source, JSON.stringify(ARCHI1_DECLARATION));
    const result = await migrateVersions(source, { out: output });
    expect(result).toMatchObject({ manifest: expect.stringMatching(/output\.json\.engram-versions-migration\.json$/) });
    await expect(migrateVersions(output, { out: source })).rejects.toThrow(/exists/);
    const incomplete = join(root, "alias", "incomplete.json");
    await writeFile(incomplete, await readFile(output));
    await writeFile(incomplete + ".engram-versions-incomplete", "");
    await expect(migrateVersions(incomplete, { check: true })).rejects.toThrow(/incomplete migration/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("converts the frozen OpenERP declaration and a complete Archi folder", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  const source = join(root, "source"), output = join(root, "output");
  try {
    await cp("tests/fixtures/archi/joint-r2", source, { recursive: true });
    const fixture = JSON.parse(await readFile("tests/fixtures/openerp/p1-7-baseline.json", "utf8"));
    await writeFile(join(source, "openerp.json"), JSON.stringify(fixture.profile));
    await migrateVersions(source, { out: output });
    const manifest = JSON.parse(await readFile(join(output, "manifest.json"), "utf8"));
    expect(manifest).toMatchObject({ format: "engram.archi-manifest/0.1.0", profilePins: [{
      id: "archi", version: "0.2.0", contentDigest: "cc9a011c5a3f9186137ee7c838f2592b9131e8c98aef86fdbe4a0cc1f4104587",
    }] });
    expect(JSON.parse(await readFile(join(output, "openerp.json"), "utf8"))).toMatchObject({ id: "openerp", version: "0.1.0" });
    expect(await migrateVersions(output, { check: true })).toMatchObject({ changes: [] });
    await expect(migrateVersions(join(source, manifest.views[0]), { check: true })).rejects.toThrow(/requires its verified manifest/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("checks historical OpenERP mappings and refuses live database input", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    const input = join(root, "mapping.json"), output = join(root, "current.json");
    await writeFile(input, JSON.stringify({ mappingId: "openerp-odoo", version: "1", entries: [],
      contentDigest: "b4eea21d5984a6b968b3d0cde2c21d482615b35ab416eb74e4d2997a7df283e7" }));
    await migrateVersions(input, { out: output });
    expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({
      mappingId: "openerp-odoo", version: "0.1.0",
      contentDigest: "af1922e253f67f4c3bbfffa7315135d9eebac6a9fee5577e63a202f08fab77a9",
    });
    await writeFile(join(root, "live.sqlite"), "SQLite format 3\0");
    await expect(migrateVersions(join(root, "live.sqlite"), { check: true })).rejects.toThrow(/live.sqlite.*export a JSON registry copy/);
    await expect(migrateVersions("postgresql://localhost/example", { check: true })).rejects.toThrow(/PostgreSQL.*export a JSON registry copy/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("requires and applies explicit ArchiMate and UML mappings", async () => {
  const { migrateVersions } = await import("../src/versions-migrate/index.js");
  const root = await mkdtemp(".tmp/versions-test-");
  try {
    const mappingFile = join(root, "mapping.json");
    await writeFile(mappingFile, JSON.stringify({
      archimate: { entityTypes: {
        "entity:actor": "business-actor",
        "entity:process": "business-process",
        "entity:component": "application-component",
      } },
      uml: { stereotypes: { entity: "entity:stereotype-entity" } },
    }));
    for (const profile of ["archimate", "uml"]) {
      const { document } = JSON.parse(await readFile(`tests/fixtures/pinned-sources/${profile}-skeleton-document.json`, "utf8"));
      if (profile === "uml") document.entities["entity:stereotype-entity"] = {
        id: "entity:stereotype-entity", profile: "uml@1", type: "stereotype",
        attributes: { name: { kind: "text", value: "entity" },
          extends: { kind: "collection", items: [{ kind: "text", value: "class" }] } },
      };
      const source = join(root, profile + ".json"), output = join(root, profile + "-current.json");
      await writeFile(source, JSON.stringify(document));
      await expect(migrateVersions(source, { check: true })).rejects.toThrow(/explicit.*mapping/);
      await migrateVersions(source, { out: output, mappingFile });
      expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({ profileRefs: [profile + "@0.3.0"] });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
