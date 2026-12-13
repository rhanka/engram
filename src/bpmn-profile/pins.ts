// Node half of the vendored-pin module (§2.2): resolves the vendor directories
// from this module's own URL and verifies the bytes on disk. Every literal pin
// lives in ./pins-constants.js and is re-exported here unchanged, so existing
// importers keep one import path.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import {
  BPMN_MODDLE_PINS_SHA256, BPMN_MODDLE_VERSION, BPMN_VENDORED_FILES, OMG_BPMN_PINS_SHA256, OMG_XSD_FILES,
  RESOURCES_DIGEST, computeResourcesDigest, type PinVerificationResult, type VendoredFilePin,
} from "./pins-constants.js";

export * from "./pins-constants.js";

export const BPMN_MODDLE_VENDOR_DIR = resolve(
  fileURLToPath(new URL("./vendor/bpmn-moddle-10.3.1", import.meta.url)),
);
export const OMG_BPMN_VENDOR_DIR = resolve(fileURLToPath(new URL("./vendor/omg-bpmn-20", import.meta.url)));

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
