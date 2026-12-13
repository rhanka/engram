import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function isExactEngramVersion(version) {
  // npm's SemVer parser caps the full version at 256 characters.
  if (typeof version !== "string" || version.length > 256) return false;
  const match = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
  if (!match) return false;
  const [, core, prerelease = ""] = match;
  const numericPrerelease = prerelease.split(".").filter((part) => /^\d+$/.test(part));
  return [...core.split("."), ...numericPrerelease].every((part) =>
    (part === "0" || !part.startsWith("0")) && Number.isSafeInteger(Number(part)));
}

export function engramTarballDigests(bytes) {
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  const shasum = createHash("sha1").update(bytes).digest("hex");
  return { integrity, shasum };
}

export function verifyEngramTarball(bytes, metadata, version) {
  if (metadata?.version !== version) {
    throw new Error(`@sentropic/engram@${version} registry version mismatch: received ${JSON.stringify(metadata?.version)}`);
  }
  const { integrity, shasum } = engramTarballDigests(bytes);
  const mismatches = [];
  if (integrity !== metadata?.["dist.integrity"]) mismatches.push("dist.integrity (sha512)");
  if (shasum !== metadata?.["dist.shasum"]) mismatches.push("dist.shasum (sha1)");
  if (mismatches.length) throw new Error(`@sentropic/engram@${version} registry tarball mismatch: ${mismatches.join(", ")}`);
  return { source: "registry", version, integrity, shasum };
}

export function packEngramTarball({ run, npm, root, work, version }) {
  const spec = version === undefined ? [] : [`@sentropic/engram@${version}`];
  const cache = join(work, "npm-cache");
  const packedName = run(npm, ["pack", ...spec, "--ignore-scripts", "--silent", "--pack-destination", work, "--cache", cache], root)
    .split("\n").map((line) => line.trim()).filter((line) => line.endsWith(".tgz")).pop();
  if (!packedName) throw new Error("npm pack printed no tarball name");
  const bytes = readFileSync(join(work, packedName));
  if (version === undefined) return { bytes, provenance: { source: "local-pack" } };

  const metadata = JSON.parse(run(npm, ["view", ...spec, "version", "dist.integrity", "dist.shasum", "--json", "--cache", cache], root));
  return { bytes, provenance: verifyEngramTarball(bytes, metadata, version) };
}
