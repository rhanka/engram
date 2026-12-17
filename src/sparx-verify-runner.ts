// The standalone Node entry. All carrier decisions and report formatting stay in diagram-pivot.
import { readFileSync, statSync } from "node:fs";
import { checkLimit } from "./diagram-pivot/bounds.js";
import { invalid } from "./diagram-pivot/check-internal.js";
import { admitOef } from "./diagram-pivot/oef/oef-admit.js";
import { detectOef } from "./diagram-pivot/oef/oef-detect.js";
import { projectOef } from "./diagram-pivot/oef/oef-map.js";
import { extractOefCarrier, makeOefCarrierReproject, type OefCarrierExtraction } from "./diagram-pivot/sparx-carrier-oef.js";
import { oefTagsByKey } from "./diagram-pivot/sparx-carrier-oef-join.js";
import { sparxIntegrityReport, verifySparxProjection, type SparxVerifyReport } from "./diagram-pivot/sparx-carrier-verify.js";
import { extractXmiCarrier, xmiTagsByKey, type XmiCarrierExtraction } from "./diagram-pivot/sparx-carrier-xmi.js";
import { OEF_DESCRIPTOR } from "./diagram-pivot/sparx-descriptors.js";
import { sealSparxState } from "./diagram-pivot/sparx-state.js";
import { admitXmi } from "./diagram-pivot/xmi/xmi-admit.js";
import { detectXmi } from "./diagram-pivot/xmi/xmi-detect.js";
import { projectXmiArchi } from "./diagram-pivot/xmi/xmi-map-archi.js";
import { forcedStereotype } from "./diagram-pivot/xmi/xmi-write-helpers.js";
import { readXml } from "./diagram-pivot/xml-read.js";

// On projection failure, retain the more specific carrier verdict for an admitted file.
// For successful projections L6 handles the envelope (including its absence) directly.
function carrierFailure(carrier: XmiCarrierExtraction | OefCarrierExtraction): SparxVerifyReport | undefined {
  if (carrier.status === "missing") return sparxIntegrityReport("carrier-missing", []);
  if (carrier.status === "unverified") return sparxIntegrityReport("carrier-unverified", carrier.diagnostics);
  return undefined;
}

function verifyXmi(bytes: Uint8Array): SparxVerifyReport {
  const admitted = admitXmi(bytes);
  const projected = projectXmiArchi(admitted);
  if (admitted.status === "refused") return sparxIntegrityReport("refused", projected.diagnostics);
  if (projected.status === "refused") {
    return carrierFailure(extractXmiCarrier(admitted.root)) ?? sparxIntegrityReport("refused", projected.diagnostics);
  }
  return verifySparxProjection({
    ...projected,
    tags: xmiTagsByKey(admitted.root, admitted.bound),
    forcedStereotypeFor: (_, record) => forcedStereotype(() => undefined, record),
  });
}

function verifyOef(bytes: Uint8Array): SparxVerifyReport {
  // The OEF mapper binds tool-issued identifiers for this projection only.
  // No prior bindings are read or saved. The carrier remains the sole reference.
  const empty = sealSparxState({ codec: OEF_DESCRIPTOR.id, version: OEF_DESCRIPTOR.version, bindings: [], baselines: [] });
  if (empty.status === "refused") return sparxIntegrityReport("refused", empty.diagnostics);
  const observed = makeOefCarrierReproject(input => projectOef(input, { state: empty.state }))(bytes);
  if (observed.status === "ok") return verifySparxProjection({ ...observed, tags: oefTagsByKey(observed) });

  // Projection refuses both corrupt envelopes and orphaned properties. Only after
  // pinned OEF admission succeeds can those failures be reported as carrier faults.
  const admitted = admitOef(bytes);
  if (admitted.status === "refused") return sparxIntegrityReport("refused", admitted.diagnostics);
  const read = readXml(bytes);
  if (read.status === "refused") return sparxIntegrityReport("refused", read.diagnostics);
  return carrierFailure(extractOefCarrier(read.root)) ?? sparxIntegrityReport("refused", observed.diagnostics);
}

function verify(bytes: Uint8Array): SparxVerifyReport {
  const xmi = detectXmi(bytes);
  if (xmi.status === "ok") return verifyXmi(bytes);
  const oef = detectOef(bytes);
  if (oef.status === "ok") return verifyOef(bytes);
  // Both detectors use the same bounded XML reader. Print a shared read error once.
  const unique = oef.diagnostics.filter(d => !xmi.diagnostics.some(x => x.code === d.code && x.path === d.path && x.message === d.message));
  return sparxIntegrityReport("refused", [...xmi.diagnostics, ...unique]);
}

function run(args: string[]): SparxVerifyReport {
  const [file] = args;
  if (args.length !== 1 || !file) {
    return sparxIntegrityReport("refused", [invalid("file", "Usage: node engram-sparx-verify.mjs <exported-file>")]);
  }
  try {
    const stat = statSync(file);
    if (!stat.isFile()) return sparxIntegrityReport("refused", [invalid("file", "expected a regular file")]);
    const limit = checkLimit("file.bytes", stat.size);
    if (limit.status === "refused") return sparxIntegrityReport("refused", limit.diagnostics);
    return verify(readFileSync(file));
  } catch {
    return sparxIntegrityReport("refused", [invalid("file", "the export could not be read")]);
  }
}

const report = run(process.argv.slice(2));
process.stdout.write(report.text + "\n");
process.exitCode = report.exitCode;
