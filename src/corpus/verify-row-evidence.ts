import { digestFor, evidencePreimage } from "./identity.js";
import type { Row } from "./membership-rows.js";
import { exactByteSpan, unanchoredEvidencePreimage } from "./spans.js";
import { joinedRow, rawSha256, requireRow } from "./verify-row-tables.js";

export function verifyRenditions(renditions: ReadonlyMap<unknown, Row>, sources: ReadonlyMap<unknown, Row>): Map<Row, Buffer> {
  const verified = new Map<Row, Buffer>();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (const row of renditions.values()) {
    const { source_ref, text_sha256, conversion, rendition_id, byte_length } = row;
    const source = joinedRow(sources, source_ref, "rendition source");
    const bytes = Buffer.from(row.bytes as string, "base64url");
    try {
      decoder.decode(bytes);
    } catch (cause) {
      throw new Error(`rendition UTF-8: ${String(rendition_id)}`, { cause });
    }
    requireRow(byte_length === String(bytes.length), `rendition length: ${String(rendition_id)}`);
    requireRow(text_sha256 === rawSha256(bytes), `rendition text digest: ${String(rendition_id)}`);
    requireRow(conversion !== null || text_sha256 === source.raw_sha256, `raw rendition digest: ${String(rendition_id)}`);
    const id = digestFor("engram-corpus/rendition/v1", [source_ref, text_sha256, conversion]);
    requireRow(id === rendition_id, `rendition ID: ${String(rendition_id)}`);
    verified.set(row, bytes);
  }
  return verified;
}

function evidenceAnchor(row: Row, rendition: Row, bytes: Buffer): unknown[] {
  const { source_ref, source_sha256, text_sha256, role, start, end, locator, citation, slice_sha256, evidence_id } = row;
  const conversion = rendition.conversion;
  if (start === null) {
    requireRow(end === null && slice_sha256 === null && locator !== null, `unanchored evidence: ${String(evidence_id)}`);
    return unanchoredEvidencePreimage(source_ref as string, source_sha256 as string, text_sha256 as string, conversion,
      locator, role as string, citation as string);
  }
  requireRow(end !== null, `exact evidence end: ${String(evidence_id)}`);
  let slice: ReturnType<typeof exactByteSpan>;
  try {
    slice = exactByteSpan(bytes, Number(start), Number(end));
  } catch (cause) {
    throw new Error(`evidence range ${String(evidence_id)}: ${String(cause)}`, { cause });
  }
  requireRow(slice.sliceSha256 === slice_sha256, `evidence slice digest: ${String(evidence_id)}`);
  return evidencePreimage(source_ref as string, source_sha256 as string, text_sha256 as string, conversion, start as string, end as string, role as string);
}

export function verifyEvidence(evidence: readonly Row[], sources: ReadonlyMap<unknown, Row>, renditions: ReadonlyMap<unknown, Row>): void {
  const verified = verifyRenditions(renditions, sources);
  for (const row of evidence) {
    const source = joinedRow(sources, row.source_ref, "evidence source");
    const rendition = joinedRow(renditions, row.rendition_id, "evidence rendition");
    const sameSource = rendition.source_ref === row.source_ref && source.raw_sha256 === row.source_sha256;
    requireRow(sameSource && rendition.text_sha256 === row.text_sha256, `evidence lineage: ${String(row.evidence_id)}`);
    const id = digestFor("engram-corpus/evidence/v1", evidenceAnchor(row, rendition, verified.get(rendition)!));
    requireRow(id === row.evidence_id, `evidence ID: ${String(row.evidence_id)}`);
  }
}
