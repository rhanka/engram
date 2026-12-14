// engram.drawio/0.1.0 — the draw.io reader (lot C1, r2 §4, r4 §7.2).
// Reads the metadata node and each cell's key, parent, source and target.
// The picture is never the return path: refs come from the verified carrier
// tuples, a cell without a key names only the ref it carries, and a cell
// disagreeing with its carrier entry is refused closed.
import { verifyCarrier } from "../carrier.js";
import type { PivotCarrier } from "../carrier.js";
import { deepFreeze, isRecord } from "../check-internal.js";
import { diff } from "../diff.js";
import { OBSERVATION_FORMAT, readObservation } from "../observation.js";
import type { ObservedObject } from "../observation.js";
import type { CodecDiagnostic, CodecState } from "../port.js";
import type { ImportResult } from "../port-change.js";
import { readXml } from "../xml-read.js";
import { DRAWIO_CARRIER_NODE, DRAWIO_ID } from "./codec.js";
import type { DrawioExtract, DrawioFailedExtract, DrawioReadOptions, InflateRaw } from "./codec.js";
import { objectOf } from "./cell-read.js";
import type { CarrierMaps } from "./cell-read.js";
import { advisoryRefusal, elementsOf, modelOf, textOf } from "./inflate.js";

export type { DrawioExtract, DrawioFailedExtract, DrawioReadOptions, InflateRaw };

const malformed = (path: string, message: string): CodecDiagnostic =>
  ({ kind: "refused", code: "codec-read-malformed", message, path });
const mismatch = (path: string, message: string): CodecDiagnostic =>
  ({ kind: "unverified", code: "codec-carrier-mismatch", message, path });
const refusedExtract = (diagnostics: DrawioFailedExtract["diagnostics"]): DrawioFailedExtract =>
  ({ status: "refused", diagnostics });
const unverifiedExtract = (diagnostics: DrawioFailedExtract["diagnostics"]): DrawioFailedExtract =>
  ({ status: "unverified", diagnostics });

type Carried = { readonly status: "ok"; readonly sectionId: string; readonly carrier: PivotCarrier } | DrawioFailedExtract;

function carrierOf(root: ReturnType<typeof readXml> & { readonly status: "ok" }): Carried {
  const nodes = elementsOf(root.root, DRAWIO_CARRIER_NODE);
  if (nodes.length === 0) {
    return unverifiedExtract([{ kind: "unverified", code: "codec-carrier-missing", message: "the carrier metadata node is missing", path: "carrier" }]);
  }
  if (nodes.length > 1) {
    return refusedExtract([malformed("carrier", "the file carries more than one carrier metadata node")]);
  }
  const node = nodes[0]!;
  const nodeCodec = node.attributes.find((attribute) => attribute.name === "codec")?.value;
  if (nodeCodec !== undefined && nodeCodec !== DRAWIO_ID) {
    return unverifiedExtract([mismatch("carrier.codec", "the metadata node names another codec")]);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(textOf(node)); }
  catch { return unverifiedExtract([mismatch("carrier", "the carrier metadata is not JSON")]); }
  if (!isRecord(parsed)) return unverifiedExtract([mismatch("carrier", "the carrier metadata is an object")]);
  for (const field of Object.keys(parsed)) {
    if (field !== "carrier" && field !== "sectionId") {
      return unverifiedExtract([mismatch(`carrier.${field}`, `unknown carrier metadata field: ${field}`)]);
    }
  }
  const sectionId = parsed.sectionId;
  if (typeof sectionId !== "string" || sectionId.trim().length === 0) {
    return unverifiedExtract([mismatch("sectionId", "sectionId is a non-empty string")]);
  }
  const nodeSection = node.attributes.find((attribute) => attribute.name === "sectionId")?.value;
  if (nodeSection !== undefined && nodeSection !== sectionId) {
    return unverifiedExtract([mismatch("sectionId", "the metadata node and its carrier disagree on the section")]);
  }
  const rawCarrier = parsed.carrier;
  if (isRecord(rawCarrier) && rawCarrier.codec !== DRAWIO_ID) {
    return unverifiedExtract([mismatch("carrier.codec", "the carrier names another codec")]);
  }
  const verified = verifyCarrier(rawCarrier);
  if (verified.status !== "ok") return unverifiedExtract(verified.diagnostics);
  if (verified.carrier.ledger === undefined) {
    return unverifiedExtract([{ kind: "unverified", code: "codec-binding-missing", message: "the binding ledger is missing", path: "carrier.ledger" }]);
  }
  return { status: "ok", sectionId, carrier: verified.carrier };
}

