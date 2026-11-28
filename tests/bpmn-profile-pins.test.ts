import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import {
  BPMN_LICENSE_SHA256,
  BPMN_MODDLE_PINS_SHA256,
  BPMN_MODDLE_VENDOR_DIR,
  BPMN_MODDLE_VERSION,
  BPMN_PROFILE_ID,
  BPMN_RESOURCE_SHA256,
  BPMN_VENDORED_FILES,
  MODDLE_TEST_PIN,
  OMG_BPMN_PINS_SHA256,
  OMG_BPMN_VENDOR_DIR,
  OMG_XSD_FILES,
  RESOURCES_DIGEST,
  computeResourcesDigest,
  resourcesDigest,
  verifyOmgXsdPins,
  verifyVendoredPins,
} from "../src/bpmn-profile/pins.js";

const VENDOR_DIR = resolve(
  fileURLToPath(new URL("../src/bpmn-profile/vendor/bpmn-moddle-10.3.1", import.meta.url)),
);
const OMG_DIR = resolve(
  fileURLToPath(new URL("../src/bpmn-profile/vendor/omg-bpmn-20", import.meta.url)),
);
const EXPECTED_RESOURCES = [
  {
    path: "resources/bpmn/json/bpmn.json",
    bytes: 60407,
    sha256: "ae16ae96f24115f461ac6f57133546b88306fb37542f2d70c49f67b14d9400e7",
  },
  {
    path: "resources/bpmn/json/bpmndi.json",
    bytes: 4077,
    sha256: "047c57936c9c9cce6d5d9da7c07e80fbdcb8dfa00ac734f60e97b680f44d03aa",
  },
  {
    path: "resources/bpmn/json/dc.json",
    bytes: 1774,
    sha256: "91e124b7af094303e60af5f493e56587705af34de926a43915f469bbbbce42e9",
  },
  {
    path: "resources/bpmn/json/di.json",
    bytes: 4866,
    sha256: "dfe43b92531ea584c90a043c66c43ec2caeafc9473b11b00609cc679ddf74057",
  },
] as const;
const EXPECTED_LICENSE = {
  path: "LICENSE",
  bytes: 1087,
  sha256: "3082b548bd9c98364ebbed1cbd40bfe1721c7edf2376f26f25fb06c729cc077a",
} as const;
const EXPECTED_OMG_XSDS = [
  {
    path: "BPMN20.xsd",
    bytes: 1941,
    sha256: "a07c159cb0594573dd7c97b1370dd116112378f377e43c89a8bf512ac5030705",
  },
  {
    path: "Semantic.xsd",
    bytes: 62507,
    sha256: "c4318842f7d2bbc262d7954c9452c501db16f0868eac0b8732ec5d7fb384d9a7",
  },
] as const;
const EXPECTED_RESOURCES_DIGEST =
  "2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308";
const EXPECTED_MODDLE_PINS_BYTES = 977;
const EXPECTED_MODDLE_PINS_SHA256 =
  "bc313b94cb2ce7587e676831800d68014742469fe4fbb28335b39ac8f2a6216f";
const EXPECTED_OMG_PINS_BYTES = 370;
const EXPECTED_OMG_PINS_SHA256 =
  "5c416ff8517768ed041832378b0ecd8b61a9276b5bf8c5e265b13d35f51fd712";

