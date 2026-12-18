import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("release configuration", () => {
  it.each(["dependencies", "optionalDependencies", "peerDependencies"])(
    "leaves database drivers to the host instead of declaring them in %s",
    (section) => {
      const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8")) as
        Record<string, Record<string, string> | undefined>;
      const drivers = ["pg", "pg-native", "pgvector", "neo4j-driver", "@google-cloud/spanner", "better-sqlite3", "fs-ext"];

      expect(drivers.filter((driver) => Object.hasOwn(pkg[section] ?? {}, driver))).toEqual([]);
    },
  );

  it("tracks the 0.31.0 release across package metadata and changelog", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8")) as {
      name?: string;
      version?: string;
      publishConfig?: { access?: string; tag?: string };
    };
    const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf-8")) as {
      name?: string;
      version?: string;
      packages?: Record<string, { name?: string; version?: string }>;
    };
    const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf-8");

    expect(pkg.name).toBe("@sentropic/engram");
    expect(pkg.version).toBe("0.31.0");
    expect(pkg.publishConfig).toEqual({ access: "public", tag: "next" });
    expect(lock.name).toBe("@sentropic/engram");
    expect(lock.packages?.[""]?.name).toBe("@sentropic/engram");
    expect(lock.version).toBe("0.31.0");
    expect(lock.packages?.[""]?.version).toBe("0.31.0");
    expect(changelog).toContain("## 0.31.0 (2026-12-17)");
  });

  it("runs the main TypeScript CI test matrix on Node 20, 22, and 24", () => {
    const workflow = readFileSync(new URL("../.github/workflows/typescript-ci.yml", import.meta.url), "utf-8");

    expect(workflow).toContain('node-version: ["20", "22", "24"]');
    expect(workflow).toContain("matrix.node-version == '24'");
  });
});
