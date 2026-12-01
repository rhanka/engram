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
import Ajv2020 from "ajv/dist/2020.js";

import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import {
  ARCHIMATE_M1_CORPUS_DIGEST,
  ARCHIMATE_M1_CORPUS_FIXTURES,
  ARCHIMATE_M1_CORPUS_REF,
} from "../src/ontology-guardian/diagram-archimate-m1-corpus.js";
import { checkSemanticShape } from "../src/ontology-guardian/diagram-document-shape.js";
import { ARCHIMATE_CATALOGUE, matrixAllows } from "../src/ontology-guardian/diagram-matrix-data.js";
import { checkViewShape } from "../src/ontology-guardian/diagram-view-shape.js";
import {
  ARCHIMATE_V2_PIN,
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
import { DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_VIEW_SCHEMA } from "../src/ontology-guardian/diagram-schemas.js";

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

  it("pins the archimate-m1 corpus digest and both raw fixture hashes", () => {
    // Literal anchors (finding N4): a fixture or manifest refresh that
    // recomputes pins without updating these literals fails here, so the
    // refresh stays a visible test edit. Reads straight from disk so this
    // baseline also holds without the EG0 module import.
    const m1Dir = join(testsDir, "fixtures", "pinned-sources", "archimate-m1");
    const m1Manifest = JSON.parse(readFileSync(join(m1Dir, "manifest.json"), "utf8"));
    expect(sha256Hex(canonicalBytes(m1Manifest))).toBe(
      "df455dd3b51e44990b2d899a400a4d974474a7f2e09e364130af801d3287b251",
    );
    expect(createHash("sha256").update(readFileSync(join(m1Dir, "valid.json"))).digest("hex")).toBe(
      "588f8845bb474e7e242cdcede8e914ee483c46084cbc600e445adb3d572e68a7",
    );
    expect(createHash("sha256").update(readFileSync(join(m1Dir, "refused.json"))).digest("hex")).toBe(
      "b3010bcf642305d14f3bdd48fc2e7a763e97e30b1724143b45306141207b0b07",
    );
  });
});

