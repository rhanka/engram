// engram.codec-port/0.1 — `exportFiles` for carrier-json (lot E3, r3 §2).
// One canonical file per section, sorted by name; the sealed state carries
// the baselines and bindings. Verification reads the written bytes back:
// every expected key must be bound to an observed scene object, and the
// untouched file must import clean, before anything reports verified.
import { CARRIER_JSON_DESCRIPTOR, CARRIER_JSON_ID, encodeCarrierJson } from "./carrier-json/codec.js";
import { detachHostValue } from "./carrier-json/host-input.js";
import { extractCarrierJson, importFile } from "./import.js";
import { occurrenceKey } from "./keys.js";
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
  try {
    return exportCarrierFiles(request);
  } catch {
    return refuse([invalid("", "export could not complete")]);
  }
}

function exportCarrierFiles(request: CodecRequest): Refused | ExportDone {
  // One read of the caller's request: every check below walks this detached
  // snapshot, so a symbol key, a hidden field or an accessor cannot pass
  // validation and then be seen differently by the encoder.
  const host = detachHostValue(request);
  if (!host.ok) return refuse([invalid("", "a codec request is a plain JSON value")]);
  const checked = validateCodecRequest(host.value);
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
  // Found keys come from the observed scene objects and their carrier
  // bindings, never from the tuples alone; the untouched file must then
  // import clean, or an omitted or misbound object would escape a `full`
  // report built on tuples round-tripping through their own serialization.
  for (const file of files) {
    const read = extractCarrierJson(file.bytes, CARRIER_JSON_ID);
    if (read.status !== "ok") return refuse(read.diagnostics);
    const bound = new Map((read.carrier.ledger ?? []).map((entry) => [entry.foreignId, entry.key]));
    for (const object of read.observation.objects) {
      let key = bound.get(object.foreignId);
      if (key === undefined && object.ref !== undefined) {
        const derived = occurrenceKey({ viewId: read.carrier.viewId, recordRef: object.ref });
        if (derived.status === "ok") key = derived.key;
      }
      if (key !== undefined) found.push({ sectionId: read.sectionId, key });
    }
    const imported = importFile({ codec: CARRIER_JSON_ID, bytes: file.bytes });
    if (imported.status !== "clean") {
      return refuse(imported.diagnostics.length > 0 ? imported.diagnostics
        : [invalid("file", `the written file does not import clean: ${file.name}`)]);
    }
  }
  const report = verifiedReport({ expected, found, pivot: CARRIER_JSON_DESCRIPTOR.pivot, strict: valid.strict });
  if (report.status !== "ok") return report;
  const sealed = sealState({
    codec: CARRIER_JSON_ID, version: CARRIER_JSON_DESCRIPTOR.version,
    body: { format: CODEC_STATE_FORMAT, keys: [], recordBindings, bindings, baselines },
  });
  if (sealed.status !== "ok") return sealed;
  return { status: "ok", files, state: sealed.state, report: report.report };
}