describe("bpmn@2 vendored bpmn-moddle 10.3.1 pins (§2.2)", () => {
  it("exports bpmn@2 identity and §2.2 pin constants", () => {
    expect(BPMN_PROFILE_ID).toBe("bpmn@2");
    expect(BPMN_MODDLE_VERSION).toBe("10.3.1");
    expect(BPMN_MODDLE_VENDOR_DIR).toBe(VENDOR_DIR);
    expect(BPMN_LICENSE_SHA256).toBe(EXPECTED_LICENSE.sha256);
    expect(BPMN_MODDLE_PINS_SHA256).toBe(EXPECTED_MODDLE_PINS_SHA256);
    expect(BPMN_RESOURCE_SHA256).toEqual(
      Object.fromEntries(EXPECTED_RESOURCES.map((entry) => [entry.path, entry.sha256])),
    );
    expect(RESOURCES_DIGEST).toBe(EXPECTED_RESOURCES_DIGEST);
    expect(resourcesDigest).toBe(EXPECTED_RESOURCES_DIGEST);
    expect(MODDLE_TEST_PIN).toEqual({
      id: "bpmn-moddle",
      version: "10.3.1",
      contentDigest: EXPECTED_RESOURCES_DIGEST,
    });
    expect(BPMN_VENDORED_FILES).toHaveLength(5);
  });

  it("recomputes every sha256, PINS.json digest, and resourcesDigest from vendored bytes", () => {
    const pairs = EXPECTED_RESOURCES.map((expected) => {
      const buf = readFileSync(join(VENDOR_DIR, expected.path));
      const sha256 = createHash("sha256").update(buf).digest("hex");
      expect(buf.byteLength, expected.path).toBe(expected.bytes);
      expect(sha256, expected.path).toBe(expected.sha256);
      return { path: expected.path, sha256 };
    });
    const licenseBuf = readFileSync(join(VENDOR_DIR, EXPECTED_LICENSE.path));
    expect(licenseBuf.byteLength).toBe(EXPECTED_LICENSE.bytes);
    expect(createHash("sha256").update(licenseBuf).digest("hex")).toBe(EXPECTED_LICENSE.sha256);

    const sorted = [...pairs].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    expect(sha256Hex(canonicalBytes(sorted))).toBe(EXPECTED_RESOURCES_DIGEST);
    expect(computeResourcesDigest([...pairs].reverse())).toBe(EXPECTED_RESOURCES_DIGEST);

    const pinsBuf = readFileSync(join(VENDOR_DIR, "PINS.json"));
    expect(pinsBuf.byteLength).toBe(EXPECTED_MODDLE_PINS_BYTES);
    expect(createHash("sha256").update(pinsBuf).digest("hex")).toBe(EXPECTED_MODDLE_PINS_SHA256);
    const pinsJson = JSON.parse(pinsBuf.toString("utf8")) as {
      package: string;
      version: string;
      license: string;
      resourcesDigest: string;
      files: unknown[];
    };
    expect(pinsJson.package).toBe("bpmn-moddle");
    expect(pinsJson.version).toBe("10.3.1");
    expect(pinsJson.license).toBe("MIT");
    expect(pinsJson.resourcesDigest).toBe(EXPECTED_RESOURCES_DIGEST);
    expect(pinsJson.files).toEqual([EXPECTED_LICENSE, ...EXPECTED_RESOURCES]);

    expect(verifyVendoredPins(VENDOR_DIR)).toMatchObject({
      ok: true,
      mismatches: [],
      resourcesDigest: EXPECTED_RESOURCES_DIGEST,
    });
  });

  it("fails on a single-byte change to vendored files, PINS.json fields, or whitespace", () => {
    const scratch = mkdtempSync(join(tmpdir(), "bpmn-pins-mut-"));
    try {
      cpSync(VENDOR_DIR, scratch, { recursive: true });
      for (const entry of [EXPECTED_LICENSE, ...EXPECTED_RESOURCES]) {
        const target = join(scratch, entry.path);
        const original = readFileSync(target);
        const mutated = Buffer.from(original);
        mutated[0] = (mutated[0] ?? 0) ^ 0x01;
        writeFileSync(target, mutated);
        const result = verifyVendoredPins(scratch);
        expect(result.ok, entry.path).toBe(false);
        expect(result.mismatches.some((msg) => msg.includes(entry.path)), entry.path).toBe(true);
        if (entry.path !== EXPECTED_LICENSE.path) {
          expect(result.resourcesDigest).not.toBe(EXPECTED_RESOURCES_DIGEST);
        }
        writeFileSync(target, original);
      }
      const pinsTarget = join(scratch, "PINS.json");
      const origPins = readFileSync(pinsTarget);
      for (const offset of [20, 67, 2]) {
        const mutPins = Buffer.from(origPins);
        mutPins[offset] = (mutPins[offset] ?? 0) ^ 0x01;
        writeFileSync(pinsTarget, mutPins);
        expect(verifyVendoredPins(scratch).ok, `PINS.json offset ${offset}`).toBe(false);
        writeFileSync(pinsTarget, origPins);
      }
      for (const [label, from, to] of [
        ["license", '"MIT"', '"BSD"'],
        ["whitespace", '  "package"', '   "package"'],
      ] as const) {
        writeFileSync(pinsTarget, origPins.toString("utf8").replace(from, to), "utf8");
        expect(verifyVendoredPins(scratch).ok, `PINS.json ${label}`).toBe(false);
        writeFileSync(pinsTarget, origPins);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe("bpmn@2 vendored OMG BPMN 2.0 XSD pins (§2.2)", () => {
  it("verifies BPMN20.xsd, Semantic.xsd, and omg-bpmn-20/PINS.json digests", () => {
    expect(OMG_BPMN_VENDOR_DIR).toBe(OMG_DIR);
    expect(OMG_BPMN_PINS_SHA256).toBe(EXPECTED_OMG_PINS_SHA256);
    expect(OMG_XSD_FILES).toEqual(EXPECTED_OMG_XSDS);
    for (const expected of EXPECTED_OMG_XSDS) {
      const buf = readFileSync(join(OMG_DIR, expected.path));
      expect(buf.byteLength, expected.path).toBe(expected.bytes);
      expect(createHash("sha256").update(buf).digest("hex"), expected.path).toBe(expected.sha256);
    }
    const pinsBuf = readFileSync(join(OMG_DIR, "PINS.json"));
    expect(pinsBuf.byteLength).toBe(EXPECTED_OMG_PINS_BYTES);
    expect(createHash("sha256").update(pinsBuf).digest("hex")).toBe(EXPECTED_OMG_PINS_SHA256);
    expect(verifyOmgXsdPins(OMG_DIR)).toEqual({ ok: true, mismatches: [] });
  });

  it("fails on a single-byte change to BPMN20.xsd, Semantic.xsd, or omg-bpmn-20/PINS.json", () => {
    const scratch = mkdtempSync(join(tmpdir(), "omg-pins-mut-"));
    try {
      cpSync(OMG_DIR, scratch, { recursive: true });
      for (const rel of ["BPMN20.xsd", "Semantic.xsd", "PINS.json"]) {
        const target = join(scratch, rel);
        const orig = readFileSync(target);
        const mut = Buffer.from(orig);
        mut[2] = (mut[2] ?? 0) ^ 0x01;
        writeFileSync(target, mut);
        expect(verifyOmgXsdPins(scratch).ok, rel).toBe(false);
        writeFileSync(target, orig);
      }
      const omgPins = join(scratch, "PINS.json");
      const origOmgPins = readFileSync(omgPins, "utf8");
      writeFileSync(omgPins, origOmgPins.replace('  "standard"', '   "standard"'), "utf8");
      expect(verifyOmgXsdPins(scratch).ok, "omg PINS.json whitespace").toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
