import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Sha256Digest } from "../../src/metamodel-contracts.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import type {
  AnyLineageId,
  TemplateLifecycleState,
  ThirdPartyLineageId,
} from "../../src/lineage-registry/third-party/contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_CODES } from "../../src/lineage-registry/third-party/diagnostics.js";
import {
  THIRD_PARTY_MAX_COMPOSITION_TARGETS,
  validateThirdPartyComposition,
  type CompositionTargetRecord,
} from "../../src/lineage-registry/third-party/composition.js";
import {
  validateNoCrossEmissionExtraction,
  validateNoCrossEmissionProfile,
} from "../../src/lineage-registry/third-party/cross-emission.js";
import { validateThirdPartyLineageId } from "../../src/lineage-registry/third-party/identity.js";

const compositionUrl = new URL("../../src/lineage-registry/third-party/composition.ts", import.meta.url);
const crossEmissionUrl = new URL("../../src/lineage-registry/third-party/cross-emission.ts", import.meta.url);

const EXT_UI = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
const EXT_PRES = "ext.sentropic.presentation" as ThirdPartyLineageId;
const DIGEST_A = `sha256:${"a".repeat(64)}` as Sha256Digest;
const DIGEST_B = `sha256:${"b".repeat(64)}` as Sha256Digest;
const DIGEST_C = `sha256:${"c".repeat(64)}` as Sha256Digest;

function countedLines(text: string): number {
  let inBlock = false;
  let count = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (line === "" || line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlock = true;
      continue;
    }
    count += 1;
  }
  return count;
}

function makePin(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    importAlias: "app",
    lineage: "engram",
    templateId: "app-context",
    templateVersion: "1.0.0",
    templateDigestSha256: DIGEST_A,
    ...overrides,
  };
}

function extPin(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return makePin({
    importAlias: "ui",
    lineage: EXT_UI,
    templateId: "ui",
    templateDigestSha256: DIGEST_B,
    ...overrides,
  });
}

function makeTarget(
  lineage: AnyLineageId,
  templateId: string,
  templateDigestSha256: Sha256Digest,
  extra: Partial<CompositionTargetRecord> = {},
): CompositionTargetRecord {
  return {
    lineage,
    templateId,
    templateVersion: "1.0.0",
    templateDigestSha256,
    lifecycle: "published",
    ...extra,
  };
}

function defaultRegistry(): readonly CompositionTargetRecord[] {
  return [
    makeTarget("engram", "app-context", DIGEST_A),
    makeTarget("archi", "archi", DIGEST_C),
    makeTarget(EXT_UI, "ui", DIGEST_B),
    makeTarget(EXT_PRES, "presentation", DIGEST_C),
  ];
}

function candidateDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: EXT_UI,
    id: "ui",
    version: "1.0.0",
    node_types: { Component: { definition: "UI component" } },
    composed_lineage_pins: [makePin()],
    ...overrides,
  };
}

function codesOf(doc: unknown, registry?: readonly CompositionTargetRecord[]): string[] {
  const res = validateThirdPartyComposition(doc, { registry });
  return [...res.diagnostics.map((d) => d.code)];
}

