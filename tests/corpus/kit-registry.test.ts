import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { engramTarballDigests, packEngramTarball, verifyEngramTarball } from "../../scripts/corpus-kit-registry.mjs";
import { reconcileKit, writeKitInventory } from "../../scripts/corpus-kit.mjs";

const version = "1.2.3";
const fixture = (version: string) => new URL(`../fixtures/corpus/kit-registry/engram-${version}.tgz`, import.meta.url);
const tarball = readFileSync(fixture(version));
const metadata = {
  version,
  "dist.integrity": "sha512-CoO3OdHxyioeniKZs+QsO12iMtx0EbQWiomi/QTRTLXQbnvLgymwV8YYDI4b8wzvV/5i0LddksSy9HSx/OOFVw==",
  "dist.shasum": "e78b013427733e1262b2a20f213ab386c4b6f2e8",
};
const registry = { source: "registry", version, integrity: metadata["dist.integrity"], shasum: metadata["dist.shasum"] };

let work: string;
beforeEach(() => {
  const scratch = join(process.cwd(), ".tmp");
  mkdirSync(scratch, { recursive: true });
  work = mkdtempSync(join(scratch, "kit-registry-test-"));
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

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
  ["integrity", "sha512-other"],
  ["shasum", "0".repeat(40)],
  ["source", "unknown"],
  ["source", undefined],
  ["source", "local-pack"],
  ["version", undefined],
  ["version", "1.2.4"],
  ["version", "01.2.3"],
  ["version", "9007199254740992.2.3"],
] as const)("refuses modified inventory %s (%s)", (field, replacement) => {
  mkdirSync(join(work, "tarballs"));
  writeFileSync(join(work, "tarballs/engram.tgz"), tarball);
  writeKitInventory(work, registry);

  const inventoryPath = join(work, "inventory.json");
  const [entry] = JSON.parse(readFileSync(inventoryPath, "utf8"));
  writeFileSync(inventoryPath, JSON.stringify([{ ...entry, [field]: replacement }]));
  expect(() => reconcileKit(work)).toThrow(/kit inventory: tarballs\/engram\.tgz/);
});

it("refuses a different embedded package name with the same version and matching digests", () => {
  mkdirSync(join(work, "package"));
  writeFileSync(join(work, "package/package.json"), JSON.stringify({ name: "other-package", version }));
  const other = execFileSync("tar", ["-czf", "-", "-C", work, "package/package.json"]);
  const kit = join(work, "kit");
  mkdirSync(join(kit, "tarballs"), { recursive: true });
  writeFileSync(join(kit, "tarballs/engram.tgz"), other);
  expect(() => writeKitInventory(kit, { ...registry, ...engramTarballDigests(other) })).toThrow(/embedded package name/);
});

it.each([
  [version, registry],
  [undefined, { source: "local-pack" }],
] as const)("records the tarball provenance for version %s", (requestedVersion, provenance) => {
  const name = `engram-${version}.tgz`;
  writeFileSync(join(work, name), tarball);
  const run = vi.fn((_command: string, args: string[], _cwd: string) => args[0] === "pack" ? `${name}\n` : JSON.stringify(metadata));
  const packed = packEngramTarball({ run, npm: "npm", root: work, work, version: requestedVersion });
  const commands = run.mock.calls.map(([, args]) => args);
  if (requestedVersion) {
    expect(commands[0].slice(0, 2)).toEqual(["pack", `@sentropic/engram@${version}`]);
    expect(commands[1].slice(0, 6)).toEqual(["view", `@sentropic/engram@${version}`, "version", "dist.integrity", "dist.shasum", "--json"]);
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
});
