// Corpus manifest test (frozen spec M3-R4 d87220cd, §8; design note
// round 3, section D). The manifest lists every §8 item — A1–A5, HRPN,
// S2-target, the §8.7 derived oracle and the BPMN items assigned to
// Engram — each with its immutable source (revision and path) and byte
// sha256. This test fails if any §8 item is missing or if any carried
// sha256 drifts. Fixture bytes carried in this repository are verified
// as scrubbed local snapshots; origin metadata does not assert remote byte parity.
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import {
  ENVELOPE_ARCHIMATE_V2,
  ENVELOPE_CONTRACT,
  ENVELOPE_GENERIC_V2,
  ENVELOPE_UML_V2,
  LOT_CORPUS_DIGEST,
  LOT_CORPUS_REF,
  PAYLOAD_ARCHIMATE_V2,
  PAYLOAD_CONTRACT,
  PAYLOAD_GENERIC_V2,
  PAYLOAD_UML_V2,
  RECORD_ARCHIMATE_V2,
  RECORD_CONTRACT,
  RECORD_GENERIC_V2,
  RECORD_UML_V2,
} from "../src/ontology-guardian/diagram-registry.js";

const testsDir = process.env.DIAGRAM_TESTS_DIR ?? dirname(fileURLToPath(import.meta.url));

import {
  CORPUS_MANIFEST,
  REQUIRED_CORPUS_IDS,
  corpusEntryById,
} from "../src/ontology-guardian/diagram-corpus.js";
import {
  SEALED_STABLE_ID_ALLOCATIONS,
  STABLE_ID_EXPECTATIONS,
  UML_MULTIPLICITY_ORACLE,
  stableId,
} from "../src/ontology-guardian/diagram-oracle.js";
import {
  ARCHIMATE_RELATIONSHIP_IDS,
  expandArchimateTuples,
} from "../src/ontology-guardian/diagram-profiles.js";
import { buildArchimateMatrixCases } from "../src/ontology-guardian/diagram-oracle.js";

import { sourceIndex, corpusBytes } from "./diagram-corpus-support.js";

const shaFile = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");

describe("corpus manifest completeness (§8)", () => {
  it("lists every §8 item exactly once", () => {
    const ids = CORPUS_MANIFEST.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...REQUIRED_CORPUS_IDS].sort());
    for (const id of REQUIRED_CORPUS_IDS) {
      expect(corpusEntryById(id)?.id).toBe(id);
    }
  });

  it("pins every entry with a full sha256 and a stated expectation", () => {
    for (const e of CORPUS_MANIFEST) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.source.repo.length).toBeGreaterThan(0);
      expect(e.source.revision.length).toBeGreaterThan(0);
      expect(e.source.path.length).toBeGreaterThan(0);
      expect(e.expectation.length).toBeGreaterThan(0);
    }
  });

  it("keeps every scrubbed fixture byte bound to its manifest digest", () => {
    expect(CORPUS_MANIFEST).toEqual(sourceIndex.map(({ fixture, ...entry }) => entry));
    for (const entry of CORPUS_MANIFEST) {
      expect(createHash("sha256").update(corpusBytes(entry.id)).digest("hex"), entry.id).toBe(entry.sha256);
      expect(entry.source.revision).toMatch(/^(?:[0-9a-f]{40}|sha256:[0-9a-f]{64})$/);
    }
  });

  it("keeps HRPN producer snapshots distinct from the frozen fixtures (§8.6)", () => {
    expect(corpusEntryById("hrpn-producer:data.json")!.sha256).not.toBe(
      corpusEntryById("instance:A5-manifest")!.sha256,
    );
    // The frozen A5 payloads resolve independently of the producer bytes.
    for (const id of ["instance:A5-semantic", "instance:A5-view", "instance:A5-manifest"]) {
      expect(corpusEntryById(id)!.kind).toBe("instance");
    }
    for (const id of [
      "hrpn-producer:data.json", "hrpn-producer:scene-metadata.mjs", "hrpn-producer:SCENES.md",
      "hrpn-producer:figures.json", "hrpn-producer:S2-target.png",
    ]) {
      expect(corpusEntryById(id)!.kind).toBe("producer-snapshot");
    }
  });

  it("covers A1–A5 with sources, counts and folds in the derived oracle", () => {
    const oracle = JSON.parse(
      readFileSync(join(testsDir, "fixtures", "pinned-sources", "m3-r4-derived-oracle.json"), "utf8"),
    ) as {
      instances: {
        id: string; source?: string; scene?: string; sourceSha256?: string;
        counts: unknown; defaultFolds: unknown;
      }[];
    };
    expect(oracle.instances.map((i) => i.id).sort()).toEqual(["A1", "A2", "A3", "A4a", "A4b", "A5"]);
    for (const instance of oracle.instances) {
      const provenance = instance.source ?? instance.scene ?? instance.sourceSha256 ?? "";
      expect(provenance.length).toBeGreaterThan(0);
      if (instance.sourceSha256 !== undefined) expect(instance.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(instance.counts as Record<string, unknown>).length).toBeGreaterThan(0);
      expect(Array.isArray(instance.defaultFolds)).toBe(true);
    }
  });

  it("carries the rejection oracles: multiplicity refusals and matrix rejections", () => {
    expect(UML_MULTIPLICITY_ORACLE.some((r) => !r.expected.ok)).toBe(true);
    const cases = buildArchimateMatrixCases(expandArchimateTuples(), ARCHIMATE_RELATIONSHIP_IDS);
    expect(cases.length).toBe(62 * 62 * 11);
    expect(cases.some((c) => c.expected === "rejected")).toBe(true);
    expect(cases.some((c) => c.expected === "allowed")).toBe(true);
  });

  it("replays the sealed stable ids by execution with four allocations", () => {
    expect(SEALED_STABLE_ID_ALLOCATIONS).toHaveLength(4);
    expect(SEALED_STABLE_ID_ALLOCATIONS.map((a) => stableId(a.owner, a.slot, a.key))).toEqual(
      [...STABLE_ID_EXPECTATIONS],
    );
  });
});

