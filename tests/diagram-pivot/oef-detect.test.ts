// RED O1: OEF detection is the pinned namespace plus the pinned schema
// version, and nothing else. The pins are literals here, never borrowed from
// the module, so a moved pin fails this suite instead of moving with it. A
// version is read from an OEF schema URI whatever its scheme or the case of its
// authority, and from a relative location only under the namespace it follows,
// so an unrelated hint cannot refuse a valid OEF pair. Hostile input closes as
// a refusal rather than a throw, and one long hint token never reaches a
// call-argument limit. Fixtures are synthetic and inline, so the lot runs
// before the laptop probe returns.
import { describe, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { detectOef, OEF_NAMESPACE, OEF_SCHEMA_VERSION } from "../../src/diagram-pivot/oef/oef-detect.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const ENCODER = new TextEncoder();
const PINNED_NAMESPACE = "http://www.opengroup.org/xsd/archimate/3.0/";
const PINNED_VERSION = "3.1";
const OTHER_NAMESPACE = "http://www.opengroup.org/xsd/archimate/2.0/";
const PUBLISHED = `${PINNED_NAMESPACE}archimate3_Model.xsd`;
const LOUD_AUTHORITY = "https://WWW.OPENGROUP.ORG/xsd/archimate";
const versioned = (version: string, scheme = "http") => `${scheme}://www.opengroup.org/xsd/archimate/${version}/archimate3_Model.xsd`;

/** One OEF document element: its namespace and the schemaLocation value it carries. */
function oef(namespace: string, location?: string): Uint8Array {
  const declared = location === undefined ? "" : ` xsi:schemaLocation="${location}"`;
  return ENCODER.encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:archimate="${namespace}" xmlns:xsi="${XSI}"${declared} id="m1" name="model"/>`);
}

/** The code and the path of every refusal, so each case names its own pin. */
function refusal(bytes: Uint8Array): readonly (readonly [string, string])[] {
  const result = detectOef(bytes);
  return result.status === "refused" ? result.diagnostics.map((entry) => [entry.code, entry.path ?? ""] as const) : [];
}

const versionRefusal: readonly (readonly [string, string])[] = [["codec-contract-unsupported", "oef.schemaVersion"]];
const pinned = (declared: boolean) => ({ status: "ok", target: { namespace: PINNED_NAMESPACE, schemaVersion: PINNED_VERSION, declared } });

describe("oef detection (O1)", () => {
  it("pins the namespace and the schema version as literals, not as fixtures", () => {
    expect([OEF_NAMESPACE, OEF_SCHEMA_VERSION]).toEqual([PINNED_NAMESPACE, PINNED_VERSION]);
  });

  it("accepts the pinned namespace and the pinned schema version", () => {
    expect(detectOef(oef(PINNED_NAMESPACE, `${PINNED_NAMESPACE} ${versioned(PINNED_VERSION)}`))).toEqual(pinned(true));
    expect(detectOef(oef(PINNED_NAMESPACE, `${PINNED_NAMESPACE} ${LOUD_AUTHORITY}/${PINNED_VERSION}/archimate3_Model.xsd`))).toEqual(pinned(true));
  });

  it("accepts a valid OEF pair followed by an unrelated schema hint", () => {
    expect(detectOef(oef(PINNED_NAMESPACE, `${PINNED_NAMESPACE} ${versioned(PINNED_VERSION)} urn:extension 2.0/extension.xsd`))).toEqual(pinned(true));
  });

  it("accepts the published namespace directory and a bare file name as no version claim", () => {
    for (const location of [PUBLISHED, "archimate3_Model.xsd", "3.0/archimate3_Model.xsd", `${PINNED_NAMESPACE} ${PUBLISHED}`]) {
      expect(detectOef(oef(PINNED_NAMESPACE, location))).toEqual(pinned(false));
    }
    expect(detectOef(oef(PINNED_NAMESPACE))).toEqual(pinned(false));
  });

  it("r3_ignores a foreign namespace whose path contains the OEF authority and schema path", () => {
    expect(detectOef(oef(PINNED_NAMESPACE, `${PINNED_NAMESPACE} ${versioned(PINNED_VERSION)} https://example.org/opengroup.org/xsd/archimate/3.0/ 2.0/extension.xsd`))).toEqual(pinned(true));
  });

  it("r3_accepts the root-relative namespace directory as no version claim", () => {
    expect(detectOef(oef(PINNED_NAMESPACE, "/3.0/archimate3_Model.xsd"))).toEqual(pinned(false));
  });

  it("refuses every other namespace, near-misses included", () => {
    const near = [OTHER_NAMESPACE, "http://www.opengroup.org/xsd/archimate/3.0", "http://www.opengroup.org/xsd/archimate/3.1/", "https://www.opengroup.org/xsd/archimate/3.0/"];
    for (const namespace of near) expect(refusal(oef(namespace, `${namespace} archimate3_Model.xsd`))).toEqual([["graph-codec-out-of-scope", "oef.namespace"]]);
  });

  it("refuses every other declared schema version, however it is spelled", () => {
    const declared = [
      versioned("3.2"),
      versioned("2.0"),
      versioned("3.2", "https"),
      versioned("3.0/3.2"),
      versioned("3.1/3.2"),
      versioned("3.10"),
      "3.2/archimate3_Model.xsd",
      "./3.2/archimate3_Model.xsd",
      "/3.2/archimate3_Model.xsd",
      `${LOUD_AUTHORITY}/3.2/archimate3_Model.xsd`,
      `junk ${PINNED_NAMESPACE} ${versioned("3.2")}`,
    ];
    for (const location of declared) expect(refusal(oef(PINNED_NAMESPACE, location))).toEqual(versionRefusal);
  });

  it("refuses a declaration at the end of one long hint token without throwing", () => {
    const long = `${PINNED_NAMESPACE} ${"3.1/".repeat(200_000)}3.2/archimate3_Model.xsd`;
    expect(refusal(oef(PINNED_NAMESPACE, long))).toEqual(versionRefusal);
  });

  it("refuses hostile input", () => {
    const hostile: readonly Uint8Array[] = [new Uint8Array(), ENCODER.encode("this is not xml at all"), new Uint8Array(READ_BOUNDS.file.bytes + 1)];
    expect(hostile.map(refusal)).toEqual([
      [["codec-read-malformed", "xml"]],
      [["codec-read-malformed", "xml"]],
      [["codec-read-too-large", "file.bytes"]],
    ]);
  });
});
