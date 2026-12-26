import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "../..");
const pkgRoot = join(repoRoot, "engram-ontologies");

const LIFECYCLE_SCRIPTS = [
  "preinstall",
  "install",
  "postinstall",
  "preuninstall",
  "uninstall",
  "postuninstall",
  "prepublish",
  "prepare",
  "prepublishOnly",
  "prepack",
  "postpack",
];

const FORBIDDEN_DEPS = [
  // Native / DB drivers
  "better-sqlite3", "fs-ext", "pg", "pg-native", "pgvector", "sqlite3", "libsql",
  "@libsql/client", "neo4j-driver", "@google-cloud/spanner", "node-gyp",
  "node-gyp-build", "node-pre-gyp", "prebuild-install", "sharp", "canvas",
  // 3D packages
  "three", "@babylonjs/core", "babylonjs", "regl", "vtk.js", "open-cascade",
  "opencascade.js", "manifold-3d", "web-ifc", "rhino3dm", "@jscad/modeling",
  // Python bridges
  "python", "pyodide", "python-shell", "pyright",
];

interface PackageJson {
  name?: string;
  version?: string;
  license?: string;
  type?: string;
  publishConfig?: { access?: string };
  exports?: Record<string, unknown>;
  files?: string[];
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function countLines(filePath: string): number {
  const content = readFileSync(filePath, "utf8");
  const normalized = content.endsWith("\n") ? content.slice(0, -1) : content;
  return normalized.length === 0 ? 0 : normalized.split("\n").length;
}

describe("@sentropic/engram-ontologies scaffold (K2a)", () => {
  it("declares package identity, unpublished 0.0.0 version, Apache-2.0 license, and bounded core peer range", () => {
    const pkgPath = join(pkgRoot, "package.json");
    expect(existsSync(pkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as PackageJson;

    expect(pkg.name).toBe("@sentropic/engram-ontologies");
    expect(pkg.version).toBe("0.0.0");
    expect(pkg.license).toBe("Apache-2.0");
    expect(pkg.type).toBe("module");
    expect(pkg.publishConfig).toEqual({ access: "public" });
    expect(pkg.peerDependencies?.["@sentropic/engram"]).toBe(">=0.37.0 <0.39.0");
  });

  it("carries no lifecycle scripts and no native, DB, 3D, or Python dependencies or files", () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as PackageJson;
    const scripts = pkg.scripts ?? {};
    expect(LIFECYCLE_SCRIPTS.filter((name) => Object.hasOwn(scripts, name))).toEqual([]);

    for (const section of ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies"] as const) {
      const deps = pkg[section] ?? {};
      expect(FORBIDDEN_DEPS.filter((dep) => Object.hasOwn(deps, dep))).toEqual([]);
    }

    const pyFiles = walkFiles(pkgRoot).filter((file) => file.endsWith(".py"));
    expect(pyFiles).toEqual([]);
  });

  it("exposes raw-JSON ./registry/manifest-json pointing to a sentropic.registry-package/v1 file", () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as PackageJson;
    expect(pkg.exports?.["./registry/manifest-json"]).toBe("./registry/entries.v1.json");
    expect(pkg.files).toContain("registry/entries.v1.json");

    const manifestPath = join(pkgRoot, "registry/entries.v1.json");
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { format?: string; entries?: unknown };
    expect(manifest.format).toBe("sentropic.registry-package/v1");
    expect(Array.isArray(manifest.entries)).toBe(true);
  });

  it("ships tsconfig.json and src/index.ts and keeps every new production file strictly under 150 lines", () => {
    expect(existsSync(join(pkgRoot, "tsconfig.json"))).toBe(true);
    expect(existsSync(join(pkgRoot, "src/index.ts"))).toBe(true);
    expect(existsSync(join(repoRoot, "scripts/check-ontologies-package.mjs"))).toBe(true);

    const srcCodeFiles = walkFiles(join(pkgRoot, "src")).filter(
      (file) => file.endsWith(".ts") || file.endsWith(".mjs"),
    );
    const prodFiles = [
      ...srcCodeFiles,
      join(repoRoot, "scripts/check-ontologies-package.mjs"),
    ];
    expect(prodFiles.length).toBeGreaterThanOrEqual(2);
    for (const file of prodFiles) {
      expect(countLines(file), `${file} must be < 150 lines`).toBeLessThan(150);
    }
  });
});
