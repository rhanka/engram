// engram.sparx-bridge/0.1 — OEF detection (lot O1).
// Scope is detection alone: the pinned namespace and the pinned schema version
// are recognised, every other one is refused, and no parser is written here.
// The bytes go through the shared bounded reader (xml-read.ts), which returns a
// closed refusal instead of throwing, so hostile input never throws out of this
// module either.
//
// Version evidence is the document element's own declaration. The pinned set is
// published under the namespace directory itself
// (`.../archimate/3.0/archimate3_Model.xsd`), so that directory is the namespace
// and not a version claim: a schema URI that names the namespace directory, or a
// bare file name, declares no version and leaves the pin standing. A schema URI
// that names another version directory (`.../archimate/3.2/...`, and
// `.../archimate/3.0/3.2/...` alike) declares that version, and a declared
// version other than the pin is refused. A URI outside the OEF schema path says
// nothing about OEF, whatever version it names. The version is read from every
// URI token of the `xsi:schemaLocation` value rather than from the pair it sits
// in, so a shifted pair, an odd token count or a different scheme cannot hide a
// declaration. Only the document element is read: XML Schema gives
// `xsi:schemaLocation` its meaning there alone. An absent declaration is not a
// declaration of another target — an OEF 3.x export may omit the hint — so
// `declared` reports which case the result is rather than hiding it.
//
// A wrong namespace is `graph-codec-out-of-scope`. A wrong declared version is
// `codec-contract-unsupported`, the closed code for a declared version this
// build does not implement, and the reading of the erratum's "existing
// version-mismatch code" this lot records for the conductor: `codec-state-version`
// is bound to the state payload (state.ts) and cannot serve a file, and
// `graph-codec-out-of-scope` is bound by §OEF to O3's fidelity classification.
// Both refusals name the failed pin in `path`. Registration, the closed
// inventory and projection belong to later lots (SH1, O2, O3); no descriptor here.
import { refuse } from "../check-internal.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import { readXml } from "../xml-read.js";
import type { XmlElement } from "../xml-read.js";

export const OEF_NAMESPACE = "http://www.opengroup.org/xsd/archimate/3.0/" as const;
export const OEF_SCHEMA_VERSION = "3.1" as const;

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const SCHEMA_PATH_END = OEF_NAMESPACE.indexOf("archimate/") + "archimate/".length;
/** `opengroup.org/xsd/archimate/`: a schema URI carries it, whatever its scheme. */
const SCHEMA_PATH = OEF_NAMESPACE.slice(OEF_NAMESPACE.indexOf("opengroup.org"), SCHEMA_PATH_END);
/** `3.0/`: the version directory of the namespace itself, so never a version. */
const NAMESPACE_DIRECTORY = OEF_NAMESPACE.slice(SCHEMA_PATH_END);
const VERSION_SEGMENT = /^\d+(?:\.\d+)*$/;
const ABSOLUTE_URI = /^[a-zA-Z][a-zA-Z0-9+.-]*:|^\//;
const DOT_SLASH = /^\.\//;
const XML_SPACES = /[\t\n\r ]+/;
const NAMESPACE_PATH = "oef.namespace";
const VERSION_PATH = "oef.schemaVersion";

export interface OefTarget {
  readonly namespace: typeof OEF_NAMESPACE;
  readonly schemaVersion: typeof OEF_SCHEMA_VERSION;
  /** True when the document itself declared the pinned schema version. */
  readonly declared: boolean;
}

export type OefDetection = Refused | { readonly status: "ok"; readonly target: OefTarget };

function refuseWith(code: "graph-codec-out-of-scope" | "codec-contract-unsupported", path: string, message: string): Refused {
  const diagnostic: CodecDiagnostic = { kind: "refused", code, message, path };
  return refuse([diagnostic]);
}

const localName = (name: string): string => {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(colon + 1);
};

/** The version an OEF schema URI declares: every dotted-numeric directory after
 * the namespace directory, which is the namespace and never a version. An
 * absolute URI outside the OEF schema path names no OEF version; a relative path
 * names its own directories, so `3.2/archimate3_Model.xsd` is read like an
 * absolute one and a bare file name declares nothing. */
function versionsOf(schemaUri: string): string[] {
  const at = schemaUri.indexOf(SCHEMA_PATH);
  const relative = !ABSOLUTE_URI.test(schemaUri);
  if (at < 0 && !relative) return [];
  const named = at < 0 ? schemaUri.replace(DOT_SLASH, "") : schemaUri.slice(at + SCHEMA_PATH.length);
  const rest = named.startsWith(NAMESPACE_DIRECTORY) ? named.slice(NAMESPACE_DIRECTORY.length) : named;
  return rest.split("/").filter((segment) => VERSION_SEGMENT.test(segment));
}

/** Every version the document element names for an OEF schema, in the order its
 * `xsi:schemaLocation` values name them; a value that names two versions names
 * both, so neither is silently preferred. */
function declaredVersions(root: XmlElement): string[] {
  const versions: string[] = [];
  for (const attribute of root.attributes) {
    if (attribute.namespaceURI !== XSI || localName(attribute.name) !== "schemaLocation") continue;
    for (const token of attribute.value.split(XML_SPACES)) versions.push(...versionsOf(token));
  }
  return versions;
}

/** Closed result: the pinned target, or the refusal of the reader, the
 * namespace or the declared version. Total: an input that no reading admits is
 * a refusal, never an exception. */
export function detectOef(bytes: Uint8Array): OefDetection {
  const read = readXml(bytes);
  if (read.status === "refused") return read;
  const { root } = read;
  if (root.namespaceURI !== OEF_NAMESPACE) {
    return refuseWith("graph-codec-out-of-scope", NAMESPACE_PATH, `an OEF document element is in ${OEF_NAMESPACE}; observed ${root.namespaceURI ?? "no namespace"}`);
  }
  const versions = declaredVersions(root);
  for (const version of versions) {
    if (version !== OEF_SCHEMA_VERSION) {
      return refuseWith("codec-contract-unsupported", VERSION_PATH, `the pinned OEF schema version is ${OEF_SCHEMA_VERSION}; the file names ${version}`);
    }
  }
  return {
    status: "ok",
    target: { namespace: OEF_NAMESPACE, schemaVersion: OEF_SCHEMA_VERSION, declared: versions.length > 0 },
  };
}
