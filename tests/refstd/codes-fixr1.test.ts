// Fix-r1 regressions for reference-standard@1 codes/profile review (lot R2).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import * as codes from "../../src/refstd/codes.js";
import { REFSTD_RULES_DESCRIPTOR } from "../../src/refstd/rules.js";
import type { RelationAdmission } from "../../src/refstd/rules.js";
import type { NormalizedOntologyProfile } from "../../src/types.js";

const { REFSTD_PROFILE_YAML_PATH, loadRefstdProfile, makeRefstdDiagnostic, resolveRefstdProfilePath, verifyRefstdProfileMatchesRules } = codes;
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const shipped = (): NormalizedOntologyProfile => {
  const loaded = loadRefstdProfile(resolveRefstdProfilePath(REPO_ROOT)); expect(loaded.ok).toBe(true);
  if (!loaded.ok) throw new Error(loaded.reason);
  return loaded.profile;
};
type Profile = NormalizedOntologyProfile;
const clone = (profile: Profile): Profile => structuredClone(profile);
const expectInvalid = (r: { readonly ok: boolean; readonly code?: string }): void => { expect(r.ok).toBe(false); expect(r.code).toBe("refstd-input-invalid"); };
const expectPairRefused = (v: RelationAdmission, code: string): void => { expect(v.allowed).toBe(false); if (!v.allowed) expect(v.code).toBe(code); };