describe("third-party lineage TP-4 widened composition pins (SS4.6)", () => {
  it("should accept an ext.* domain pinning a published built-in target when the pin is exact", () => {
    const res = validateThirdPartyComposition(candidateDoc(), { registry: defaultRegistry() });
    expect(res.ok).toBe(true);
    expect(Object.isFrozen(res)).toBe(true);
    if (res.ok) {
      expect([...res.pinnedLineages]).toEqual(["engram"]);
      expect(res.pins).toHaveLength(1);
      expect(res.pins[0]).toMatchObject({ lineage: "engram", templateId: "app-context", importAlias: "app" });
      expect(res.diagnostics).toEqual([]);
      expect(Object.isFrozen(res.diagnostics)).toBe(true);
      expect(Object.isFrozen(res.pins)).toBe(true);
    }
  });

  it("should accept ext.* pinning ext.* and an engram bridge pinning ext.*", () => {
    const extToExt = validateThirdPartyComposition(candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin()] }), {
      registry: defaultRegistry(),
    });
    expect(extToExt.ok).toBe(true);
    const bridge = validateThirdPartyComposition(
      candidateDoc({ lineage: "engram", id: "ui-bridge", profile_role: "bridge", composed_lineage_pins: [extPin()] }),
      { registry: defaultRegistry() },
    );
    expect(bridge.ok).toBe(true);
    if (bridge.ok) expect([...bridge.pinnedLineages]).toEqual([EXT_UI]);
  });

  it("should refuse every built-in domain lineage pinning ext.* with MM_TP_CORE_DEPENDENCY_INVERSION", () => {
    for (const lineage of ["archi", "h2a", "track", "engram"] as const) {
      for (const extra of [{}, { profile_role: "domain" }]) {
        const res = validateThirdPartyComposition(
          candidateDoc({ lineage, composed_lineage_pins: [extPin()] , ...extra }),
          { registry: defaultRegistry() },
        );
        expect(res.ok, lineage).toBe(false);
        expect(res.diagnostics).toContainEqual(
          expect.objectContaining({
            code: "MM_TP_CORE_DEPENDENCY_INVERSION",
            severity: "error",
            path: "composed_lineage_pins[0].lineage",
            lineage: EXT_UI,
          }),
        );
      }
    }
    // The inversion guard fires even in shape-only mode (no registry supplied).
    const noRegistry = validateThirdPartyComposition(
      candidateDoc({ lineage: "engram", composed_lineage_pins: [extPin()] }),
    );
    expect(noRegistry.ok).toBe(false);
    expect(noRegistry.diagnostics.some((d) => d.code === "MM_TP_CORE_DEPENDENCY_INVERSION")).toBe(true);
  });

  it("should refuse floating pin versions and malformed digests with the reused metamodel codes", () => {
    for (const version of ["1", "1.0", "v1.0.0", "latest", 100]) {
      const res = validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: [makePin({ templateVersion: version })] }), {
        registry: defaultRegistry(),
      });
      expect(res.ok, String(version)).toBe(false);
      expect(res.diagnostics).toContainEqual(
        expect.objectContaining({ code: "MM_COMPOSE_FLOATING_VERSION", path: "composed_lineage_pins[0].templateVersion" }),
      );
    }
    for (const digest of ["abc", `sha256:${"g".repeat(64)}`, `${"a".repeat(64)}`, 7]) {
      const res = validateThirdPartyComposition(
        candidateDoc({ composed_lineage_pins: [makePin({ templateDigestSha256: digest })] }),
        { registry: defaultRegistry() },
      );
      expect(res.ok, String(digest)).toBe(false);
      expect(res.diagnostics).toContainEqual(
        expect.objectContaining({ code: "MM_COMPOSE_INVALID_DIGEST", path: "composed_lineage_pins[0].templateDigestSha256" }),
      );
    }
  });

  it("should refuse unknown, malformed, or unregistered pin lineages with MM_COMPOSE_TARGET_NOT_REGISTERED", () => {
    for (const lineage of ["foo", "ext.bad", "ext.acme", "EXT.acme.ui", "ext.acme.ui:extra", 12]) {
      const res = validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: [makePin({ lineage })] }), {
        registry: defaultRegistry(),
      });
      expect(res.ok, String(lineage)).toBe(false);
      expect(res.diagnostics).toContainEqual(
        expect.objectContaining({ code: "MM_COMPOSE_TARGET_NOT_REGISTERED", path: "composed_lineage_pins[0].lineage" }),
      );
    }
    const unregistered = validateThirdPartyComposition(
      candidateDoc({
        composed_lineage_pins: [makePin({ lineage: EXT_PRES, templateId: "missing", templateDigestSha256: DIGEST_C })],
      }),
      { registry: defaultRegistry() },
    );
    expect(unregistered.ok).toBe(false);
    expect(unregistered.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_TARGET_NOT_REGISTERED", path: "composed_lineage_pins[0]" }),
    );
    const badTemplate = validateThirdPartyComposition(
      candidateDoc({ composed_lineage_pins: [makePin({ templateId: "1bad" })] }),
      { registry: defaultRegistry() },
    );
    expect(badTemplate.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_TARGET_NOT_REGISTERED", path: "composed_lineage_pins[0].templateId" }),
    );
  });

  it("should refuse a byte-different pin digest with MM_COMPOSE_DIGEST_MISMATCH", () => {
    const res = validateThirdPartyComposition(
      candidateDoc({ composed_lineage_pins: [makePin({ templateDigestSha256: DIGEST_C })] }),
      { registry: defaultRegistry() },
    );
    expect(res.ok).toBe(false);
    expect(res.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_DIGEST_MISMATCH", path: "composed_lineage_pins[0].templateDigestSha256" }),
    );
  });

  it("should refuse duplicate or malformed importAlias values and built-in alias shadowing", () => {
    const dup = validateThirdPartyComposition(
      candidateDoc({
        composed_lineage_pins: [makePin(), makePin({ lineage: EXT_UI, templateId: "ui", templateDigestSha256: DIGEST_B })],
      }),
      { registry: defaultRegistry() },
    );
    expect(dup.ok).toBe(false);
    expect(dup.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE", path: "composed_lineage_pins[1].importAlias" }),
    );
    for (const alias of ["", "1app", "app:x", "app x"]) {
      const res = validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: [makePin({ importAlias: alias })] }), {
        registry: defaultRegistry(),
      });
      expect(res.diagnostics.some((d) => d.code === "MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE"), alias).toBe(true);
    }
    const shadow = validateThirdPartyComposition(
      candidateDoc({ composed_lineage_pins: [extPin({ importAlias: "archi" })] }),
      { registry: defaultRegistry() },
    );
    expect(shadow.ok).toBe(false);
    expect(shadow.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "MM_TP_IMPORT_ALIAS_SHADOW",
        severity: "error",
        path: "composed_lineage_pins[0].importAlias",
        lineage: EXT_UI,
        subject: "archi",
      }),
    );
    const ownName = validateThirdPartyComposition(
      candidateDoc({
        composed_lineage_pins: [makePin({ importAlias: "archi", lineage: "archi", templateId: "archi", templateDigestSha256: DIGEST_C })],
      }),
      { registry: defaultRegistry() },
    );
    expect(ownName.ok).toBe(true);
  });

  it("should refuse retired, suspended, and revoked pin targets with MM_TP_PIN_TARGET_REVOKED", () => {
    for (const lifecycle of ["retired", "suspended", "revoked"] as const satisfies readonly TemplateLifecycleState[]) {
      const registry = [
        makeTarget("engram", "app-context", DIGEST_A),
        makeTarget(EXT_UI, "ui", DIGEST_B, { lifecycle }),
      ];
      const res = validateThirdPartyComposition(candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin()] }), { registry });
      expect(res.ok, lifecycle).toBe(false);
      expect(res.diagnostics).toContainEqual(
        expect.objectContaining({
          code: "MM_TP_PIN_TARGET_REVOKED",
          severity: "error",
          path: "composed_lineage_pins[0]",
          lineage: EXT_UI,
        }),
      );
    }
  });

  it("should warn MM_TP_PIN_TARGET_DEPRECATED without refusing deprecated or superseded pin targets", () => {
    for (const lifecycle of ["deprecated", "superseded"] as const satisfies readonly TemplateLifecycleState[]) {
      const registry = [
        makeTarget("engram", "app-context", DIGEST_A),
        makeTarget(EXT_UI, "ui", DIGEST_B, { lifecycle }),
      ];
      const res = validateThirdPartyComposition(candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin()] }), { registry });
      expect(res.ok, lifecycle).toBe(true);
      if (res.ok) {
        expect(res.diagnostics).toContainEqual(
          expect.objectContaining({
            code: "MM_TP_PIN_TARGET_DEPRECATED",
            severity: "warning",
            path: "composed_lineage_pins[0]",
            lineage: EXT_UI,
          }),
        );
        expect(res.pins).toHaveLength(1);
      }
    }
  });

  it("should refuse draft pin targets except for an explicit draft bridge candidate", () => {
    const registry = [
      makeTarget("engram", "app-context", DIGEST_A),
      makeTarget(EXT_UI, "ui", DIGEST_B, { lifecycle: "draft" }),
    ];
    const published = validateThirdPartyComposition(candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin()] }), { registry });
    expect(published.ok).toBe(false);
    expect(published.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_TARGET_NOT_REGISTERED", path: "composed_lineage_pins[0]" }),
    );
    const draftBridge = validateThirdPartyComposition(
      candidateDoc({ lineage: "engram", id: "ui-bridge", profile_role: "bridge", composed_lineage_pins: [extPin()] }),
      { registry, lifecycle: "draft" },
    );
    expect(draftBridge.ok).toBe(true);
    const publishedBridge = validateThirdPartyComposition(
      candidateDoc({ lineage: "engram", id: "ui-bridge", profile_role: "bridge", composed_lineage_pins: [extPin()] }),
      { registry, lifecycle: "published" },
    );
    expect(publishedBridge.ok).toBe(false);
  });

  it("should refuse an explicit null lifecycle on a pin target as an unknown lifecycle (fail closed)", () => {
    const nullLifecycle = makeTarget("engram", "app-context", DIGEST_A, {
      lifecycle: null as unknown as TemplateLifecycleState,
    });
    const res = validateThirdPartyComposition(candidateDoc(), { registry: [nullLifecycle] });
    expect(res.ok).toBe(false);
    expect(res.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "MM_COMPOSE_TARGET_NOT_REGISTERED",
        path: "composed_lineage_pins[0]",
        message: expect.stringContaining("unknown lifecycle null"),
      }),
    );
    const absentLifecycle = makeTarget("engram", "app-context", DIGEST_A, { lifecycle: undefined });
    expect(validateThirdPartyComposition(candidateDoc(), { registry: [absentLifecycle] }).ok).toBe(true);
  });

  it("should pin a chartered spoof-prefix lineage that the identity stage accepted (SS1.3 item 2, SS4.6 rule 1)", () => {
    const spoof = "ext.engram-x.ui";
    expect(validateThirdPartyLineageId(spoof, { charteredPublisherIds: ["engram-x"] }).ok).toBe(true);
    expect(validateThirdPartyLineageId(spoof).ok).toBe(false);
    const registry = [makeTarget(spoof as ThirdPartyLineageId, "ui", DIGEST_B)];
    const res = validateThirdPartyComposition(
      candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin({ lineage: spoof, templateId: "ui", templateDigestSha256: DIGEST_B })] }),
      { registry },
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect([...res.pinnedLineages]).toEqual([spoof]);
    const unregistered = validateThirdPartyComposition(
      candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin({ lineage: spoof, templateId: "missing", templateDigestSha256: DIGEST_B })] }),
      { registry },
    );
    expect(unregistered.ok).toBe(false);
    expect(unregistered.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_TARGET_NOT_REGISTERED", path: "composed_lineage_pins[0]" }),
    );
    const builtinDomain = validateThirdPartyComposition(
      candidateDoc({ lineage: "engram", composed_lineage_pins: [extPin({ lineage: spoof, templateId: "ui", templateDigestSha256: DIGEST_B })] }),
      { registry },
    );
    expect(builtinDomain.diagnostics.some((d) => d.code === "MM_TP_CORE_DEPENDENCY_INVERSION")).toBe(true);
  });

  it("should detect self-pins and transitive cycles while accepting acyclic chains and diamonds", () => {
    const selfPin = validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: [extPin()] }), {
      registry: [
        makeTarget(EXT_UI, "ui", DIGEST_B),
        makeTarget("engram", "app-context", DIGEST_A),
      ],
    });
    expect(selfPin.ok).toBe(false);
    expect(selfPin.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_CYCLE_DETECTED", path: "composed_lineage_pins[0]" }),
    );

    const pinB = { importAlias: "b_v1", lineage: EXT_UI, templateId: "b", templateVersion: "1.0.0", templateDigestSha256: DIGEST_B };
    const pinA = { importAlias: "a_v1", lineage: EXT_UI, templateId: "a", templateVersion: "1.0.0", templateDigestSha256: DIGEST_A };
    const cyclic = validateThirdPartyComposition(candidateDoc({ id: "top", composed_lineage_pins: [pinA] }), {
      registry: [
        makeTarget(EXT_UI, "a", DIGEST_A, { composedLineagePins: [pinB] }),
        makeTarget(EXT_UI, "b", DIGEST_B, { composedLineagePins: [pinA] }),
      ],
    });
    expect(cyclic.ok).toBe(false);
    expect(cyclic.diagnostics.some((d) => d.code === "MM_COMPOSE_CYCLE_DETECTED")).toBe(true);

    const acyclic = validateThirdPartyComposition(candidateDoc({ id: "top", composed_lineage_pins: [pinA] }), {
      registry: [
        makeTarget(EXT_UI, "a", DIGEST_A, { composedLineagePins: [pinB] }),
        makeTarget(EXT_UI, "b", DIGEST_B),
      ],
    });
    expect(acyclic.ok).toBe(true);

    const pinC = { importAlias: "c_v1", lineage: EXT_UI, templateId: "c", templateVersion: "1.0.0", templateDigestSha256: DIGEST_C };
    const diamond = validateThirdPartyComposition(
      candidateDoc({ id: "top", composed_lineage_pins: [pinA, pinB] }),
      {
        registry: [
          makeTarget(EXT_UI, "a", DIGEST_A, { composedLineagePins: [pinC] }),
          makeTarget(EXT_UI, "b", DIGEST_B, { composedLineagePins: [pinC] }),
          makeTarget(EXT_UI, "c", DIGEST_C),
        ],
      },
    );
    expect(diamond.ok).toBe(true);
  });

  it("should refuse candidates reaching more than the bounded number of registered targets", () => {
    expect(THIRD_PARTY_MAX_COMPOSITION_TARGETS).toBe(1024);
    const depth = THIRD_PARTY_MAX_COMPOSITION_TARGETS + 5;
    const registry: CompositionTargetRecord[] = [];
    for (let i = 0; i < depth; i += 1) {
      const next = i + 1 < depth
        ? [{ importAlias: `t_${i + 1}`, lineage: EXT_UI, templateId: `t${i + 1}`, templateVersion: "1.0.0", templateDigestSha256: DIGEST_A }]
        : [];
      registry.push(makeTarget(EXT_UI, `t${i}`, DIGEST_A, { composedLineagePins: next }));
    }
    const first = { importAlias: "t_0", lineage: EXT_UI, templateId: "t0", templateVersion: "1.0.0", templateDigestSha256: DIGEST_A };
    const res = validateThirdPartyComposition(candidateDoc({ id: "top", composed_lineage_pins: [first] }), { registry });
    expect(res.ok).toBe(false);
    expect(res.diagnostics.some((d) => d.code === "MM_COMPOSE_TARGET_NOT_REGISTERED" && /1024/.test(d.message))).toBe(true);
  });

  it("should refuse external override bindings at the root and inside node types", () => {
    for (const key of ["extends", "inherits", "override_node_types", "external_overrides"]) {
      const atRoot = validateThirdPartyComposition(candidateDoc({ [key]: {} }), { registry: defaultRegistry() });
      expect(atRoot.ok, key).toBe(false);
      expect(atRoot.diagnostics).toContainEqual(
        expect.objectContaining({ code: "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", path: key }),
      );
      const inNode = validateThirdPartyComposition(
        candidateDoc({ node_types: { Component: { definition: "x", [key]: {} } } }),
        { registry: defaultRegistry() },
      );
      expect(inNode.diagnostics).toContainEqual(
        expect.objectContaining({ code: "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", path: `node_types.Component.${key}` }),
      );
    }
  });

  it("should refuse malformed pin containers and accept absent or empty pin lists", () => {
    const nonArray = validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: "engram" }), {
      registry: defaultRegistry(),
    });
    expect(nonArray.ok).toBe(false);
    expect(nonArray.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_FLOATING_VERSION", path: "composed_lineage_pins" }),
    );
    const nonRecord = validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: ["engram"] }), {
      registry: defaultRegistry(),
    });
    expect(nonRecord.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_FLOATING_VERSION", path: "composed_lineage_pins[0]" }),
    );
    const unknownKey = validateThirdPartyComposition(
      candidateDoc({ composed_lineage_pins: [makePin({ binding: "override" })] }),
      { registry: defaultRegistry() },
    );
    expect(unknownKey.ok).toBe(false);
    expect(unknownKey.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MM_COMPOSE_FLOATING_VERSION", path: "composed_lineage_pins[0].binding" }),
    );
    expect(validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: [] }), { registry: defaultRegistry() }).ok).toBe(true);
    const absent = candidateDoc();
    delete absent.composed_lineage_pins;
    expect(validateThirdPartyComposition(absent, { registry: defaultRegistry() }).ok).toBe(true);
    expect(codesOf(null)).toContain("MM_SYNTAX_NON_PLAIN_OBJECT");
  });

  it("should answer a target the candidate's viewers may not all see exactly as an unregistered one", () => {
    const doc = candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin()] });
    const hidden = [makeTarget(EXT_UI, "ui", DIGEST_B, { visibility: "private:tenant-a" })];
    const missing = validateThirdPartyComposition(doc, { registry: [] });
    expect(missing.diagnostics.map((d) => d.code)).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED"]);
    for (const visibility of [undefined, "public", "private:tenant-b"] as const) expect(validateThirdPartyComposition(doc, { registry: hidden, visibility })).toEqual(missing);
    expect(validateThirdPartyComposition(doc, { registry: hidden, visibility: "private:tenant-a" }).ok).toBe(true);
    for (const visibility of ["public", undefined] as const) expect(validateThirdPartyComposition(doc, { registry: [makeTarget(EXT_UI, "ui", DIGEST_B, { visibility })], visibility: "private:tenant-b" }).ok).toBe(true);
  });

  it("should validate pin shape without a registry when no registry is supplied", () => {
    const res = validateThirdPartyComposition(candidateDoc({ id: "ui-consumer", composed_lineage_pins: [extPin()] }));
    expect(res.ok).toBe(true);
    if (res.ok) expect([...res.pinnedLineages]).toEqual([EXT_UI]);
  });
});

