import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { packEngramTarball, verifyEngramTarball } from "../../scripts/corpus-kit-registry.mjs";
import { writeKitInventory } from "../../scripts/corpus-kit.mjs";

const version = "1.2.3";
const fixture = (version: string) => new URL(`../fixtures/corpus/kit-registry/engram-${version}.tgz`, import.meta.url);
const tarball = readFileSync(fixture(version));
const metadata = {
  "dist.integrity": "sha512-CoO3OdHxyioeniKZs+QsO12iMtx0EbQWiomi/QTRTLXQbnvLgymwV8YYDI4b8wzvV/5i0LddksSy9HSx/OOFVw==",
  "dist.shasum": "e78b013427733e1262b2a20f213ab386c4b6f2e8",
};
const registry = { source: "registry", version, integrity: metadata["dist.integrity"], shasum: metadata["dist.shasum"] };

it("accepts the exact tarball described by the registry", () => {
  expect(verifyEngramTarball(tarball, metadata, version)).toEqual(registry);
});

it("refuses a tarball with a modified byte", () => {
  const modified = Buffer.from(tarball);
  modified[0] ^= 1;
  expect(() => verifyEngramTarball(modified, metadata, version)).toThrow(/mismatch: dist\.integrity .*dist\.shasum/);
});

it("refuses a tarball from another release", () => {
  const other = readFileSync(fixture("1.2.4"));
  expect(() => verifyEngramTarball(other, metadata, version)).toThrow(/@sentropic\/engram@1\.2\.3 registry tarball mismatch/);
});

it.each(["dist.integrity", "dist.shasum"] as const)("requires %s even when the other digest matches", (field) => {
  expect(() => verifyEngramTarball(tarball, { ...metadata, [field]: "invalid" }, version)).toThrow(`mismatch: ${field}`);
});

it.each([
  [version, registry],
  [undefined, { source: "local-pack" }],
] as const)("records the tarball provenance for version %s", (requestedVersion, provenance) => {
  const scratch = join(process.cwd(), ".tmp");
  mkdirSync(scratch, { recursive: true });
  const work = mkdtempSync(join(scratch, "kit-registry-test-"));
  try {
    const name = `engram-${version}.tgz`;
    writeFileSync(join(work, name), tarball);
    const run = vi.fn((_command: string, args: string[], _cwd: string) => args[0] === "pack" ? `${name}\n` : JSON.stringify(metadata));
    const packed = packEngramTarball({ run, npm: "npm", root: work, work, version: requestedVersion });
    const commands = run.mock.calls.map(([, args]) => args);
    if (requestedVersion) {
      expect(commands[0].slice(0, 2)).toEqual(["pack", `@sentropic/engram@${version}`]);
      expect(commands[1].slice(0, 5)).toEqual(["view", `@sentropic/engram@${version}`, "dist.integrity", "dist.shasum", "--json"]);
    } else {
      expect(commands).toHaveLength(1);
      expect(commands[0].slice(0, 2)).toEqual(["pack", "--ignore-scripts"]);
    }
    const kit = join(work, "kit");
    mkdirSync(join(kit, "tarballs"), { recursive: true });
    writeFileSync(join(kit, "tarballs/engram.tgz"), packed.bytes);
    writeKitInventory(kit, packed.provenance);
    expect(JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8"))).toEqual([{
      path: "tarballs/engram.tgz", bytes: tarball.length,
      sha256: "afb84998967152dd209497082065e613494b37417e0b5ca92a21d0440d35973d", ...provenance,
    }]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
