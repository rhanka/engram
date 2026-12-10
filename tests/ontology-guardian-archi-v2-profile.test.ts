// archi@2 declaration assembly + profile pin + corpus (PLAN P1, r4 §3).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { contentDiagramDigest } from "../src/ontology-guardian/digests.js";
import { ARCHI_V1_PIN } from "../src/ontology-guardian/archi-profile.js";
import { ARCHI2_KINDS, ARCHI2_LIFECYCLE } from "../src/ontology-guardian/archi2-kinds.js";
import { ARCHI2_RELATIONS, ARCHI2_TUPLES } from "../src/ontology-guardian/archi2-relations.js";
import { ARCHI2_CORPUS_DIGEST, ARCHI2_CORPUS_FIXTURES, ARCHI2_CORPUS_REF } from "../src/ontology-guardian/archi2-profile.js";
import { ARCHI2_DECLARATION, ARCHI_V2, ARCHI_V2_PIN } from "../src/ontology-guardian/archi2-profile.js";
import { dsCloneAvailable, dsSkipReason, loadDsDiagramCore } from "./helpers/ds-executor.js";
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
type R = Record<string, any>;
const D = ARCHI2_DECLARATION as unknown as R;
const rel = (id: string) => (D["relationTypes"] as R[]).find((r) => r["id"] === id)!;
const attr = (r: R, n: string) => (r["attributes"] as R[]).find((a) => a["name"] === n);
const matrixTuple0 = () => ((D["constraints"] as R[]).find((c) => c["kind"] === "relationship-matrix")!["tuples"] as R[])[0];
const matrixTuples = () => ((D["constraints"] as R[]).find((c) => c["kind"] === "relationship-matrix")!["tuples"] as unknown[]);
describe("archi@2 profile declaration (P1)", () => {
  it("declares 21 kinds, 30 relations, 151 tuples and 4 hierarchies via the declaration", () => {
    expect([D["id"], D["version"], D["completeness"]]).toEqual(["archi@2", 2, "complete"]);
    expect((D["entityTypes"] as R[]).map((k) => k["id"])).toEqual(ARCHI2_KINDS.map((k) => (k as unknown as R)["id"]));
    expect((D["relationTypes"] as R[]).map((r) => r["id"])).toEqual(ARCHI2_RELATIONS.map((r) => r[0]));
    const matrix = (D["constraints"] as R[]).find((c) => c["kind"] === "relationship-matrix")!;
    expect([matrix["matrixId"], matrix["tuples"]]).toEqual(["archi-2", ARCHI2_TUPLES]);
    expect([(D["entityTypes"] as R[]).length, (D["relationTypes"] as R[]).length, (matrix["tuples"] as unknown[]).length]).toEqual([21, 30, 151]);
    const hs = (D["constraints"] as R[]).filter((c) => c["kind"] === "hierarchy").map((c) => c["hierarchyId"]);
    expect(hs).toEqual(["archi2-composition", "archi2-source", "archi2-ownership", "archi2-deployment"]);
    // m6: archi2-ownership pinned explicitly as the retained 4th hierarchy (mirrors archi@1).
    expect(hs).toContain("archi2-ownership");
    const rp = (D["constraints"] as R[]).find((c) => c["kind"] === "required-parent");
    expect(rp).toEqual({ kind: "required-parent", childTypes: ["component"], parentFamilyRoots: ["package"], hierarchyId: "archi2-composition" });
  });
  it("recomputes contentDigest (P-CONTENT-DIAGRAM, notes excluded) and pin; ARCHI_V1_PIN unchanged", () => {
    const head = { profile: D["id"], completeness: D["completeness"], entityTypes: D["entityTypes"], portTypes: D["portTypes"] };
    const tail = { relationTypes: D["relationTypes"], constraints: D["constraints"], limits: D["limits"], notes: [{ probe: true }] };
    expect(contentDiagramDigest({ ...head, ...tail })).toBe(ARCHI_V2.contentDigest);
    expect(sha256Hex(canonicalBytes(ARCHI2_DECLARATION))).toBe(ARCHI_V2.artifactDigest);
    expect(ARCHI_V2_PIN).toEqual({ id: "archi", version: "2.0.0", contentDigest: ARCHI_V2.contentDigest });
    expect(ARCHI_V2.declaration).toBe(ARCHI2_DECLARATION);
    expect(ARCHI_V2.contentDigest).toBe("01cf9680149aa4ca09fdfa8cc16c3e1fe0b66dee18c53c500d8ffedd6c22e50b");
    expect(ARCHI_V2.artifactDigest).toBe("5bc3eeb33fe678aa831ca8b50412817ca05fcc497dddc08a114ffb228225e1dc");
    expect(Object.isFrozen(ARCHI2_DECLARATION)).toBe(true);
    expect(Object.isFrozen(matrixTuples())).toBe(true);
    expect(Object.isFrozen(matrixTuple0())).toBe(true);
    expect(Object.isFrozen(ARCHI2_KINDS)).toBe(false);
    expect(Object.isFrozen(ARCHI2_KINDS[0])).toBe(false);
    expect(Object.isFrozen(ARCHI2_RELATIONS)).toBe(false);
    expect(Object.isFrozen(ARCHI2_TUPLES)).toBe(false);
    expect(Object.isFrozen(ARCHI2_TUPLES[0])).toBe(false);
    for (const r of ARCHI2_RELATIONS) {
      for (const a of r[4]) {
        expect(Object.isFrozen(a)).toBe(false);
        const ra = a as Record<string, unknown>;
        for (const v of Object.values(ra)) {
          if (v !== null && typeof v === "object") {
            expect(Object.isFrozen(v)).toBe(false);
          }
        }
      }
    }
    expect(ARCHI_V1_PIN).toEqual({ id: "archi", version: "1.0.0", contentDigest: "81ed1a11925f9bb1d644a839cad788555ffeea876c8c09d2d0a34d6981e8b344" });
  });
  it("pins the 3 F-fixtures by raw-byte SHA-256 and recomputes the corpus digest", () => {
    expect(ARCHI2_CORPUS_REF).toBe("engram:diagram-archi2-corpus/1");
    expect(ARCHI2_CORPUS_FIXTURES.map((f) => f.path)).toEqual([
      "tests/fixtures/archi2/mandat-generic/document.json", "tests/fixtures/archi2/mandat-v2/document.json",
      "tests/fixtures/archi2/usine-generic/document.json"]);
    for (const e of ARCHI2_CORPUS_FIXTURES) {
      expect(createHash("sha256").update(readFileSync(join(repoRoot, e.path))).digest("hex"), e.path).toBe(e.sha256);
    }
    expect(ARCHI2_CORPUS_DIGEST).toBe(sha256Hex(canonicalBytes({ corpus: ARCHI2_CORPUS_REF, fixtures: ARCHI2_CORPUS_FIXTURES })));
  });
  it("pins carried declaration-level rows and the frozen grammar decisions", () => {
    expect((rel("uses")["roles"] as R[]).map((r) => r["entityTypes"])).toEqual([["actor"], ["system", "service"]]);
    expect(attr(rel("calls"), "protocol")!["values"]).toEqual([
      "http-rest", "grpc", "mcp-stdio", "mcp-sse", "mcp-streamable-http", "graphql", "websocket", "amqp",
      "kafka", "ipc-unix", "in-proc", "cli-exec"]);
    expect(attr(rel("accesses"), "dataPayload")).toMatchObject({ required: true, minLength: 2, maxLength: 80 });
    expect([attr(rel("calls"), "protocol")!["required"], attr(rel("accesses"), "protocol")]).toEqual([true, undefined]);
    const component = (D["entityTypes"] as R[]).find((k) => k["id"] === "component")!;
    expect((component["attributes"] as R[]).find((a) => a["name"] === "externalVendor")).toEqual({ name: "externalVendor", kind: "boolean" });
    expect(attr(rel("calls"), "dataEntityRef")).toEqual({ name: "dataEntityRef", kind: "text" });
    expect(attr(rel("calls"), "lifecycle")!["values"]).toEqual([...ARCHI2_LIFECYCLE]);
    expect(attr(rel("accesses"), "mode")).toEqual({ name: "mode", kind: "enum", values: ["read", "append", "write"], required: true });
    const callNames = (rel("calls")["attributes"] as R[]).map((a) => a["name"]);
    expect(callNames).toEqual(["lifecycle", "evidence", "label", "protocol", "interactionMode",
      "criticality", "dataClass", "authAndTrust", "dataPayload", "dataEntityRef"]);
  });
  it("pins mandat-v2 df3/df4 exact modes write/read and no protocol on df3 (B1)", () => {
    const doc = JSON.parse(readFileSync(join(repoRoot, "tests/fixtures/archi2/mandat-v2/document.json"), "utf8")) as R;
    const df3 = (doc["relations"] as R)["relation:df3"] as R;
    const df4 = (doc["relations"] as R)["relation:df4"] as R;
    expect(Object.keys((df3["attributes"] as R))).not.toContain("protocol");
    expect((df3["attributes"] as R)["mode"]["value"]).toBe("write");
    expect((df4["attributes"] as R)["mode"]["value"]).toBe("read");
  });
});
describe.skipIf(!dsCloneAvailable())(`archi@2 DS executor qualification (P1)${dsSkipReason()}`, () => {
  it("passes DS validateProfile with []", async () => {
    const ds = await loadDsDiagramCore();
    expect(ds.validateProfile(ARCHI2_DECLARATION, "scoped-constraints@1")).toEqual([]);
  });
});