// EG0 archimate-m1 corpus: neutral accepted/refused pair under the separate
// manifest ref engram:archimate-m1-corpus/1 (finding N4).
describe("EG0 archimate-m1 corpus", () => {
  const m1Dir = join(testsDir, "fixtures", "pinned-sources", "archimate-m1");
  const m1Src = join(testsDir, "..", "src", "ontology-guardian", "diagram-archimate-m1-corpus.ts");
  const manifestDoc = JSON.parse(readFileSync(join(m1Dir, "manifest.json"), "utf8")) as {
    corpus: string;
    fixture: string;
    profile: { id: string; version: number };
    files: Record<string, string>;
    fixtures: Array<{ path: string; sha256: string }>;
  };
  const validDoc = JSON.parse(readFileSync(join(m1Dir, "valid.json"), "utf8")) as ArchimateM1Fixture;
  const refusedDoc = JSON.parse(readFileSync(join(m1Dir, "refused.json"), "utf8")) as ArchimateM1Fixture & {
    expected: { diagnostic: string; field: string };
  };

  it("publishes the pair under engram:archimate-m1-corpus/1, apart from the lot corpus", () => {
    expect(manifestDoc.corpus).toBe("engram:archimate-m1-corpus/1");
    expect(ARCHIMATE_M1_CORPUS_REF).toBe("engram:archimate-m1-corpus/1");
    expect(ARCHIMATE_M1_CORPUS_REF).toBe(manifestDoc.corpus);
    expect(ARCHIMATE_M1_CORPUS_REF).not.toBe(LOT_CORPUS_REF);
    expect(ARCHIMATE_M1_CORPUS_DIGEST).toBe(
      "df455dd3b51e44990b2d899a400a4d974474a7f2e09e364130af801d3287b251",
    );
    expect(sha256Hex(canonicalBytes(manifestDoc))).toBe(ARCHIMATE_M1_CORPUS_DIGEST);
    expect(ARCHIMATE_M1_CORPUS_FIXTURES).toEqual(manifestDoc.fixtures);
  });

  it("derives the corpus ref from manifest.corpus instead of duplicating it", () => {
    // Layering guard (MINOR-6): the only src file importing from tests/
    // states the single-source rationale in its header and derives the ref
    // the way src/bpmn-profile/bundle.ts:33 derives its corpusRef.
    const moduleSrc = readFileSync(m1Src, "utf8");
    expect(moduleSrc).toContain("manifest.corpus");
    expect(moduleSrc).not.toContain('"engram:archimate-m1-corpus/1"');
  });

  it("pins both fixtures by raw SHA-256, files and fixtures agreeing", () => {
    expect(manifestDoc.fixtures.map((f) => f.path).sort()).toEqual(["refused.json", "valid.json"]);
    expect(manifestDoc.files).toEqual({
      "valid.json": "588f8845bb474e7e242cdcede8e914ee483c46084cbc600e445adb3d572e68a7",
      "refused.json": "b3010bcf642305d14f3bdd48fc2e7a763e97e30b1724143b45306141207b0b07",
    });
    for (const pin of ARCHIMATE_M1_CORPUS_FIXTURES) {
      expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(createHash("sha256").update(readFileSync(join(m1Dir, pin.path))).digest("hex"), pin.path).toBe(pin.sha256);
      expect(manifestDoc.files[pin.path], pin.path).toBe(pin.sha256);
    }
  });

  it("swaps byte-for-byte into the DS M1.1 synthetic stand-in", () => {
    // Byte-replaceability proof (MINOR-1): ports DS
    // packages/diagram-core/src/archimate-fixture.ts parseArchimateM1Manifest
    // plus the load hash-before-parse order, and the packages/skills
    // author-diagram.ts manifest and envelope checks, against the shipped
    // bytes. Engram data decision: documents stay schema major 2 — the DS
    // loader accepts major 2 before the M1.1 swap.
    const manifestBytes = readFileSync(join(m1Dir, "manifest.json"), "utf8");
    const validBytes = readFileSync(join(m1Dir, "valid.json"), "utf8");
    const refusedBytes = readFileSync(join(m1Dir, "refused.json"), "utf8");
    const loaded = loadDsM1Port(manifestBytes, validBytes, refusedBytes);
    expect(loaded.manifest.fixture).toBe("archimate-m1");
    expect(loaded.manifest.profile).toEqual({ id: "archimate@2", version: 2 });
    expect(loaded.validDocument.profileRefs).toContain("archimate@2");
    const relationTypes = Object.values(loaded.validDocument.relations).map((r) => r.type);
    expect(relationTypes).toContain("groupingContainment");
    expect(relationTypes).toContain("association");
    for (const doc of [validDoc.document, refusedDoc.document]) {
      expect(doc.schemaVersion).toEqual({ major: 2, minor: 0 });
      expect(doc.profileRefs).toEqual(["archimate@2"]);
    }
  });

  it("refuses tampered bytes before parsing (DS hash gate order)", () => {
    const manifestBytes = readFileSync(join(m1Dir, "manifest.json"), "utf8");
    const validBytes = readFileSync(join(m1Dir, "valid.json"), "utf8");
    const refusedBytes = readFileSync(join(m1Dir, "refused.json"), "utf8");
    // Not JSON at all: a parse-first loader would throw a SyntaxError, but
    // the DS order trips the digest gate first — nothing is parsed.
    expect(() => loadDsM1Port(manifestBytes, "not json at all", refusedBytes)).toThrow(
      "archimate-m1: valid.json digest mismatch",
    );
    expect(() => loadDsM1Port(manifestBytes, validBytes, "not json at all")).toThrow(
      "archimate-m1: refused.json digest mismatch",
    );
  });

  it("keeps pins sensitive to fixture bytes (valid, refused and view tamper)", () => {
    for (const [name, path] of [["valid", "valid.json"], ["refused", "refused.json"]] as const) {
      const raw = readFileSync(join(m1Dir, path), "utf8");
      const tamperedDoc = raw.replace("Example clerk", "Example clerk!");
      expect(tamperedDoc).not.toBe(raw);
      expect(createHash("sha256").update(tamperedDoc).digest("hex"), `${name}:raw`).not.toBe(
        manifestDoc.fixtures.find((f) => f.path === path)!.sha256,
      );
      const parsed = JSON.parse(tamperedDoc) as ArchimateM1Fixture;
      expect(sha256Hex(canonicalBytes(parsed.document)), `${name}:documentDigest`).not.toBe(
        parsed.evidence.documentDigest,
      );
      // View bytes ride the same raw pin but sit outside the document digest.
      const tamperedView = raw.replace('"x": 0, "y": 0', '"x": 1, "y": 0');
      expect(tamperedView).not.toBe(raw);
      expect(createHash("sha256").update(tamperedView).digest("hex"), `${name}:view-raw`).not.toBe(
        manifestDoc.fixtures.find((f) => f.path === path)!.sha256,
      );
    }
  });

  it("carries the exact synthetic source identity, revision, pins and digest-bound evidence", () => {
    for (const [name, doc] of [["valid", validDoc], ["refused", refusedDoc]] as const) {
      expect(doc.source.identity, `${name}:identity`).toBe("synthetic:archimate-m1-scheduling");
      expect(doc.source.revision, `${name}:revision`).toBe("1");
      expect(doc.source.profile, `${name}:profile`).toBe("engram:archimate@2");
      expect(doc.pins.profile, `${name}:pins`).toEqual(ARCHIMATE_V2_PIN);
      expect(doc.evidence.kind, `${name}:evidence`).toBe("synthetic-fixture-evidence");
      expect(doc.evidence.binding, `${name}:binding`).toBe("synthetic:archimate-m1-binding/1");
      expect(doc.evidence.revision, `${name}:evidence-revision`).toBe(doc.source.revision);
      expect(doc.evidence.documentDigest, `${name}:documentDigest`).toBe(sha256Hex(canonicalBytes(doc.document)));
    }
  });

  it("keeps every entity catalogue-true with catalogue-correct layer and aspect", () => {
    const catalogueById = new Map(ARCHIMATE_CATALOGUE.map((c) => [c.id, c]));
    for (const [name, doc] of [["valid", validDoc], ["refused", refusedDoc]] as const) {
      expect(doc.document.profileRefs, `${name}:profileRefs`).toEqual(["archimate@2"]);
      for (const [id, entity] of Object.entries(doc.document.entities)) {
        const row = catalogueById.get(entity.type);
        expect(row, `${name}:${id}`).toBeDefined();
        if (row!.layer === "none") {
          expect(entity.attributes["layer"], `${name}:${id}:layer`).toBeUndefined();
        } else {
          expect(entity.attributes["layer"]?.value, `${name}:${id}:layer`).toBe(row!.layer);
        }
        expect(entity.attributes["aspect"]?.value, `${name}:${id}:aspect`).toBe(row!.aspect);
      }
    }
  });

  it("accepts the valid case at the mirrored oracle matrix gate", () => {
    expect(eg0Semantic(validDoc.document), JSON.stringify(eg0Semantic.errors)).toBe(true);
    expect(checkSemanticShape(validDoc.document)).toBeNull();
    expect(eg0View(validDoc.view), JSON.stringify(eg0View.errors)).toBe(true);
    expect(checkViewShape(validDoc.view)).toBeNull();
    expect(validDoc.view.semanticDocumentId).toBe(validDoc.document.documentId);
    expect(checkOccurrenceBijection(validDoc.document, validDoc.view)).toEqual([]);
    expect(validateArchimateM1(validDoc.document)).toEqual([]);
    // Native grouping carries the clerk; the association links handling to the roster.
    expect(validDoc.document.entities["entity:scope"]!.type).toBe("grouping");
    expect(validDoc.document.relations["relation:containment"]!.endpoints).toEqual([
      { role: "parent", target: "entity:scope" },
      { role: "child", target: "entity:clerk" },
    ]);
    const usage = validDoc.document.relations["relation:usage"]!;
    expect(usage.type).toBe("association");
    expect(usage.endpoints).toEqual([
      { role: "source", target: "entity:handling" },
      { role: "target", target: "entity:roster" },
    ]);
  });

  it("yields exactly the declared diagnostic and field for the refused case", () => {
    expect(refusedDoc.expected).toEqual({
      diagnostic: "relationship-matrix-violation",
      field: "relations.relation:case.endpoints",
    });
    // The refusal sits at the matrix gate: shape and view stay valid.
    expect(eg0Semantic(refusedDoc.document), JSON.stringify(eg0Semantic.errors)).toBe(true);
    expect(checkSemanticShape(refusedDoc.document)).toBeNull();
    expect(eg0View(refusedDoc.view), JSON.stringify(eg0View.errors)).toBe(true);
    expect(checkViewShape(refusedDoc.view)).toBeNull();
    expect(refusedDoc.view.semanticDocumentId).toBe(refusedDoc.document.documentId);
    expect(checkOccurrenceBijection(refusedDoc.document, refusedDoc.view)).toEqual([]);
    expect(validateArchimateM1(refusedDoc.document)).toEqual([
      { code: refusedDoc.expected.diagnostic, field: refusedDoc.expected.field },
    ]);
  });
});

