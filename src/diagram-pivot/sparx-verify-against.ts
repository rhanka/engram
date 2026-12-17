// engram.sparx-verify/0.1 at the file level (D5, lot L7): the format is read from the content, the admitted
// records after D4 are the observed side, and lot L6's verifier owns the vocabulary, the text and the exit code.
// Integrity precedes rows: a refused read, an absent carrier or an unreadable one yields no row verdicts.
import { invalid } from "./check-internal.js";
import { mismatch } from "./carrier-types.js";
import { sortDiagnostics } from "./order.js";
import type { CodecDiagnostic } from "./port.js";
import { SPARX_NOT_COVERED } from "./sparx-carrier.js";
import { extractSparxTags, type SparxCarrierTags } from "./sparx-carrier-tags.js";
import { extractXmiCarrier } from "./sparx-carrier-xmi.js";
import { extractOefCarrier, makeOefCarrierReproject, type OefCarrierObserved } from "./sparx-carrier-oef.js";
import { verifySparxProjection, type SparxVerifyInput, type SparxVerifyIntegrity, type SparxVerifyReport } from "./sparx-carrier-verify.js"; // D5: the one import of lot L6
import { detectOef } from "./oef/oef-detect.js";
import { oefAttr, oefChildren } from "./oef/oef-props.js";
import { projectOef } from "./oef/oef-map.js";
import { detectXmi } from "./xmi/xmi-detect.js";
import { admitXmi } from "./xmi/xmi-admit.js";
import { projectXmiArchi } from "./xmi/xmi-map-archi.js";
import { attr, kids } from "./xmi/xmi-map-metadata-helpers.js";
import { forcedStereotype } from "./xmi/xmi-write-helpers.js";
import { readXml, type XmlElement } from "./xml-read.js";

type Read = { readonly status: "ok"; readonly input: SparxVerifyInput } | { readonly status: "refused"; readonly report: SparxVerifyReport };

/** D5: an integrity failure names its status, its sorted diagnostics and the sealed exclusions, never a row. */
function integrity(status: Exclude<SparxVerifyIntegrity, "ok">, diagnostics: readonly CodecDiagnostic[]): SparxVerifyReport {
  const sorted = sortDiagnostics(diagnostics);
  const text = [status, ...sorted.map((one) => `${one.code} ${one.path ?? "-"} ${one.message}`), `notCovered ${SPARX_NOT_COVERED.join(", ")}`].join("\n");
  return { status, lines: [], counts: { present: 0, missing: 0, extra: 0, "hash-mismatch": 0 }, envelopeDigest: "", notCovered: SPARX_NOT_COVERED, diagnostics: sorted, exitCode: 2, text };
}
const refused = (diagnostics: readonly CodecDiagnostic[]): Read => ({ status: "refused", report: integrity("refused", diagnostics) });
/** N2: a recognised but unreadable carrier is `carrier-unverified`, never `carrier-missing` and never a row. */
const unverified = (diagnostics: readonly CodecDiagnostic[]): Read => ({ status: "refused", report: integrity("carrier-unverified", diagnostics) });
/** Admission publishes its refusals under the same three rendered fields; L6's report names them as codec ones. */
const codecDiags = (diagnostics: readonly { readonly code: string; readonly path?: string; readonly message: string }[]): readonly CodecDiagnostic[] =>
  diagnostics as unknown as readonly CodecDiagnostic[];

const idOf = (sheet: XmlElement): string => (attr(sheet, "xmi:idref") ?? attr(sheet, "xmi:id") ?? "").trim();
const tagsIn = (sheet: XmlElement): SparxCarrierTags => extractSparxTags(kids(sheet, "tags").flatMap((tags) => kids(tags, "tag").map((tag) => ({
  name: (attr(tag, "name") ?? attr(tag, "key") ?? "").trim(), value: attr(tag, "value") ?? "",
  ...(attr(tag, "type") === undefined ? {} : { type: attr(tag, "type")! }),
}))));