describe("third-party lineage TP-4 no_cross_emission declaration (SS4.5 item 1)", () => {
  it("should refuse colon node_types keys with MM_TP_CROSS_EMISSION_FORBIDDEN", () => {
    const single = validateNoCrossEmissionProfile(candidateDoc({ node_types: { "ui:Component": { definition: "x" } } }));
    expect(single).toContainEqual(
      expect.objectContaining({
        code: "MM_TP_CROSS_EMISSION_FORBIDDEN",
        severity: "error",
        path: "node_types.ui:Component",
        lineage: EXT_UI,
        subject: "ui:Component",
      }),
    );
    const multi = validateNoCrossEmissionProfile(
      candidateDoc({ node_types: { Component: {}, "a:X": {}, "b:Y": {} } }),
    );
    expect(multi.filter((d) => d.code === "MM_TP_CROSS_EMISSION_FORBIDDEN")).toHaveLength(2);
    expect(Object.isFrozen(multi)).toBe(true);
    for (const d of multi) expect(Object.isFrozen(d)).toBe(true);
  });

  it("should never waive no_cross_emission for x_* extensions", () => {
    const doc = candidateDoc({
      x_no_cross_emission: false,
      node_types: { "ui:Component": { definition: "x" } },
    });
    expect(validateNoCrossEmissionProfile(doc).some((d) => d.code === "MM_TP_CROSS_EMISSION_FORBIDDEN")).toBe(true);
    const extraction = { nodes: [{ id: "n1", node_type: "Component", lineage: "engram" }] };
    expect(
      validateNoCrossEmissionExtraction(EXT_UI, extraction).some((d) => d.code === "MM_TP_CROSS_EMISSION_FORBIDDEN"),
    ).toBe(true);
  });

  it("should accept a clean third-party profile and still flag colon keys on built-in documents", () => {
    expect(validateNoCrossEmissionProfile(candidateDoc())).toEqual([]);
    const builtinColon = validateNoCrossEmissionProfile(
      candidateDoc({ lineage: "engram", node_types: { "app:Screen": {} } }),
    );
    expect(builtinColon).toContainEqual(
      expect.objectContaining({ code: "MM_TP_CROSS_EMISSION_FORBIDDEN", path: "node_types.app:Screen" }),
    );
  });

  it("should refuse every file_projections entry in third-party profiles with MM_FILE_SHAPE_LINEAGE_FORBIDDEN", () => {
    for (const projections of [
      { slice: { kind: "track-pr-slice" } },
      { overlay: { kind: "h2a-harness-overlay" } },
      { custom: { kind: "custom-projection" } },
      { broken: "not-an-object" },
    ]) {
      const diags = validateNoCrossEmissionProfile(candidateDoc({ file_projections: projections }));
      expect(diags.some((d) => d.code === "MM_FILE_SHAPE_LINEAGE_FORBIDDEN"), JSON.stringify(projections)).toBe(true);
    }
    const nonRecord = validateNoCrossEmissionProfile(candidateDoc({ file_projections: ["track-pr-slice"] }));
    expect(nonRecord).toContainEqual(
      expect.objectContaining({ code: "MM_FILE_SHAPE_LINEAGE_FORBIDDEN", path: "file_projections" }),
    );
    expect(validateNoCrossEmissionProfile(candidateDoc({ file_projections: {} }))).toEqual([]);
    const builtin = validateNoCrossEmissionProfile(
      candidateDoc({ lineage: "track", file_projections: { slice: { kind: "track-pr-slice" } } }),
    );
    expect(builtin.some((d) => d.code === "MM_FILE_SHAPE_LINEAGE_FORBIDDEN")).toBe(false);
  });

  it("should refuse file_projections for a chartered spoof-prefix lineage via the grammar guard (SS4.5 item 1)", () => {
    const spoof = "ext.engram-x.ui";
    expect(validateThirdPartyLineageId(spoof, { charteredPublisherIds: ["engram-x"] }).ok).toBe(true);
    expect(validateThirdPartyLineageId(spoof).ok).toBe(false);
    const diags = validateNoCrossEmissionProfile(
      candidateDoc({ lineage: spoof, file_projections: { slice: { kind: "track-pr-slice" } } }),
    );
    expect(diags).toContainEqual(
      expect.objectContaining({
        code: "MM_FILE_SHAPE_LINEAGE_FORBIDDEN",
        severity: "error",
        path: "file_projections.slice",
        lineage: spoof,
        subject: "slice",
      }),
    );
    const nonRecord = validateNoCrossEmissionProfile(candidateDoc({ lineage: spoof, file_projections: ["track-pr-slice"] }));
    expect(nonRecord).toContainEqual(
      expect.objectContaining({ code: "MM_FILE_SHAPE_LINEAGE_FORBIDDEN", path: "file_projections", lineage: spoof }),
    );
    // SS8: built-ins stay untouched — the metamodel gate remains sole owner of their projections.
    const builtin = validateNoCrossEmissionProfile(
      candidateDoc({ lineage: "engram", file_projections: { slice: { kind: "track-pr-slice" } } }),
    );
    expect(builtin.some((d) => d.code === "MM_FILE_SHAPE_LINEAGE_FORBIDDEN")).toBe(false);
  });
});

