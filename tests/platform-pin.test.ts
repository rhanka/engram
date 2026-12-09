import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLATFORM_PACKAGE = "@sentropic/mcp-platform";
const EXPECTED_VERSION = "0.4.4";
const EXPECTED_INTEGRITY =
  "sha512-9A/l6cU7/MHuWhwuOyRZqPiJ4FO6UgzXfwhSWT5Er6Yr4loDGJlJDDCah/DNdJ803CwEUaCNy6v1cktwPWJFmQ==";

interface PackageManifest {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  devDependencies?: Record<string, string>;
}

interface LockPackageEntry {
  name?: string;
  version?: string;
  dev?: boolean;
  integrity?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  devDependencies?: Record<string, string>;
}

interface PackageLock {
  packages?: Record<string, LockPackageEntry>;
}

it(
  "the peer pin and the development pin of the platform both hold the version of R-P1, " +
    "and the lock resolves it with the integrity that the sentropic conductor recorded",
  () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as PackageManifest;
    expect(pkg.dependencies?.[PLATFORM_PACKAGE]).toBeUndefined();
    expect(pkg.optionalDependencies?.[PLATFORM_PACKAGE]).toBeUndefined();
    expect(pkg.peerDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_VERSION);
    expect(pkg.peerDependenciesMeta?.[PLATFORM_PACKAGE]).toEqual({ optional: true });
    expect(pkg.devDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_VERSION);

    const lockBytes = readFileSync(join(ROOT, "package-lock.json"));
    const lock = JSON.parse(lockBytes.toString("utf8")) as PackageLock;
    const rootEntry = lock.packages?.[""];
    expect(rootEntry).toBeDefined();
    expect(rootEntry?.dependencies?.[PLATFORM_PACKAGE]).toBeUndefined();
    expect(rootEntry?.optionalDependencies?.[PLATFORM_PACKAGE]).toBeUndefined();
    expect(rootEntry?.peerDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_VERSION);
    expect(rootEntry?.peerDependenciesMeta?.[PLATFORM_PACKAGE]).toEqual({ optional: true });
    expect(rootEntry?.devDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_VERSION);

    const platformKeys = Object.keys(lock.packages ?? {}).filter(
      (key) => key === `node_modules/${PLATFORM_PACKAGE}` || key.endsWith(`/node_modules/${PLATFORM_PACKAGE}`),
    );
    expect(platformKeys).toEqual([`node_modules/${PLATFORM_PACKAGE}`]);

    const lockPlatform = lock.packages?.[`node_modules/${PLATFORM_PACKAGE}`];
    expect(lockPlatform).toBeDefined();
    expect(lockPlatform?.version).toBe(EXPECTED_VERSION);
    expect(lockPlatform?.dev).toBe(true);
    expect(lockPlatform?.integrity).toBe(EXPECTED_INTEGRITY);
    expect(lock.packages?.["node_modules/@sentropic/mcp-broker"]?.dependencies?.[PLATFORM_PACKAGE]).toBe("^0.4.0");

    const installedPkg = JSON.parse(
      readFileSync(join(ROOT, "node_modules", "@sentropic", "mcp-platform", "package.json"), "utf8"),
    ) as { name?: string; version?: string };
    expect(installedPkg.name).toBe(PLATFORM_PACKAGE);
    expect(installedPkg.version).toBe(EXPECTED_VERSION);

    const receipt = JSON.parse(readFileSync(join(ROOT, "registry/publisher-assets.v1.json"), "utf8")) as {
      executableProvenance?: { dependencyClosureSha256?: string };
    };
    const lockSha256 = createHash("sha256").update(lockBytes).digest("hex");
    expect(receipt.executableProvenance?.dependencyClosureSha256).toBe(lockSha256);

    const consumerLock = JSON.parse(
      readFileSync(join(ROOT, "scripts/fixtures/substrate-consumer/package-lock.json"), "utf8"),
    ) as PackageLock;
    expect(consumerLock.packages?.[`node_modules/${PLATFORM_PACKAGE}`]).toBeUndefined();
    const consumerEngram = consumerLock.packages?.["node_modules/@sentropic/engram"];
    expect(consumerEngram?.peerDependenciesMeta?.[PLATFORM_PACKAGE]).toEqual({ optional: true });
  },
);