describe("reference-standard@1 codes fix r1", () => {
  it("BLOCKING/MAJOR pair gate: enforces exact R1 pairs, refuses forbidden cross pairs", () => {
    const profile = shipped();
    for (const [rel, pairs] of Object.entries(REFSTD_RULES_DESCRIPTOR.relationMatrix))
      for (const [s, t] of pairs) expect(codes.checkRefstdProfilePair(profile, rel, s, t), `${rel} ${s}->${t}`).toEqual({ allowed: true });
    const forbidden: readonly (readonly [string, string, string])[] = [
      ["composes", "Process", "Capability"], ["composes", "DataEntity", "InformationClass"], ["specializes", "DataEntity", "MessageObject"],
      ["associates", "Process", "Component"], ["uses", "Process", "Capability"], ["uses", "Component", "Component"], ["uses", "Process", "Process"],
    ];
    for (const [rel, s, t] of forbidden) expectPairRefused(codes.checkRefstdProfilePair(profile, rel, s, t), "refstd-relation-layer-disallowed");
    expectPairRefused(codes.checkRefstdProfilePair(profile, "bogus_rel", "Process", "Process"), "refstd-input-invalid");
    expectPairRefused(codes.checkRefstdProfilePair(profile, "composes", "BogusType", "Process"), "refstd-input-invalid");
    expectPairRefused(codes.checkRefstdProfilePair(profile, Symbol("x") as unknown as string, "", undefined as unknown as string), "refstd-input-invalid");
    const drifted = clone(profile);
    drifted.relation_types.composes!.source_types = drifted.relation_types.composes!.source_types.filter((t) => t !== "Process");
    expectPairRefused(codes.checkRefstdProfilePair(drifted, "composes", "Process", "Process"), "refstd-relation-layer-disallowed");
    const hostile = clone(profile);
    Object.defineProperty(hostile, "relation_types", { enumerable: true, get() { throw new Error("boom"); } });
    expectPairRefused(codes.checkRefstdProfilePair(hostile, "composes", "Process", "Process"), "refstd-input-invalid");
  });

  it("MAJOR1 tamper fixtures: each inventory drift refuses on its own", () => {
    const cases: readonly (readonly [string, (p: Profile) => void])[] = [
      ["identity", (p) => { p.id = "synthetic-other"; }], ["version", (p) => { p.version = "2"; }],
      ["missing node", (p) => { delete p.node_types.Capability; }], ["extra node", (p) => { p.node_types.BogusType = { ...p.node_types.Standard! }; }],
      ["missing relation", (p) => { delete p.relation_types.uses; }],
      ["extra relation", (p) => { p.relation_types.bogus_rel = { ...p.relation_types.uses!, source_types: ["Standard"] }; }],
      ["source drift", (p) => { p.relation_types.composes!.source_types = p.relation_types.composes!.source_types.filter((t) => t !== "Process"); }],
      ["target drift", (p) => { p.relation_types.supports!.target_types = ["Capability", "Process"]; }],
    ];
    for (const [name, mutate] of cases) {
      const tampered = clone(shipped()); mutate(tampered);
      const verdict = verifyRefstdProfileMatchesRules(tampered);
      expectInvalid(verdict); expect(verdict.ok, name).toBe(false);
    }
  });

  it("hostile verify: symbol/non-enumerable extras refuse; fields read once; getters never throw out", () => {
    const withSymbol = clone(shipped()) as unknown as Record<symbol, unknown>;
    withSymbol[Symbol("extra")] = 1; expectInvalid(verifyRefstdProfileMatchesRules(withSymbol as unknown as Profile));
    const nodeSymbol = clone(shipped());
    (nodeSymbol.node_types as unknown as Record<symbol, unknown>)[Symbol("extra")] = {};
    expectInvalid(verifyRefstdProfileMatchesRules(nodeSymbol));
    const hiddenNode = clone(shipped());
    Object.defineProperty(hiddenNode.node_types, "BogusType", { enumerable: false, value: { ...hiddenNode.node_types.Standard! } });
    expectInvalid(verifyRefstdProfileMatchesRules(hiddenNode));
    const throwing = clone(shipped());
    Object.defineProperty(throwing, "node_types", { enumerable: true, get() { throw new Error("boom"); } });
    expectInvalid(verifyRefstdProfileMatchesRules(throwing));
    const validRelations = clone(shipped()).relation_types;
    const readOnce = clone(shipped());
    let reads = 0;
    Object.defineProperty(readOnce, "relation_types", { enumerable: true, get() { reads += 1; return reads === 1 ? validRelations : {}; } });
    expect(verifyRefstdProfileMatchesRules(readOnce), "relation_types read once").toEqual({ ok: true });
  });

  it("MAJOR4 diagnostic helper: throwing option getters are contained per field", () => {
    const opts = { nodeId: "n1", edgeIndex: 3 } as Record<string, unknown>;
    Object.defineProperty(opts, "path", { enumerable: true, get() { throw new Error("boom"); } });
    const diag = makeRefstdDiagnostic("refstd-input-invalid", "subj", "msg", opts as never);
    expect(diag).toEqual({ origin: "engram", severity: "error", code: "refstd-input-invalid", nativeCode: "refstd-input-invalid", subjectRef: "subj", message: "msg", nodeId: "n1", edgeIndex: 3 });
    const allThrowing: Record<string, unknown> = {};
    for (const key of ["path", "nodeId", "edgeIndex"]) Object.defineProperty(allThrowing, key, { enumerable: true, get() { throw new Error("boom"); } });
    const bare = makeRefstdDiagnostic("refstd-input-invalid", "subj", "msg", allThrowing as never);
    expect(bare).toEqual({ origin: "engram", severity: "error", code: "refstd-input-invalid", nativeCode: "refstd-input-invalid", subjectRef: "subj", message: "msg" });
    const proxy = new Proxy({}, { get() { throw new Error("boom"); } });
    const proxied = makeRefstdDiagnostic("refstd-input-invalid", "subj", "msg", proxy as never);
    expect(proxied.subjectRef).toBe("subj"); expect("path" in proxied).toBe(false);
  });

  it("MAJOR3 neutrality: shipped profile carries only the permitted generic values", () => {
    const profile = shipped();
    const generic = ["capabilities", "components", "data_attributes", "data_entities", "glossary_terms", "information_classes", "layers", "message_objects", "processes", "product_elements", "standards"];
    expect(Object.keys(profile.registries).sort()).toEqual(generic);
    expect(Object.values(profile.registries).map((r) => r.source).sort()).toEqual(generic);
    const expectedNodes: Record<string, string> = { standards: "Standard", layers: "Layer", glossary_terms: "GlossaryTerm", capabilities: "Capability", processes: "Process", information_classes: "InformationClass", data_entities: "DataEntity", data_attributes: "DataAttribute", product_elements: "ProductElement", components: "Component", message_objects: "MessageObject" };
    for (const [registryId, spec] of Object.entries(profile.registries)) {
      expect(spec.source, registryId).toBe(registryId); expect(spec.node_type, registryId).toBe(expectedNodes[registryId]);
      expect(spec.id_column, registryId).toBe("id"); expect(spec.label_column, registryId).toBe("label");
    }
    expect(profile.default_language).toBe("en");
    expect(profile.citation_policy).toEqual({ minimum_granularity: "file", require_source_file: false, allow_bbox: false });
    expect(profile.hardening.statuses).toEqual(["reference", "candidate", "validated", "superseded"]); expect(profile.hardening.default_status).toBe("reference");
    expect([...profile.outputs.ontology.canonical_node_types].sort()).toEqual(["Capability", "Component", "DataAttribute", "DataEntity", "GlossaryTerm", "InformationClass", "Layer", "MessageObject", "Process", "ProductElement", "Standard"]);
    expect([...profile.outputs.ontology.relation_exports].sort()).toEqual(["associates", "composes", "defines", "has_attribute", "has_layer", "in_layer", "realizes", "specializes", "supports", "uses"]);
  });
});

