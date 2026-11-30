import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";
import { deepFreeze } from "./freeze.js";

/** Recorded BPMN profile identity per owner ruling (spec E-1). */
export const BPMN_PROFILE_ID = "bpmn@2" as const;
export const BPMN_MODDLE_VERSION = "10.3.1" as const;
export const BPMN_MODDLE_VENDOR_DIR = resolve(
  fileURLToPath(new URL("./vendor/bpmn-moddle-10.3.1", import.meta.url)),
);
export const OMG_BPMN_VENDOR_DIR = resolve(fileURLToPath(new URL("./vendor/omg-bpmn-20", import.meta.url)));
export const OMG_BPMN_PINS_SHA256 = "5c416ff8517768ed041832378b0ecd8b61a9276b5bf8c5e265b13d35f51fd712" as const;

/** Recorded SHA-256 digests of the vendored bpmn-moddle 10.3.1 files (spec §2.2). */
export const BPMN_LICENSE_SHA256 =
  "3082b548bd9c98364ebbed1cbd40bfe1721c7edf2376f26f25fb06c729cc077a" as const;
export const BPMN_MODDLE_PINS_SHA256 = "bc313b94cb2ce7587e676831800d68014742469fe4fbb28335b39ac8f2a6216f" as const;

export const BPMN_RESOURCE_SHA256 = deepFreeze({
  "resources/bpmn/json/bpmn.json":
    "ae16ae96f24115f461ac6f57133546b88306fb37542f2d70c49f67b14d9400e7",
  "resources/bpmn/json/bpmndi.json":
    "047c57936c9c9cce6d5d9da7c07e80fbdcb8dfa00ac734f60e97b680f44d03aa",
  "resources/bpmn/json/dc.json":
    "91e124b7af094303e60af5f493e56587705af34de926a43915f469bbbbce42e9",
  "resources/bpmn/json/di.json":
    "dfe43b92531ea584c90a043c66c43ec2caeafc9473b11b00609cc679ddf74057",
} as const);

/** SHA-256 of RFC 8785 canonical JSON of the four { path, sha256 } pairs sorted by path. */
export const RESOURCES_DIGEST =
  "2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308" as const;
export const resourcesDigest = RESOURCES_DIGEST;

/** G0 Pin shape for `moddleTestPin` (spec §2.3, §8.2). */
export const MODDLE_TEST_PIN = deepFreeze({
  id: "bpmn-moddle",
  version: BPMN_MODDLE_VERSION,
  contentDigest: resourcesDigest,
} as const);

export interface VendoredFilePin {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export const BPMN_VENDORED_FILES: readonly VendoredFilePin[] = deepFreeze([
  { path: "LICENSE", bytes: 1087, sha256: BPMN_LICENSE_SHA256 },
  { path: "resources/bpmn/json/bpmn.json", bytes: 60407,
    sha256: BPMN_RESOURCE_SHA256["resources/bpmn/json/bpmn.json"] },
  { path: "resources/bpmn/json/bpmndi.json", bytes: 4077,
    sha256: BPMN_RESOURCE_SHA256["resources/bpmn/json/bpmndi.json"] },
  { path: "resources/bpmn/json/dc.json", bytes: 1774, sha256: BPMN_RESOURCE_SHA256["resources/bpmn/json/dc.json"] },
  { path: "resources/bpmn/json/di.json", bytes: 4866, sha256: BPMN_RESOURCE_SHA256["resources/bpmn/json/di.json"] },
] as const);

export const OMG_XSD_FILES: readonly VendoredFilePin[] = deepFreeze([
  { path: "BPMN20.xsd", bytes: 1941, sha256: "a07c159cb0594573dd7c97b1370dd116112378f377e43c89a8bf512ac5030705" },
  { path: "Semantic.xsd", bytes: 62507, sha256: "c4318842f7d2bbc262d7954c9452c501db16f0868eac0b8732ec5d7fb384d9a7" },
] as const);

export interface PinVerificationResult {
  readonly ok: boolean;
  readonly mismatches: readonly string[];
  readonly resourcesDigest: string;
  readonly files: readonly VendoredFilePin[];
}

/** Computes `resourcesDigest` per §2.2 point 5 (RFC 8785 over sorted `{ path, sha256 }`). */
export function computeResourcesDigest(entries: readonly Pick<VendoredFilePin, "path" | "sha256">[]): string {
  const sorted = [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map(({ path, sha256 }) => ({ path, sha256 }));
  return sha256Hex(canonicalBytes(sorted));
}

function checkManifest(dir: string, expected: readonly VendoredFilePin[], pinsSha: string) {
  const mismatches: string[] = [], files: VendoredFilePin[] = [];
  for (const exp of expected) try {
    const buf = readFileSync(join(dir, exp.path)), sha256 = createHash("sha256").update(buf).digest("hex");
    files.push({ path: exp.path, bytes: buf.byteLength, sha256 });
    if (buf.byteLength !== exp.bytes) mismatches.push(`bytes-mismatch:${exp.path}`);
    if (sha256 !== exp.sha256) mismatches.push(`sha256-mismatch:${exp.path}`);
  } catch { mismatches.push(`missing-file:${exp.path}`); }
  let manifest: Record<string, unknown> | null = null;
  try {
    const buf = readFileSync(join(dir, "PINS.json"));
    if (createHash("sha256").update(buf).digest("hex") !== pinsSha) mismatches.push("pins-json-sha256-mismatch");
    manifest = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
  } catch { mismatches.push("pins-json-invalid"); }
  return { files, mismatches, manifest };
}
/** Verifies vendored OMG BPMN 2.0 XSD files and omg-bpmn-20/PINS.json (§2.2). */
export function verifyOmgXsdPins(omgDir: string = OMG_BPMN_VENDOR_DIR) {
  const { mismatches, manifest } = checkManifest(omgDir, OMG_XSD_FILES, OMG_BPMN_PINS_SHA256);
  if (manifest && (manifest["standard"] !== "OMG BPMN 2.0"
      || canonicalBytes(manifest["files"]) !== canonicalBytes(OMG_XSD_FILES))) mismatches.push("pins-json-mismatch");
  return { ok: mismatches.length === 0, mismatches };
}

/** Verifies vendored file bytes, PINS.json, and `resourcesDigest` against the §2.2 pins. */
export function verifyVendoredPins(vendorDir: string = BPMN_MODDLE_VENDOR_DIR): PinVerificationResult {
  const { files, mismatches, manifest } = checkManifest(vendorDir, BPMN_VENDORED_FILES, BPMN_MODDLE_PINS_SHA256);
  const actualDigest = computeResourcesDigest(files.filter((entry) => entry.path.startsWith("resources/")));
  if (actualDigest !== RESOURCES_DIGEST) mismatches.push("resources-digest-mismatch");
  if (manifest && (manifest["package"] !== "bpmn-moddle" || manifest["version"] !== BPMN_MODDLE_VERSION
      || manifest["license"] !== "MIT" || manifest["resourcesDigest"] !== RESOURCES_DIGEST
      || canonicalBytes(manifest["files"]) !== canonicalBytes(BPMN_VENDORED_FILES))) {
    mismatches.push("pins-json-mismatch");
  }
  return { ok: mismatches.length === 0, mismatches, resourcesDigest: actualDigest, files };
}
