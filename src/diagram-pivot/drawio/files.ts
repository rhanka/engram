// The drawio port write: one `.drawio` file per section, each verified by
// re-reading its bytes with the codec's own extract before it is reported.
import { CODEC_STATE_FORMAT } from "../codes.js";
import { invalid, refuse } from "../check-internal.js";
import type { LedgerEntry } from "../ledger.js";
import { compareCodePoints } from "../order.js";
import type { Baseline, CodecRequest, HostFile, Refused } from "../port.js";
import type { ExportDone } from "../port-surface.js";
import { verifiedReport } from "../report.js";
import type { ExpectedKey, FoundKey } from "../report.js";
import { validateCodecRequest } from "../request.js";
import { sealState } from "../state.js";
import { DRAWIO_DESCRIPTOR, DRAWIO_ID } from "./codec.js";
import { extractDrawio } from "./decode.js";
import { encodeDrawioSection } from "./encode.js";

const unknownCodec = (codec: string): Refused =>
  refuse([{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${codec}`, path: "codec" }]);

/** Writes the drawio files of a validated request, verifying each back by extract. */
export function exportDrawioFiles(request: CodecRequest): Refused | ExportDone {
  try {
    const checked = validateCodecRequest(request);
    if (checked.status !== "ok") return checked;
    const valid = checked.request;
    if (valid.codec !== DRAWIO_ID) return unknownCodec(valid.codec);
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
      const encoded = encodeDrawioSection(sectionId, valid.diagrams[sectionId]!);
      if (encoded.status !== "ok") return encoded;
      files.push({ name: `${sectionId}.drawio`, mediaType: "application/xml", bytes: encoded.bytes });
      baselines.push(encoded.baseline);
      for (const tuple of encoded.carrier.tuples) expected.push({ sectionId, key: tuple.key });
      bindings.push(...(encoded.carrier.ledger ?? []));
      for (const entry of encoded.carrier.ledger ?? []) recordBindings[entry.foreignId] = entry.recordRef;
    }
    files.sort((left, right) => compareCodePoints(left.name, right.name));
    bindings.sort((left, right) => compareCodePoints(left.foreignId, right.foreignId));
    for (const file of files) {
      const read = extractDrawio(file.bytes);
      if (read.status !== "ok") return refuse(read.diagnostics);
      if (read.cellKeys.length !== read.observation.objects.length) {
        return refuse([invalid("objects", "every exported cell carries a verified occurrence key")]);
      }
      for (const key of read.cellKeys) found.push({ sectionId: read.sectionId, key });
    }
    const report = verifiedReport({ expected, found, pivot: "full", strict: valid.strict });
    if (report.status !== "ok") return report;
    const sealed = sealState({
      codec: DRAWIO_ID, version: DRAWIO_DESCRIPTOR.version,
      body: { format: CODEC_STATE_FORMAT, keys: [], recordBindings, bindings, baselines },
    });
    if (sealed.status !== "ok") return sealed;
    return { status: "ok", files, state: sealed.state, report: report.report };
  } catch {
    return refuse([invalid("request", "the drawio export could not be written")]);
  }
}
