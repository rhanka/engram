import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  SessionFrontCommitV1,
  SessionFrontStoreV1,
} from "../engram-memory/session-front-engine.js";
import { receiptDigest } from "../engram-memory/digests.js";
import {
  createConfidentialityDenyListV1,
  hashConfidentialTermV1,
  type ConfidentialityDenyListV1,
} from "../engram-memory/privacy/deny-list.js";
import {
  DEFAULT_EXTERNAL_MAX_EXTRACT_BYTES,
  classifySessionReader,
  screenDisclosedTextForExternalReader,
  validateSessionContextBinding,
  type SessionExternalTextScreenInputV1,
} from "../src/session-context/disclosure.js";
import {
  createSessionContextEngineV1,
  type SessionContextEngineKeyV1,
} from "../src/session-context/engine.js";
import {
  createEngramSessionIngestFront,
  createEngramSessionJournalPort,
  decideSessionDisclosure,
  deriveSessionFrontIdempotencyKey,
  type EngramSessionIngestFrontOptionsV1,
  type EngramSessionIngestFrontPort,
  type EngramSessionJournalOptionsV1,
  type RawSessionEventEnvelope,
  type RawSessionEventPayload,
  type SessionContextBindingV1,
  type SessionContextRequestV1,
  type Sha256Digest,
} from "../src/session-front-contracts.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLATFORM_PACKAGE = "@sentropic/mcp-platform";
const EXPECTED_PLATFORM_VERSION = "0.4.3";

function collectFiles(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") out.push(...collectFiles(full, exts));
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

describe("tests/session-journal-wrapper.test.ts", () => {
  it(
    "t7: the peer and dev pins admit the platform version of R-P1, and engram-memory imports " +
      "nothing from the platform",
    () => {
      const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
        readonly dependencies?: Record<string, string>;
        readonly peerDependencies?: Record<string, string>;
        readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
        readonly devDependencies?: Record<string, string>;
      };
      expect(pkg.dependencies?.[PLATFORM_PACKAGE]).toBeUndefined();
      expect(pkg.peerDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_PLATFORM_VERSION);
      expect(pkg.peerDependenciesMeta?.[PLATFORM_PACKAGE]).toEqual({ optional: true });
      expect(pkg.devDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_PLATFORM_VERSION);

      const installed = JSON.parse(
        readFileSync(join(ROOT, "node_modules", "@sentropic", "mcp-platform", "package.json"), "utf8"),
      ) as { readonly name?: string; readonly version?: string };
      expect(installed.name).toBe(PLATFORM_PACKAGE);
      expect(installed.version).toBe(EXPECTED_PLATFORM_VERSION);

      const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as {
        readonly packages?: Record<string, { readonly version?: string }>;
      };
      expect(lock.packages?.[`node_modules/${PLATFORM_PACKAGE}`]?.version).toBe(
        EXPECTED_PLATFORM_VERSION,
      );

      // Session-front and session-context modules import/re-export @sentropic/mcp-platform type-only.
      const sessionFiles = [
        join(ROOT, "src", "session-front-contracts.ts"),
        ...collectFiles(join(ROOT, "src", "session-front"), [".ts"]),
        ...collectFiles(join(ROOT, "src", "session-context"), [".ts"]),
      ];
      const typeOnlyRe =
        /^(?:import|export)\s+type\s+\{[^}]+\}\s+from\s+["']@sentropic\/mcp-platform\/memory["'];$/;
      const badPlatformLines: string[] = [];
      let verifiedTypeOnlyCount = 0;
      for (const file of sessionFiles) {
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        for (const line of lines) {
          if (!line.includes(PLATFORM_PACKAGE)) continue;
          if (typeOnlyRe.test(line.trim())) verifiedTypeOnlyCount += 1;
          else badPlatformLines.push(`${file}: ${line.trim()}`);
        }
      }
      expect(badPlatformLines).toEqual([]);
      expect(verifiedTypeOnlyCount).toBe(3);

      for (const distName of ["session-front-contracts.js", "session-front-contracts.cjs"]) {
        const distPath = join(ROOT, "dist", distName);
        if (existsSync(distPath)) {
          expect(readFileSync(distPath, "utf8").includes(PLATFORM_PACKAGE), distName).toBe(false);
        }
      }

      const memoryRoot = join(ROOT, "engram-memory");
      const memoryFiles = [
        join(memoryRoot, "package.json"),
        ...collectFiles(memoryRoot, [".ts", ".js"]),
      ];
      const forbidden = [PLATFORM_PACKAGE, "@sentropic/"];
      const hits: string[] = [];
      for (const file of memoryFiles) {
        const text = readFileSync(file, "utf8");
        if (forbidden.some((token) => text.includes(token))) hits.push(file);
      }
      expect(hits).toEqual([]);
    },
  );
});