describe("third-party lineage TP-4 no_cross_emission extraction (SS4.5 item 3)", () => {
  it("should refuse extraction nodes whose explicit lineage differs from the profile lineage", () => {
    const foreign = validateNoCrossEmissionExtraction(EXT_UI, {
      nodes: [
        { id: "n1", node_type: "Component" },
        { id: "n2", node_type: "Screen", lineage: "engram" },
        { id: "n3", node_type: "Component", lineage: EXT_UI },
      ],
    });
    expect(foreign).toContainEqual(
      expect.objectContaining({
        code: "MM_TP_CROSS_EMISSION_FORBIDDEN",
        severity: "error",
        path: "nodes[1].lineage",
        lineage: EXT_UI,
        subject: "n2",
      }),
    );
    expect(foreign.filter((d) => d.code === "MM_TP_CROSS_EMISSION_FORBIDDEN")).toHaveLength(1);
    expect(Object.isFrozen(foreign)).toBe(true);

    const nonString = validateNoCrossEmissionExtraction(EXT_UI, { nodes: [{ id: "n1", lineage: 42 }] });
    expect(nonString).toContainEqual(
      expect.objectContaining({ code: "MM_TP_CROSS_EMISSION_FORBIDDEN", path: "nodes[0].lineage" }),
    );
  });

  it("should refuse colon node_type extraction nodes and malformed extractions fail closed", () => {
    const colon = validateNoCrossEmissionExtraction(EXT_UI, { nodes: [{ id: "n1", node_type: "app:Screen" }] });
    expect(colon).toContainEqual(
      expect.objectContaining({ code: "MM_TP_CROSS_EMISSION_FORBIDDEN", path: "nodes[0].node_type", subject: "n1" }),
    );
    for (const bad of [null, "x", [], {}, { nodes: "x" }, { nodes: [42] }]) {
      const diags = validateNoCrossEmissionExtraction(EXT_UI, bad);
      expect(diags.length, JSON.stringify(bad)).toBeGreaterThan(0);
      expect(diags.every((d) => d.code === "MM_TP_CROSS_EMISSION_FORBIDDEN")).toBe(true);
    }
    // Unknown-but-local node types stay owned by validateProfileExtraction membership (SS4.5 item 3).
    expect(validateNoCrossEmissionExtraction(EXT_UI, { nodes: [{ id: "n1", node_type: "Screen" }] })).toEqual([]);
    expect(validateNoCrossEmissionExtraction(EXT_UI, { nodes: [] })).toEqual([]);
  });

  it("should refuse a non-third-party profile lineage at the extraction gate runtime guard", () => {
    for (const bad of ["engram", "archi", "", "ext.bad", 42, null]) {
      const diags = validateNoCrossEmissionExtraction(bad as never, { nodes: [{ id: "n1", lineage: bad, node_type: "Screen" }] });
      expect(diags.length, String(bad)).toBe(1);
      expect(diags[0]).toMatchObject({ code: "MM_TP_CROSS_EMISSION_FORBIDDEN", path: "lineage", lineage: null });
    }
  });
});