interface ArchimateM1Attribute {
  readonly kind: string;
  readonly value: string;
}

interface ArchimateM1Entity {
  readonly type: string;
  readonly attributes: Readonly<Record<string, ArchimateM1Attribute>>;
}

interface ArchimateM1Relation {
  readonly type: string;
  readonly endpoints: ReadonlyArray<{ readonly role: string; readonly target: string }>;
}

interface ArchimateM1Document {
  readonly documentId: string;
  readonly schemaVersion: { readonly major: number; readonly minor: number };
  readonly profileRefs: ReadonlyArray<string>;
  readonly entities: Readonly<Record<string, ArchimateM1Entity>>;
  readonly relations: Readonly<Record<string, ArchimateM1Relation>>;
}

interface ArchimateM1View {
  readonly semanticDocumentId: string;
  readonly entityOccurrences: Readonly<
    Record<string, { readonly id: string; readonly entity: string }>
  >;
  readonly relationOccurrences: Readonly<
    Record<string, { readonly relation: string; readonly endpoints: ReadonlyArray<{ readonly role: string; readonly occurrence: string }> }>
  >;
}

interface ArchimateM1Fixture {
  readonly source: { readonly identity: string; readonly revision: string; readonly profile: string };
  readonly pins: { readonly profile: { readonly id: string; readonly version: string; readonly contentDigest: string } };
  readonly evidence: { readonly kind: string; readonly binding: string; readonly revision: string; readonly documentDigest: string };
  readonly document: ArchimateM1Document;
  readonly view: ArchimateM1View;
}

