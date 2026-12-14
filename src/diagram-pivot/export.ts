// engram.codec-port/0.1 — `exportFiles` for carrier-json (lot E3, r3 §2).
// One canonical file per section, sorted by name; the sealed state carries
// the baselines and bindings, and the report verifies every expected key
// against the written bytes before anything is reported verified.
import { CARRIER_JSON_DESCRIPTOR, CARRIER_JSON_ID, encodeCarrierJson } from "./carrier-json/codec.js";
import { extractCarrierJson } from "./import.js";
import { CODEC_STATE_FORMAT } from "./codes.js";
import { invalid, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import type { Baseline, CodecRequest, HostFile, Refused } from "./port.js";
import { verifiedReport } from "./report.js";
import type { ExpectedKey, FoundKey } from "./report.js";
import { validateCodecRequest } from "./request.js";
import { sealState } from "./state.js";
import type { ExportDone } from "./port-surface.js";
import type { LedgerEntry } from "./ledger.js";

const unknownCodec = (codec: string): Refused =>
  refuse([{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${codec}`, path: "codec" }]);

/** Writes the carrier-json files of a validated request, or refuses closed. */
export function exportFiles(request: CodecRequest): Refused | ExportDone {
  const checked = validateCodecRequest(request);
  if (checked.status !== "ok") return checked;
  const valid = checked.request;
  if (valid.codec !== CARRIER_JSON_ID) return unknownCodec(valid.codec);
  const sectionIds = Object.keys(valid.diagrams).sort(compareCodePoints);
  const files: HostFile[] = [];
  const expected: ExpectedKey[] = [];
  const found: FoundKey[] = [];
  const baselines: Baseline[] = [];
  const bindings: LedgerEntry[] = [];
  const recordBindings: Record<string, string> = {};
  for (const sectionId of sectionIds) {
    if (sectionId.trim().length === 0 || /[/\\]/.test(sectionId)) {
      return refuse([invalid("diagrams", `section id cannot name a file: ${sectionId}`)]);
    }
    const encoded = encodeCarrierJson(sectionId, valid.diagrams[sectionId]!);
    if (encoded.status !== "ok") return encoded;
    const name = `${sectionId}.json`;
    files.push({ name, mediaType: "application/json", bytes: encoded.bytes });
    baselines.push(encoded.baseline);
    for (const tuple of encoded.carrier.tuples) expected.push({ sectionId, key: tuple.key });
    bindings.push(...(encoded.carrier.ledger ?? []));
    for (const entry of encoded.carrier.ledger ?? []) recordBindings[entry.foreignId] = entry.recordRef;
  }
  files.sort((left, right) => compareCodePoints(left.name, right.name));
  bindings.sort((left, right) => compareCodePoints(left.foreignId, right.foreignId));
  // The report attests the bytes, so re-read each file before sealing it.
  for (const file of files) {
    const read = extractCarrierJson(file.bytes, CARRIER_JSON_ID);
    if (read.status !== "ok") return refuse(read.diagnostics);
    for (const tuple of read.carrier.tuples) found.push({ sectionId: read.sectionId, key: tuple.key });
  }
  const report = verifiedReport({ expected, found, pivot: "full", strict: valid.strict });
  if (report.status !== "ok") return report;
  const sealed = sealState({
    codec: CARRIER_JSON_ID, version: CARRIER_JSON_DESCRIPTOR.version,
    body: { format: CODEC_STATE_FORMAT, keys: [], recordBindings, bindings, baselines },
  });
  if (sealed.status !== "ok") return sealed;
  return { status: "ok", files, state: sealed.state, report: report.report };
}
