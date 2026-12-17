import { describe, expect, it } from "vitest";
import { isExactVersion } from "../src/ontology-guardian/admission.js";
import type { Pin as GuardianPin } from "../src/ontology-guardian/types.js";
import { lockPins, type LinkedSource, type Pin, type EntryPin } from "../src/retrieval/linked/index.js";

const actualDigest = "a".repeat(64);
const pin: GuardianPin = { id: "ALPHA", version: "1.0.0", contentDigest: actualDigest };
const member = { namespace: "example-catalog", kind: "guardian" as const, pin, actualDigest };
const catalog = { ...member, kind: "catalog" as const, verificationMethod: "sha256-canonical-json" };
const integrity = expect.objectContaining({ code: "integrity_failure" });

describe("linked-pins", () => {
  it("locks copied pins in input order, by namespace and ID, with separate verification metadata", async () => {
    const pins = lockPins([member, { ...catalog, namespace: "other" }]);
    const source: LinkedSource = { manifestDigest: actualDigest, pins, readBlock: async () => new Uint8Array() };
    const first: Pin = source.pins[0]!.pin;
    expect(first).toStrictEqual(pin);
    expect(first).not.toBe(pin);
    expect(Object.keys(first).sort()).toEqual(["contentDigest", "id", "version"]);
    expect(pins).toEqual([{ namespace: member.namespace, kind: "guardian", pin },
      { namespace: "other", kind: "catalog", verificationMethod: catalog.verificationMethod, pin }]);
    for (const value of [pins, ...pins, ...pins.map(p => p.pin)]) expect(Object.isFrozen(value)).toBe(true);
    expect(await source.readBlock(actualDigest)).toBeInstanceOf(Uint8Array);
  });

  it.each(["1", "0.2", "1.0.0-beta.2+build.3", "01", "3.x", "^1.0.0", "2.0.0-"])("matches Guardian for %s", version => {
    const lock = () => lockPins([{ ...member, pin: { ...pin, version } }]);
    if (isExactVersion(version)) expect(lock()[0]!.pin.version).toBe(version);
    else expect(lock).toThrow(integrity);
  });

  it("refuses a null definitions list", () => {
    expect(() => lockPins(null as never)).toThrow(integrity);
  });

  it.each([null, 1])("refuses a non-object pin (%s)", raw => {
    expect(() => lockPins([{ ...member, pin: raw as never }])).toThrow(integrity);
  });

  it("refuses a pin ID with leading whitespace", () => {
    expect(() => lockPins([{ ...member, pin: { ...pin, id: " ALPHA" } }])).toThrow(integrity);
  });

  it("refuses a whitespace-only catalog verification method", () => {
    expect(() => lockPins([{ ...catalog, verificationMethod: "   " }])).toThrow(integrity);
  });

  it("does not silently drop missing definitions or non-enumerable pin fields", () => {
    expect(() => lockPins(new Array(1))).toThrow(integrity);
    const hidden = Object.defineProperty({ ...pin }, "version", { enumerable: false });
    expect(() => lockPins([{ ...member, pin: hidden }])).toThrow(integrity);
  });

  it.each([
    ["duplicate definition", member],
    ["competing version", { ...member, pin: { ...pin, version: "2" } }],
    ["competing digest", { ...member, actualDigest: "b".repeat(64), pin: { ...pin, contentDigest: "b".repeat(64) } }],
    ["competing method", catalog],
  ] as const)("refuses %s", (_, other) => {
    expect(() => lockPins([member, other])).toThrow(integrity);
  });

  it.each([
    { ...member, actualDigest: "b".repeat(64) },
    { ...member, pin: { ...pin, namespace: "extra" } },
    { ...member, pin: { ...pin, id: "" } },
    { ...member, pin: { ...pin, version: "latest" } },
    { ...member, actualDigest: "A".repeat(64), pin: { ...pin, contentDigest: "A".repeat(64) } },
    { ...catalog, verificationMethod: "" },
    { ...member, kind: "unknown" },
  ])("refuses mismatches and malformed definitions %#", definition => {
    expect(() => lockPins([definition as EntryPin & { actualDigest: string }])).toThrow(integrity);
  });
});