const eg0Ajv = new Ajv2020({ strict: true, allErrors: true });
const eg0Semantic = eg0Ajv.compile(DIAGRAM_SEMANTIC_SCHEMA.schema);
const eg0View = eg0Ajv.compile(DIAGRAM_VIEW_SCHEMA.schema);

// Mirrors the oracle matrix gate over a native document: relation endpoints
// resolve by role as production does
// (src/ontology-guardian/diagram-migrations.ts:1499-1508); groupingContainment
// is hierarchy, not matrix-governed.
function validateArchimateM1(document: ArchimateM1Document): Array<{ code: string; field: string }> {
  const tuples = expandArchimateTuples();
  const diagnostics: Array<{ code: string; field: string }> = [];
  for (const [id, relation] of Object.entries(document.relations)) {
    if (relation.type === "groupingContainment") continue;
    const source = document.entities[relation.endpoints.find((e) => e.role === "source")?.target ?? ""];
    const target = document.entities[relation.endpoints.find((e) => e.role === "target")?.target ?? ""];
    if (source === undefined || target === undefined) {
      diagnostics.push({ code: "reference-target-type", field: `relations.${id}.endpoints` });
      continue;
    }
    if (!matrixAllows(tuples, relation.type, source.type, target.type)) {
      diagnostics.push({ code: "relationship-matrix-violation", field: `relations.${id}.endpoints` });
    }
  }
  return diagnostics;
}

