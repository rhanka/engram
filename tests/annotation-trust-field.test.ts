import { expect, it } from "vitest";
import { FIELD_EXTENSION_TERMS } from "../src/annotation-trust/field-extension.js";
import { parseEntry } from "../src/annotation-trust/parse.js";
import { PREFIXES, PROFILE_PIN, PROFILE_VERSION, standardTerms, TEMPLATE_REF } from "../src/annotation-trust/profile.js";
import type { Entry, Value } from "../src/annotation-trust/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

const digest = "a".repeat(64);
const schema = { id: "synthetic-field-schema", version: "1.0.0", contentDigest: digest };
const field = "office.street";
const present = { kind: "field", schema, field, value: "100 Rue Synthétique" } satisfies Value;
const absent = { kind: "field", schema, field, value: null } satisfies Value;
// @ts-expect-error Explicit absence requires a value key with null.
const missingValue: Value = { kind: "field", schema, field };
// @ts-expect-error Field values accept text or null only.
const numericValue: Value = { kind: "field", schema, field, value: 100 };
void [missingValue, numericValue];

const envelope = {
  stream: { scopeRef: "scope", subjectRef: "office", slot: field },
  template: TEMPLATE_REF,
  profile: PROFILE_PIN,
  pinsDigest: digest,
  resultDigest: digest,
  revision: 1,
  expectedRevision: 0,
  replacesHuman: null,
  requestId: "11111111-1111-4111-8111-111111111111" as Entry["requestId"],
  commandDigest: digest,
  recorderRef: "recorder",
  policyRef: "policy",
  authorityReceiptRef: "authority",
  recordedAt: "2026-11-24T00:00:00Z",
  evidence: { citations: [], evidenceRefs: [] },
  subjectVersion: "office-v1",
  actor: { kind: "ai", actorRef: "assistant", model: "model", channel: "mcp", clientRef: "client" },
} satisfies Omit<Extract<Entry, { actor: { kind: "ai" } }>, "action" | "contentDigest">;

const seal = (value: unknown, reason: Pick<Entry, "rationale" | "classReasonCode"> = {}) => {
  const preimage = { ...envelope, action: { kind: "assert", value }, ...reason };
  return { ...preimage, contentDigest: digestOfPreimage(preimage) };
};

it("parses a present field on profile 0.2.3", () => {
  expect(PROFILE_VERSION).toBe("0.2.3");
  expect(parseEntry(seal(present)).action).toStrictEqual({
    kind: "assert",
    value: { kind: "field", schema, field: "office.street", value: "100 Rue Synthétique" },
  });
});

it("parses explicit field absence", () => {
  expect(parseEntry(seal(absent)).action).toStrictEqual({
    kind: "assert",
    value: { kind: "field", schema, field: "office.street", value: null },
  });
});

it.each([
  ["empty value", { ...present, value: "" }],
  ["blank value", { ...present, value: " \t" }],
  ["untrimmed value", { ...present, value: " 100 Rue Synthétique " }],
  ["non-string value", { ...present, value: 100 }],
  ["empty field path", { ...present, field: "" }],
  ["untrimmed field path", { ...present, field: " office.street" }],
  ["floating schema pin", { ...present, schema: { ...schema, version: "latest" } }],
  ["floating schema pin on explicit absence", { ...absent, schema: { ...schema, version: "latest" } }],
  ["malformed schema digest", { ...present, schema: { ...schema, contentDigest: "bad" } }],
  ["extra schema key", { ...present, schema: { ...schema, extra: true } }],
])("rejects a field with %s", (_name, value) => {
  expect(() => parseEntry(seal(value))).toThrow(/^annotation-trust: field value malformed$/);
});

it.each([
  { ...present, extra: true },
  { kind: "field", schema, field },
])("rejects an unexpected or missing value key (%j)", (value) => {
  expect(() => parseEntry(seal(value))).toThrow(/^value has an unexpected or missing property$/);
});

it.each(["rationale", "classReasonCode"] as const)("rejects whitespace-only %s", (key) => {
  expect(() => parseEntry(seal(present, { [key]: " \t" }))).toThrow(/^annotation-trust: reason fields malformed$/);
});

it("declares a frozen field motivation under the existing Web Annotation prefix", () => {
  expect(FIELD_EXTENSION_TERMS).toStrictEqual({ motivation: ["oa:describing"] });
  const [prefix, term] = FIELD_EXTENSION_TERMS.motivation[0]!.split(":");
  expect(prefix).toBe("oa");
  expect(PREFIXES.oa + term).toBe("http://www.w3.org/ns/oa#describing");
  expect(standardTerms.motivation).toStrictEqual([
    "oa:assessing", "oa:classifying", "oa:commenting", "oa:motivatedBy", "oa:questioning",
  ]);
  expect(Object.isFrozen(FIELD_EXTENSION_TERMS)).toBe(true);
  expect(Object.isFrozen(FIELD_EXTENSION_TERMS.motivation)).toBe(true);
});