describe("third-party lineage TP-4 invariants", () => {
  it("should keep VALID_LINEAGES and the 40 metamodel codes unchanged and emit only registered codes", () => {
    expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
    expect(METAMODEL_DIAGNOSTIC_CODES).toHaveLength(40);
    const emitted = new Set<string>();
    for (const d of validateThirdPartyComposition(candidateDoc({ composed_lineage_pins: [extPin({ importAlias: "archi" })] }), {
      registry: defaultRegistry(),
    }).diagnostics) emitted.add(d.code);
    for (const d of validateThirdPartyComposition(
      candidateDoc({ lineage: "engram", composed_lineage_pins: [extPin()] }),
      { registry: defaultRegistry() },
    ).diagnostics) emitted.add(d.code);
    for (const d of validateNoCrossEmissionProfile(candidateDoc({ node_types: { "a:X": {} }, file_projections: { p: { kind: "track-pr-slice" } } }))) {
      emitted.add(d.code);
    }
    for (const d of validateNoCrossEmissionExtraction(EXT_UI, { nodes: [{ lineage: "engram" }] })) emitted.add(d.code);
    expect(emitted).toContain("MM_TP_CROSS_EMISSION_FORBIDDEN");
    expect(emitted).toContain("MM_TP_CORE_DEPENDENCY_INVERSION");
    for (const code of emitted) {
      if (code.startsWith("MM_TP_")) expect(THIRD_PARTY_DIAGNOSTIC_CODES, code).toContain(code);
      else expect(METAMODEL_DIAGNOSTIC_CODES, code).toContain(code);
    }
  });

  it("should keep both new production files within the 150 counted-line cap and free of dynamic loading", () => {
    for (const [url, name] of [[compositionUrl, "composition.ts"], [crossEmissionUrl, "cross-emission.ts"]] as const) {
      const text = readFileSync(url, "utf8");
      expect(countedLines(text), name).toBeLessThanOrEqual(150);
      expect(text, name).not.toMatch(/\bimport\s*\(|\brequire\s*\(|\beval\s*\(|new\s+Function\b/);
    }
  });
});



