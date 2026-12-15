// RED O1: OEF detection is the pinned namespace plus the pinned schema
// version, and nothing else. Every other namespace or version is refused, and
// a hostile input closes as a refusal rather than a throw. The pinned set is
// published under the namespace directory, so that layout must be admitted and
// a version directory must not; fixtures are synthetic and inline, so the lot
// runs before the laptop probe returns.
import { describe, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { detectOef, OEF_NAMESPACE, OEF_SCHEMA_VERSION } from "../../src/diagram-pivot/oef/oef-detect.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const ENCODER = new TextEncoder();
const OTHER_NAMESPACE = "http://www.opengroup.org/xsd/archimate/2.0/";
const PUBLISHED = `${OEF_NAMESPACE}archimate3_Model.xsd`;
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

describe("oef detection (O1)", () => {
  it("accepts the pinned namespace and the pinned schema version", () => {
    expect(detectOef(oef(OEF_NAMESPACE, `${OEF_NAMESPACE} ${versioned(OEF_SCHEMA_VERSION)}`))).toEqual({
      status: "ok",
      target: { namespace: OEF_NAMESPACE, schemaVersion: OEF_SCHEMA_VERSION, declared: true },
    });
  });

  it("accepts the published namespace directory and a bare file name as no version claim", () => {
    for (const location of [PUBLISHED, "archimate3_Model.xsd", "3.0/archimate3_Model.xsd", `${OEF_NAMESPACE} ${PUBLISHED}`]) {
      const result = detectOef(oef(OEF_NAMESPACE, location));
      expect(result.status === "ok" ? result.target.declared : true).toBe(false);
    }
    expect(detectOef(oef(OEF_NAMESPACE))).toEqual({
      status: "ok",
      target: { namespace: OEF_NAMESPACE, schemaVersion: OEF_SCHEMA_VERSION, declared: false },
    });
  });

  it("refuses every other namespace", () => {
    expect(refusal(oef(OTHER_NAMESPACE, `${OTHER_NAMESPACE} archimate3_Model.xsd`)))
      .toEqual([["graph-codec-out-of-scope", "oef.namespace"]]);
  });

  it("refuses every other declared schema version, however it is spelled", () => {
    const declared = [
      versioned("3.2"),
      versioned("2.0"),
      versioned("3.2", "https"),
      versioned("3.0/3.2"),
      versioned("3.1/3.2"),
      "3.2/archimate3_Model.xsd",
      "./3.2/archimate3_Model.xsd",
      `junk ${OEF_NAMESPACE} ${versioned("3.2")}`,
    ];
    for (const location of declared) expect(refusal(oef(OEF_NAMESPACE, location))).toEqual(versionRefusal);
  });

  it("refuses hostile input without throwing", () => {
    const hostile: readonly Uint8Array[] = [
      new Uint8Array(),
      ENCODER.encode("this is not xml at all"),
      new Uint8Array(READ_BOUNDS.file.bytes + 1),
    ];
    for (const bytes of hostile) {
      expect(() => detectOef(bytes)).not.toThrow();
      expect(detectOef(bytes).status).toBe("refused");
    }
    expect(refusal(hostile[0]!)).toEqual([["codec-read-malformed", "xml"]]);
    expect(refusal(hostile[1]!)).toEqual([["codec-read-malformed", "xml"]]);
    expect(refusal(hostile[2]!)).toEqual([["codec-read-too-large", "file.bytes"]]);
  });
});