// One occurrence per entity, and every relation occurrence joins the
// occurrences of its relation's endpoint targets with matching roles.
function checkOccurrenceBijection(document: ArchimateM1Document, view: ArchimateM1View): string[] {
  const failures: string[] = [];
  const counted = new Map<string, number>();
  for (const occurrence of Object.values(view.entityOccurrences)) {
    counted.set(occurrence.entity, (counted.get(occurrence.entity) ?? 0) + 1);
    if (document.entities[occurrence.entity] === undefined) {
      failures.push(`dangling entity occurrence ${occurrence.id}`);
    }
  }
  for (const id of Object.keys(document.entities)) {
    if (counted.get(id) !== 1) failures.push(`entity ${id} has ${counted.get(id) ?? 0} occurrences`);
  }
  const occurrenceEntity = new Map(
    Object.values(view.entityOccurrences).map((o) => [o.id, o.entity] as const),
  );
  for (const [id, occurrence] of Object.entries(view.relationOccurrences)) {
    const relation = document.relations[occurrence.relation];
    if (relation === undefined) {
      failures.push(`dangling relation occurrence ${id}`);
      continue;
    }
    for (const endpoint of occurrence.endpoints) {
      const entity = occurrenceEntity.get(endpoint.occurrence);
      const expected = relation.endpoints.find((e) => e.role === endpoint.role)?.target;
      if (entity === undefined || entity !== expected) {
        failures.push(`relation occurrence ${id} endpoint ${endpoint.role} joins ${entity ?? "nothing"}`);
      }
    }
  }
  return failures;
}

interface DsM1Manifest {
  readonly fixture: string;
  readonly profile: { readonly id: string; readonly version: number };
  readonly files: { readonly "valid.json": string; readonly "refused.json": string };
}

// Test-only port of the DS M1.1 loader shape
// (packages/diagram-core/src/archimate-fixture.ts parseArchimateM1Manifest
// plus the load hash-before-parse order, with the packages/skills
// author-diagram.ts manifest and envelope checks): the manifest is
// shape-checked, raw hashes are compared before any parse, then the
// envelope document carries profileRefs and both governed constructs.
function parseDsM1ManifestPort(manifestBytes: string): DsM1Manifest {
  const parsed: unknown = JSON.parse(manifestBytes);
  if (typeof parsed !== "object" || parsed === null) throw new Error("archimate-m1: manifest is not an object");
  const record = parsed as Record<string, unknown>;
  if (record["fixture"] !== "archimate-m1") throw new Error("archimate-m1: manifest fixture mismatch");
  const profile = record["profile"] as Record<string, unknown> | undefined;
  if (profile?.["id"] !== "archimate@2" || profile?.["version"] !== 2) {
    throw new Error("archimate-m1: manifest profile pin mismatch");
  }
  const files = record["files"] as Record<string, unknown> | undefined;
  if (typeof files?.["valid.json"] !== "string" || typeof files?.["refused.json"] !== "string") {
    throw new Error("archimate-m1: manifest file hashes missing");
  }
  return parsed as DsM1Manifest;
}

function loadDsM1Port(
  manifestBytes: string,
  validBytes: string,
  refusedBytes: string,
): {
  manifest: DsM1Manifest;
  validDocument: { profileRefs: ReadonlyArray<string>; relations: Readonly<Record<string, { type: string }>> };
} {
  const manifest = parseDsM1ManifestPort(manifestBytes);
  if (createHash("sha256").update(validBytes, "utf8").digest("hex") !== manifest.files["valid.json"]) {
    throw new Error("archimate-m1: valid.json digest mismatch");
  }
  if (createHash("sha256").update(refusedBytes, "utf8").digest("hex") !== manifest.files["refused.json"]) {
    throw new Error("archimate-m1: refused.json digest mismatch");
  }
  const validEnvelope = JSON.parse(validBytes) as {
    document?: { profileRefs?: unknown; relations?: unknown };
  };
  if (typeof validEnvelope.document !== "object" || validEnvelope.document === null) {
    throw new Error("archimate-m1: valid.json carries no document");
  }
  if (!Array.isArray(validEnvelope.document.profileRefs) || !validEnvelope.document.profileRefs.includes("archimate@2")) {
    throw new Error("archimate-m1: valid document profile mismatch");
  }
  return {
    manifest,
    validDocument: validEnvelope.document as {
      profileRefs: ReadonlyArray<string>;
      relations: Readonly<Record<string, { type: string }>>;
    },
  };
}
