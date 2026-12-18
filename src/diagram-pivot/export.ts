// File codec dispatch and carrier-json verification.
import { CARRIER_JSON_DESCRIPTOR, CARRIER_JSON_ID, encodeCarrierJson } from "./carrier-json/codec.js";
import { extractCarrierJson, importFile } from "./import.js";
import { occurrenceKey } from "./keys.js";
import { CODEC_STATE_FORMAT } from "./codes.js";
import { invalid, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import type { Baseline, CodecRequest, HostFile, Refused } from "./port.js";
import { verifiedReport } from "./report.js";
import type { ExpectedKey, FoundKey } from "./report.js";
import { checkRequest } from "./request.js";
import { sealState } from "./state.js";
import type { makeDeckRequest } from "./pptx/deck-request.js";
import type { CodecPort, ExportDone } from "./port-surface.js";
import type { LedgerEntry } from "./ledger.js";

const unknownCodec = (codec: string): Refused =>
  refuse([{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${codec}`, path: "codec" }]);

/** Only a validated PPTX request has a checked composition. */
export function makeExportFiles(exportDeck: ReturnType<typeof makeDeckRequest>): CodecPort["exportFiles"] {
  return request => {
    try {
      const checked = checkRequest(request);
      if (checked.status !== "ok") return checked;
      if (checked.composition) return exportDeck(checked);
      const valid = checked.request;
      if (valid.codec !== CARRIER_JSON_ID) return unknownCodec(valid.codec);
      return exportCarrierFiles(valid);
    } catch {
      return refuse([invalid("", "export could not complete")]);
    }
  };
}

// The internal carrier-only entry does not own a projector.
export const exportFiles = makeExportFiles(({ request }) => unknownCodec(request.codec));

function exportCarrierFiles(valid: CodecRequest): Refused | ExportDone {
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
