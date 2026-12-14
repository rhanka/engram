// engram.codec-port/0.1 — `importFile` for carrier-json (lot E3, r3 §2).
// The file is read closed, its carrier verified, and the scene objects are
// diffed against that carrier (P5). A tampered file never yields a partial
// change list: it is refused or unverified with `changeList: null`.
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { verifyCarrier } from "./carrier.js";
import type { PivotCarrier } from "./carrier.js";
import { CARRIER_JSON_FORMAT, CARRIER_JSON_ID } from "./carrier-json/codec.js";
import { isRecord, unknownFields } from "./check-internal.js";
import { diff } from "./diff.js";
import { OBSERVATION_FORMAT, readObservation } from "./observation.js";
import type { Observation } from "./observation.js";
import { sortDiagnostics } from "./order.js";
import type { CodecDiagnostic, CodecState, Diags } from "./port.js";
import type { ImportResult } from "./port-change.js";

export type CarrierExtract =
  | { readonly status: "ok"; readonly sectionId: string; readonly carrier: PivotCarrier; readonly observation: Observation }
  | { readonly status: "refused" | "unverified"; readonly diagnostics: Diags };

const FILE_FIELDS = Object.freeze(["carrier", "codec", "format", "objects", "sectionId"] as const);
const malformed = (path: string, message: string): CarrierExtract =>
  ({ status: "refused", diagnostics: [{ kind: "refused", code: "codec-read-malformed", message, path }] });
const carrierUnverified = (path: string, message: string, code: "codec-carrier-missing" | "codec-carrier-mismatch" | "codec-binding-missing"): CarrierExtract =>
  ({ status: "unverified", diagnostics: [{ kind: "unverified", code, message, path }] });

/** Reads one file closed: malformed bytes refuse, a failed carrier is unverified. */
export function extractCarrierJson(bytes: Uint8Array, codec: string): CarrierExtract {
  let parsed: unknown;
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); parsed = JSON.parse(text); }
  catch { return malformed("file", "the file is not UTF-8 JSON"); }
  // R27 covers import canonicality: duplicate member names make the bytes
  // non-canonical (a parse would silently keep only the last), so only the
  // exact RFC 8785 bytes of the parsed value are accepted, as for the texts.
  if (tryCanonicalBytes(parsed) !== text) return malformed("file", "the file is not RFC 8785 canonical JSON");
  if (!isRecord(parsed)) return malformed("", "the file is a JSON object");
  const diags: CodecDiagnostic[] = [];
  unknownFields(parsed, FILE_FIELDS, "", diags);
  if (parsed.format !== CARRIER_JSON_FORMAT) {
    diags.push({ kind: "refused", code: "codec-read-malformed", message: `format must be ${CARRIER_JSON_FORMAT}`, path: "format" });
  }
  if (typeof parsed.sectionId !== "string" || parsed.sectionId.trim().length === 0) {
    diags.push({ kind: "refused", code: "codec-read-malformed", message: "sectionId is a non-empty string", path: "sectionId" });
  }
  if (diags.length > 0) return { status: "refused", diagnostics: sortDiagnostics(diags) };
  if (parsed.carrier === undefined) return carrierUnverified("carrier", "the carrier is missing", "codec-carrier-missing");
  if (parsed.codec !== codec) return carrierUnverified("codec", "the file names another codec", "codec-carrier-mismatch");
  const verified = verifyCarrier(parsed.carrier);
  if (verified.status !== "ok") return { status: "unverified", diagnostics: verified.diagnostics };
  const carrier = verified.carrier;
  if (carrier.codec !== codec) return carrierUnverified("carrier.codec", "the carrier names another codec", "codec-carrier-mismatch");
  if (carrier.ledger === undefined) return carrierUnverified("carrier.ledger", "the binding ledger is missing", "codec-binding-missing");
  const read = readObservation({
    format: OBSERVATION_FORMAT, codec, sectionId: parsed.sectionId as string,
    viewId: carrier.viewId, frame: carrier.frame, objects: parsed.objects,
  });
  return read.status === "ok"
    ? { status: "ok", sectionId: parsed.sectionId as string, carrier, observation: read.observation }
    : { status: "refused", diagnostics: read.diagnostics };
}

export interface CarrierJsonImportInput {
  readonly codec: string;
  readonly bytes: Uint8Array;
  readonly state?: CodecState;
}

/** Imports one carrier-json file against the baseline its carrier carries. */
export function importFile(input: CarrierJsonImportInput): ImportResult {
  try {
    if (input?.codec !== CARRIER_JSON_ID) {
      return {
        status: "refused", changeList: null,
        diagnostics: [{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${String(input?.codec)}`, path: "codec" }],
      };
    }
    const read = extractCarrierJson(input.bytes, CARRIER_JSON_ID);
    if (read.status !== "ok") return { status: read.status, changeList: null, diagnostics: read.diagnostics };
    return diff({
      codec: CARRIER_JSON_ID, observation: read.observation,
      sections: [{ sectionId: read.sectionId, carrier: read.carrier }],
      ...(input.state === undefined ? {} : { state: input.state }),
    });
  } catch {
    return {
      status: "refused", changeList: null,
      diagnostics: [{ kind: "refused", code: "codec-read-malformed", message: "the file could not be read", path: "file" }],
    };
  }
}