const TMP_ROOT = join(REPO_ROOT, ".tmp", "refstd-fixr1");
mkdirSync(TMP_ROOT, { recursive: true });
const tmpDir = mkdtempSync(join(TMP_ROOT, "case-"));
afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));
let caseSeq = 0;
const writeCase = (name: string, content: string): string => { const t = join(tmpDir, `${caseSeq++}-${name}.yaml`); writeFileSync(t, content, "utf8"); return t; };

describe("reference-standard@1 loader refusals (fix r1)", () => {
  it("MAJOR5 loader: malformed, validation-invalid, and rule-incompatible YAML all refuse closed", () => {
    expectInvalid(loadRefstdProfile(writeCase("malformed", "id: [reference-standard\nversion: 1\n")));
    const invalid = ["id: reference-standard", "version: 1", "node_types:", "  Standard: { registry: standards, source_backed: true, status_policy: reference }", "relation_types:", "  uses:", "    source_types: [BogusType]", "    target_types: [Standard]", ""].join("\n");
    expectInvalid(loadRefstdProfile(writeCase("validation-invalid", invalid)));
    const shippedRaw = readFileSync(resolveRefstdProfilePath(REPO_ROOT), "utf8");
    const wrongId = shippedRaw.replace("id: reference-standard", "id: synthetic-other");
    expect(wrongId).not.toBe(shippedRaw); expectInvalid(loadRefstdProfile(writeCase("wrong-identity", wrongId)));
    const drifted = shippedRaw.replace("target_types: [Capability]", "target_types: [Capability, Process]");
    expect(drifted).not.toBe(shippedRaw); expectInvalid(loadRefstdProfile(writeCase("target-drift", drifted)));
  });

  it("MINOR loader: loadRefstdProfile() with no argument loads the shipped profile", () => {
    const loaded = loadRefstdProfile();
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(`${loaded.profile.id}@${loaded.profile.version}`).toBe("reference-standard@1");
    expect(verifyRefstdProfileMatchesRules(loaded.profile)).toEqual({ ok: true });
  });

  it("MINOR resolve: hostile root arguments never throw and still name the YAML path", () => {
    for (const bad of [42, null, undefined, {}, []]) {
      const resolved = resolveRefstdProfilePath(bad as unknown as string);
      expect(typeof resolved).toBe("string"); expect(resolved.endsWith(REFSTD_PROFILE_YAML_PATH)).toBe(true);
    }
    expect(resolveRefstdProfilePath("")).toContain(REFSTD_PROFILE_YAML_PATH);
  });
});
