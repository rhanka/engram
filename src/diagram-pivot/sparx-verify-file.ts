// D5 file verification shared by the CLI and the standalone runner. No filesystem or saved state.
import { admitOef } from "./oef/oef-admit.js";
import { detectOef } from "./oef/oef-detect.js";
import { projectOef } from "./oef/oef-map.js";
import { extractOefCarrier, makeOefCarrierReproject } from "./sparx-carrier-oef.js";
import { oefTagsByKey } from "./sparx-carrier-oef-join.js";
import { sparxIntegrityReport, verifySparxProjection, type SparxVerifyReport } from "./sparx-carrier-verify.js";
import { extractXmiCarrier, xmiTagsByKey } from "./sparx-carrier-xmi.js";
import { OEF_DESCRIPTOR } from "./sparx-descriptors.js";
import { sealSparxState } from "./sparx-state.js";
import { admitXmi } from "./xmi/xmi-admit.js";
import { detectXmi } from "./xmi/xmi-detect.js";
import { projectXmiArchi } from "./xmi/xmi-map-archi.js";
import { forcedStereotype } from "./xmi/xmi-write-helpers.js";
import { readXml } from "./xml-read.js";

function verifyXmi(bytes: Uint8Array): SparxVerifyReport {
  const admitted = admitXmi(bytes);
  const projected = projectXmiArchi(admitted);
  if (admitted.status === "refused") return sparxIntegrityReport("refused", projected.diagnostics);
  if (projected.status === "refused") {
    const carrier = extractXmiCarrier(admitted.root);
    return carrier.status === "unverified"
      ? sparxIntegrityReport("carrier-unverified", carrier.diagnostics)
      : sparxIntegrityReport("refused", projected.diagnostics);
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

  // A corrupt envelope stops projection during extraction. Check admission
  // before attributing that failure to the carrier.
  const admitted = admitOef(bytes);
  if (admitted.status === "refused") return sparxIntegrityReport("refused", admitted.diagnostics);
  const read = readXml(bytes);
  if (read.status === "refused") return sparxIntegrityReport("refused", read.diagnostics);
  const carrier = extractOefCarrier(read.root);
  return carrier.status === "unverified"
    ? sparxIntegrityReport("carrier-unverified", carrier.diagnostics)
    : sparxIntegrityReport("refused", observed.diagnostics);
}

/** Only a successful projection can report a missing carrier. L6 owns every exit code. */
export function verifySparxFile(bytes: Uint8Array): SparxVerifyReport {
  const xmi = detectXmi(bytes);
  if (xmi.status === "ok") return verifyXmi(bytes);
  const oef = detectOef(bytes);
  if (oef.status === "ok") return verifyOef(bytes);
  // Both detectors use the same bounded XML reader. Print a shared read error once.
  const unique = oef.diagnostics.filter(d => !xmi.diagnostics.some(x => x.code === d.code && x.path === d.path && x.message === d.message));
  return sparxIntegrityReport("refused", [...xmi.diagnostics, ...unique]);
}