// EG0 baseline pins (finding N4): the lot corpus and the four entries that
// cite it. Any EG0 change must keep every pin below byte-identical.
describe("EG0 lot-corpus baseline (N4)", () => {
  it("keeps engram:diagram-lot-corpus/1 and its digest", () => {
    expect(LOT_CORPUS_REF).toBe("engram:diagram-lot-corpus/1");
    expect(LOT_CORPUS_DIGEST).toBe("cb0fda166aa3bce1a0c756afb14748b4c6c6fa163d3c77c60a61a040903706b4");
  });

  const pinned: Array<[string, unknown, number, string]> = [
    ["RECORD_GENERIC_V2", RECORD_GENERIC_V2, 777, "6b01826c8579421d13e2634946b6844b435fca2706492339e249add75a1ca5cd"],
    ["RECORD_ARCHIMATE_V2", RECORD_ARCHIMATE_V2, 783, "5e32a442d16a3fa136971b4b768ff1f94cb6022b4eca14f505296de1410e5293"],
    ["RECORD_UML_V2", RECORD_UML_V2, 765, "94c4d5d16059f29c454f4953b2fc8f0905e6a9972933e79b1caeb7fd7fffb0d0"],
    ["RECORD_CONTRACT", RECORD_CONTRACT, 778, "1b9004f33d09abe6be85d2f4c5283a18dd3f020098e577028ecac22ddc28f541"],
    ["PAYLOAD_GENERIC_V2", PAYLOAD_GENERIC_V2, 1561, "2ad00ff59929e05c8732651fe8b12a283e86e530b6e7688a18e2c8d25c69f1b3"],
    ["PAYLOAD_ARCHIMATE_V2", PAYLOAD_ARCHIMATE_V2, 1573, "6c7adad803ae7377d54e49f322a8aa321f30a6c5583789c751472117773a3f5b"],
    ["PAYLOAD_UML_V2", PAYLOAD_UML_V2, 1537, "fb3c3ca1e32db6d9f3f670239d9862da39d0dbc2db24adb64925940bd336c7bd"],
    ["PAYLOAD_CONTRACT", PAYLOAD_CONTRACT, 1545, "7ea4f8992d30cb04cd7a531d843b4ba94be1889773e7e7da3d5b9017bba38838"],
    ["ENVELOPE_GENERIC_V2", ENVELOPE_GENERIC_V2, 2463, "d389652cdd7e6a25a3c51b576dca7e3c2c2b410fb07584d5ac6ef2d350c7ab6a"],
    ["ENVELOPE_ARCHIMATE_V2", ENVELOPE_ARCHIMATE_V2, 2478, "ffd2abaad37106bddb6416594a335245ce2fea1177bcfcfc5de61d10dafd0ce4"],
    ["ENVELOPE_UML_V2", ENVELOPE_UML_V2, 2432, "38e39bfa774accef17a80e5703a94d665ead0b8b42bc35e50c4cd8b2e7718a9d"],
    ["ENVELOPE_CONTRACT", ENVELOPE_CONTRACT, 2499, "15e95043276c7ffab93ba0a9cae3874cb18362b1e47b4ced8264fefcc4b3de59"],
  ];
  for (const [name, value, length, digest] of pinned) {
    it(`pins canonical bytes and hash of ${name}`, () => {
      const bytes = canonicalBytes(value);
      expect(bytes.length, name).toBe(length);
      expect(sha256Hex(bytes), name).toBe(digest);
    });
  }
});