/** D3: the carrier tags as the observed side sees them, keyed by the record's positional pivot key. */
function tagsByKey(root: XmlElement, bound: readonly { readonly sourceId: string; readonly pivotKey: string }[]): Map<string, SparxCarrierTags> {
  const byGuid = new Map(bound.map((one) => [one.sourceId, one.pivotKey] as const)), out = new Map<string, SparxCarrierTags>();
  for (const ext of kids(root, "Extension")) for (const [holder, local] of [["elements", "element"], ["connectors", "connector"]] as const) {
    for (const host of kids(ext, holder)) for (const sheet of kids(host, local)) {
      const key = byGuid.get(idOf(sheet));
      if (key === undefined) continue;
      const next = tagsIn(sheet), seen = out.get(key);
      out.set(key, seen === undefined ? next : { ids: [...seen.ids, ...next.ids], hashes: [...seen.hashes, ...next.hashes] });
    }
  }
  return out;
}

/** D3: the same tags on the OEF side — each record's own node, and the nodes and records are one-to-one. */
function tagsOfOef(observed: OefCarrierObserved): Map<string, SparxCarrierTags> {
  const out = new Map<string, SparxCarrierTags>();
  const add = (key: string, node: XmlElement): void => {
    out.set(key, extractSparxTags(oefChildren(node, "properties").flatMap((props) => oefChildren(props, "property"))
      .map((one) => ({ name: (oefAttr(one, "key") ?? "").trim(), value: oefAttr(one, "value") ?? "" }))));
  };
  observed.elementNodes.forEach((node, at) => { const el = observed.elements[at]; if (el !== undefined) add(el.entity, node); });
  observed.relationNodes.forEach((node, at) => { const rel = observed.relations[at]; if (rel !== undefined) add(rel.relation, node); });
  return out;
}

/** D1: the format is the one the bytes are, whatever the file is called. */
function formatsOf(bytes: Uint8Array): "xmi" | "oef" | undefined {
  if (detectXmi(bytes).status === "ok") return "xmi";
  return detectOef(bytes).status === "ok" ? "oef" : undefined;
}

/** D5: extract before projecting, so an unreadable carrier is `carrier-unverified`, never an ordinary record. */
function readXmi(bytes: Uint8Array): Read {
  const admitted = admitXmi(bytes);
  if (admitted.status !== "ok") return refused(codecDiags(admitted.diagnostics));
  const carrier = extractXmiCarrier(admitted.root);
  if (carrier.status === "unverified") return unverified(carrier.diagnostics);
  const projected = projectXmiArchi(admitted);
  if (projected.status !== "ok") return refused(projected.diagnostics);
  return {
    status: "ok",
    input: {
      ...(carrier.envelope === undefined ? {} : { carrier: carrier.envelope }),
      elements: projected.elements, relations: projected.relations, metadata: projected.metadata,
      tags: tagsByKey(admitted.root, admitted.bound),
      forcedStereotypeFor: (_kind, record) => forcedStereotype(() => undefined, record),
    },
  };
}

/** D1/L5: the carrier is extracted at the parse stage, then the bytes are re-projected with it discounted. */
const reprojectOef = makeOefCarrierReproject(projectOef);
function readOef(bytes: Uint8Array): Read {
  const read = readXml(bytes);
  if (read.status !== "ok") return refused(read.diagnostics);
  const carrier = extractOefCarrier(read.root);
  if (carrier.status === "unverified") return unverified(carrier.diagnostics);
  const observed = reprojectOef(bytes);
  if (observed.status !== "ok") return refused(codecDiags(observed.diagnostics));
  return {
    status: "ok",
    input: {
      ...(observed.carrier === undefined ? {} : { carrier: observed.carrier }),
      elements: observed.elements, relations: observed.relations, metadata: observed.metadata,
      tags: tagsOfOef(observed),
    },
  };
}

/** D5: a read this surface cannot even start, no file or no argument, is a refused read, exit 2. */
export function sparxRefusal(path: string, message: string): SparxVerifyReport {
  return integrity("refused", [invalid(path, message)]);
}

/** D5: one verdict per union member, the counts, the carrier digest and notCovered verbatim, exit 0/1/2. */
export function sparxVerifyAgainst(bytes: Uint8Array): SparxVerifyReport {
  try {
    const format = formatsOf(bytes);
    if (format === undefined) return integrity("refused", [invalid("file", "the bytes are neither an admitted XMI nor an OEF document")]);
    const read = format === "xmi" ? readXmi(bytes) : readOef(bytes);
    return read.status === "refused" ? read.report : verifySparxProjection(read.input);
  } catch {
    return integrity("refused", [mismatch("file", "the file could not be read")]);
  }
}
