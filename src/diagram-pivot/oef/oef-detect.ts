// engram.sparx-bridge/0.1 — OEF detection (lot O1).
// Scope is detection alone: the pinned namespace and the pinned schema version
// are recognised, every other one is refused, and no parser is written here.
// The bytes go through the shared bounded reader (xml-read.ts), which returns a
// closed refusal instead of throwing, so hostile input never throws out of this
// module either.
//
// Version evidence is the document element's own declaration. An OEF schema URI
// names its version directories whatever its scheme and whatever the case of
// its authority, so `https://WWW.OPENGROUP.ORG/...` is read like the lowercase
// spellings of the pinned path. The pinned set is published under the namespace
// directory itself (`.../archimate/3.0/archimate3_Model.xsd`), so that directory
// is the namespace and not a version claim: a schema URI that names it, or a
// bare file name, declares no version and leaves the pin standing. A URI naming
// another version directory (`.../archimate/3.2/...`, `.../archimate/3.0/3.2/...`
// and a root-relative `/3.2/...` alike) declares that version, and a declared
// version other than the pin is refused. A schema URI must use an Open Group authority
// and start its path with `/xsd/archimate/` to supply OEF version evidence.
//
// `xsi:schemaLocation` is a list of namespace-and-location pairs, so a relative
// location belongs to the namespace it follows: the element's own OEF namespace
// until another absolute URI claims it. A relative location under a foreign
// namespace therefore names no OEF version, and an unrelated hint cannot refuse
// a valid OEF pair. A relative location under the OEF namespace, or under none,
// is read, because only the OEF namespace can own it. Every URI token is read
// for its own version rather than only the paired one, so a shifted pair, an odd
// token count or a different scheme cannot hide a declaration. Versions are
// pushed one at a time: a single long token is an ordinary loop and never a call
// whose argument count the JavaScript limit could refuse.
//
// Only the document element is read: XML Schema gives `xsi:schemaLocation` its
// meaning there alone. An absent declaration is not a declaration of another
// target — an OEF 3.x export may omit the hint — so `declared` reports which
// case the result is rather than hiding it.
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
const SCHEMA_PATH = "/xsd/archimate/";
/** `3.0/`: the version directory of the namespace itself, so never a version. */
const NAMESPACE_DIRECTORY = OEF_NAMESPACE.slice(OEF_NAMESPACE.indexOf(SCHEMA_PATH) + SCHEMA_PATH.length);
const VERSION_SEGMENT = /^\d+(?:\.\d+)*$/;
const ABSOLUTE_URI = /^[a-zA-Z][a-zA-Z0-9+.-]*:|^\/\//;
const SCHEMA_URI = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]+)(\/[^?#]*)/i;
const RELATIVE_PREFIX = /^\.?\//;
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

/** The version directories under a schema path's tail; the namespace directory
 * is the namespace itself, so it is never a version. Segments are pushed one at
 * a time, so a tail of any length stays an ordinary loop. */
function tailVersions(rest: string, into: string[]): void {
  const named = rest.replace(RELATIVE_PREFIX, "");
  const tail = named.startsWith(NAMESPACE_DIRECTORY) ? named.slice(NAMESPACE_DIRECTORY.length) : named;
  for (const segment of tail.split("/")) if (VERSION_SEGMENT.test(segment)) into.push(segment);
}

function schemaTail(token: string): string | undefined {
  const [, authority, path] = SCHEMA_URI.exec(token) ?? [];
  const host = authority?.toLowerCase();
  if (host !== "opengroup.org" && host !== "www.opengroup.org") return undefined;
  return path?.startsWith(SCHEMA_PATH) ? path.slice(SCHEMA_PATH.length) : undefined;
}

/** An absolute URI sets ownership for subsequent relative locations.
 * Ownership starts with the document element's OEF namespace. */
function versionsOf(value: string, into: string[]): void {
  let oefOwner = true;
  for (const token of value.split(XML_SPACES)) {
    if (ABSOLUTE_URI.test(token)) {
      const tail = schemaTail(token);
      oefOwner = tail !== undefined;
      if (tail !== undefined) tailVersions(tail, into);
    } else if (oefOwner) tailVersions(token, into);
  }
}

/** Every version the document element names for an OEF schema; a value that
 * names two versions names both, so neither is silently preferred. */
function declaredVersions(root: XmlElement): string[] {
  const versions: string[] = [];
  for (const attribute of root.attributes) {
    if (attribute.namespaceURI !== XSI || localName(attribute.name) !== "schemaLocation") continue;
    versionsOf(attribute.value, versions);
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