function extract(bytes: Uint8Array, options: DrawioReadOptions): DrawioExtract {
  if (!(bytes instanceof Uint8Array)) return refusedExtract([malformed("file", "the file is bytes")]);
  const read = readXml(bytes);
  if (read.status !== "ok") return refusedExtract(read.diagnostics);
  const refused = advisoryRefusal(read.advisories);
  if (refused) return refused;
  if (read.root.name !== "mxfile") return refusedExtract([malformed("mxfile", "the root element is mxfile")]);
  const carried = carrierOf(read);
  if (carried.status !== "ok") return carried;
  const { sectionId, carrier } = carried;
  const modelRead = modelOf(read.root, options);
  if (modelRead.status !== "ok") return modelRead;
  const modelRoot = elementsOf(modelRead.model, "root")[0];
  if (modelRoot === undefined) return refusedExtract([malformed("mxGraphModel.root", "the model carries a root")]);
  const maps: CarrierMaps = {
    tuplesByKey: new Map(carrier.tuples.map((tuple) => [tuple.key, tuple])),
    ledgerByForeign: new Map((carrier.ledger ?? []).map((entry) => [entry.foreignId, entry.key])),
  };
  const objects: ObservedObject[] = [];
  const cellKeys: string[] = [];
  for (const cell of elementsOf(modelRoot, "mxCell")) {
    const readCell = objectOf(cell, maps);
    if ("diagnostic" in readCell) return refusedExtract([readCell.diagnostic]);
    if ("skip" in readCell) continue;
    objects.push(readCell.object);
    if (readCell.key !== undefined) cellKeys.push(readCell.key);
  }
  const observation = readObservation({
    format: OBSERVATION_FORMAT, codec: DRAWIO_ID, sectionId,
    viewId: carrier.viewId, frame: carrier.frame, objects,
  });
  if (observation.status !== "ok") return refusedExtract(observation.diagnostics);
  return deepFreeze({ status: "ok" as const, sectionId, carrier, observation: observation.observation, cellKeys });
}

/** Reads one drawio file closed: forbidden or malformed bytes refuse, a
 * failed carrier is unverified, a carrier disagreement refuses closed. */
export function extractDrawio(bytes: Uint8Array, options: DrawioReadOptions = {}): DrawioExtract {
  try {
    return extract(bytes, options);
  } catch {
    return refusedExtract([malformed("file", "the file could not be read")]);
  }
}

export interface DrawioImportInput extends DrawioReadOptions {
  readonly codec: string;
  readonly bytes: Uint8Array;
  readonly state?: CodecState;
}

/** Imports one drawio file against the baseline its carrier carries. */
export function importDrawioFile(input: DrawioImportInput): ImportResult {
  try {
    if (input?.codec !== DRAWIO_ID) {
      return {
        status: "refused", changeList: null,
        diagnostics: [{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${String(input?.codec)}`, path: "codec" }],
      };
    }
    const read = extractDrawio(input.bytes, { inflateRaw: input.inflateRaw });
    if (read.status !== "ok") return { status: read.status, changeList: null, diagnostics: read.diagnostics };
    return diff({
      codec: DRAWIO_ID, observation: read.observation,
      sections: [{ sectionId: read.sectionId, carrier: read.carrier }],
      ...(input.state === undefined ? {} : { state: input.state }),
    });
  } catch {
    return { status: "refused", changeList: null, diagnostics: [malformed("file", "the file could not be read")] };
  }
}
