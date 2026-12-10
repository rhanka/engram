// Sparx bridge C1: envelope version gate, closed envelope and generated-artifact parity (spec §4.1).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  SPARX_BRIDGE_DIGEST_PATTERN,
  SPARX_BRIDGE_ENVELOPE_FIELDS,
  SPARX_BRIDGE_FORMAT,
  SPARX_BRIDGE_PAYLOAD_MAJOR,
  SPARX_BRIDGE_PAYLOAD_MINORS,
  SPARX_BRIDGE_PAYLOAD_SCHEMA_ID,
  SPARX_BRIDGE_RECORD_RESOURCES,
  SPARX_BRIDGE_UUID_PATTERN,
  generatePublishedPayloadSchema,
  readPayloadEnvelope,
} from "../src/sparx-bridge/contract.js";

const ARTIFACT = new URL("../src/sparx-bridge/schema/payload-v1.json", import.meta.url);
const published = (): Record<string, any> => JSON.parse(readFileSync(ARTIFACT, "utf8"));

const digest = (seed: string): string => `sha256:${seed.repeat(64).slice(0, 64)}`;
const envelope = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  format: SPARX_BRIDGE_FORMAT,
  version: { major: 1, minor: 0 },
  kind: "desired",
  documentId: "customer-model",
  documentNamespace: "5e5919c6-36b7-4cc9-908c-02bf36f86201",
  sourceRevision: 4,
  profileRefs: ["contract@1"],
  mappingDigest: digest("a"),
  conventionProfile: "contract-strict",
  conventionDigest: digest("b"),
  baselineDigest: null,
  projectBinding: null,
  coverage: "complete",
  elements: [],
  connectors: [],
  diagrams: [],
  tombstones: [],
  diagnostics: [],
  ...overrides,
});
const refusal = (input: unknown): { code: string; severity: string; path: string }[] => {
  const result = readPayloadEnvelope(input);
  return result.ok ? [] : result.diagnostics.map(({ code, severity, path }) => ({ code, severity, path }));
};

describe("sparx bridge payload contract v1 (C1)", () => {
  it("unknown_payload_major_refused", () => {
    expect(refusal(envelope({ version: { major: 2, minor: 0 } }))).toEqual([
      { code: "unsupported_payload_version", severity: "error", path: "/version" },
    ]);
    expect(refusal(envelope({ version: { major: 0, minor: 0 } }))).toEqual([
      { code: "unsupported_payload_version", severity: "error", path: "/version" },
    ]);
  });

  it("accepts the supported major and each explicitly declared minor", () => {
    const result = readPayloadEnvelope(envelope());
    expect(result.ok).toBe(true);
    expect(result.ok ? result.envelope.version : null).toEqual({ major: SPARX_BRIDGE_PAYLOAD_MAJOR, minor: 0 });
  });

  it("refuses a minor the reader did not declare as compatible", () => {
    const undeclaredMinor = Math.max(...SPARX_BRIDGE_PAYLOAD_MINORS) + 1;
    expect(refusal(envelope({ version: { major: 1, minor: undeclaredMinor } }))).toEqual([
      { code: "unsupported_payload_version", severity: "error", path: "/version" },
    ]);
  });

  it("refuses a malformed version as invalid_payload, never as a version gap", () => {
    expect(refusal(envelope({ version: { major: "2", minor: 0 } })).map((entry) => entry.code)).toEqual(["invalid_payload"]);
    expect(refusal(envelope({ version: { major: 2 } })).map((entry) => entry.code)).toEqual(["invalid_payload"]);
    expect(refusal(envelope({ version: { major: 2, minor: 0, patch: 1 } })).map((entry) => entry.code)).toEqual(["invalid_payload"]);
    expect(refusal(envelope({ version: -2 })).map((entry) => entry.code)).toEqual(["invalid_payload"]);
  });

  it("refuses an undeclared envelope field before accepting anything else", () => {
    expect(refusal(envelope({ internalRationale: "local only" }))).toEqual([
      { code: "invalid_payload", severity: "error", path: "/internalRationale" },
    ]);
  });

  it("refuses a missing declared field", () => {
    const incomplete = envelope();
    delete incomplete.coverage;
    expect(refusal(incomplete).map((entry) => entry.path)).toEqual(["/coverage"]);
  });

  it("published_schema_matches_runtime_validator", () => {
    const text = readFileSync(ARTIFACT, "utf8");
    expect(text).toBe(generatePublishedPayloadSchema());
    expect(Math.max(...text.split("\n").map((line) => line.length))).toBeLessThanOrEqual(160);
    const schema = published();
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.$id).toBe(SPARX_BRIDGE_PAYLOAD_SCHEMA_ID);
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties)).not.toContain("namespace");
    expect(Object.keys(schema.properties)).toContain("documentNamespace");
    expect(Object.keys(schema.properties).sort()).toEqual([...SPARX_BRIDGE_ENVELOPE_FIELDS].sort());
    expect([...schema.required].sort()).toEqual([...SPARX_BRIDGE_ENVELOPE_FIELDS].sort());
    expect(schema.properties.documentNamespace.pattern).toBe(SPARX_BRIDGE_UUID_PATTERN);
    expect(schema.properties.mappingDigest.pattern).toBe(SPARX_BRIDGE_DIGEST_PATTERN);
    expect(schema.properties.version.properties.major.const).toBe(SPARX_BRIDGE_PAYLOAD_MAJOR);
    const declaredMinor = schema.properties.version.properties.minor;
    expect(declaredMinor.const !== undefined ? [declaredMinor.const] : declaredMinor.enum).toEqual([...SPARX_BRIDGE_PAYLOAD_MINORS]);
  });

  it("staged record resources reject every record until C4 and C5 register them", () => {
    const schema = published();
    for (const [field, resource] of Object.entries(SPARX_BRIDGE_RECORD_RESOURCES)) {
      expect(schema.properties[field].items).toEqual({ $ref: `#/$defs/${resource}` });
      expect(schema.$defs[resource]).toEqual({ not: {} });
      expect(refusal(envelope({ [field]: [{ id: "customer" }] })).map((entry) => entry.path)).toEqual([`/${field}/0`]);
    }
  });
});
