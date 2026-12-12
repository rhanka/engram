// Corpus physical verification: record batches, blocks and messages (plan/11 P15).
import { MessageHeader } from "apache-arrow/fb/message-header";
import { MetadataVersion } from "apache-arrow/fb/metadata-version";
import type { BoundArrowTable } from "./arrow.js";
import { checkBuffers } from "./verify-buffers.js";
import { fail } from "./verify-error.js";
import { FlatBuffer } from "./verify-flatbuffer.js";
import { type CorpusFooter, FOOTER } from "./verify-structure.js";

const MESSAGE = { version: 0, headerType: 1, header: 2, bodyLength: 3 };
const BATCH = { length: 0, compression: 3 };
const BLOCK = 24;
/** The IPC file format aligns every block and every metadata extent to 8 bytes. */
const ALIGN = 8;

export function checkBatches(path: string, bytes: Buffer, footer: CorpusFooter, table: BoundArrowTable, maxRows: number): bigint {
  const dictionaries = footer.root.vector(FOOTER.dictionaries, BLOCK, "footer dictionaries");
  if (dictionaries.length !== 0) { fail("corpus-verify-dictionary-block", path, `footer lists ${dictionaries.length} dictionary blocks`); }
  const blocks = footer.root.vector(FOOTER.recordBatches, BLOCK, "footer record batches");
  let total = 0n;
  let previous = 8n;
  for (let index = 0; index < blocks.length; index++) {
    const at = blocks.at + index * BLOCK;
    const offset = bytes.readBigInt64LE(at);
    const metaLength = bytes.readInt32LE(at + 8);
    const bodyLength = bytes.readBigInt64LE(at + 16);
    if (offset < previous) { fail("corpus-verify-batch-overlap", path, `batch ${index} starts at ${offset}, before ${previous}`); }
    if (offset % BigInt(ALIGN) !== 0n) { fail("corpus-verify-bounds", path, `batch ${index} starts at ${offset}, not on an 8-byte boundary`); }
    if (metaLength < 8) {
      fail("corpus-verify-bounds", path, `batch ${index} extent ${metaLength} is smaller than its 8-byte prefix`);
    }
    if (bodyLength < 0n || offset + BigInt(metaLength) + bodyLength > BigInt(footer.start)) {
      fail("corpus-verify-bounds", path, `batch ${index} escapes the file`);
    }
    const start = Number(offset);
    if (bytes.readInt32LE(start) !== -1) { fail("corpus-verify-bounds", path, `batch ${index} carries no continuation marker`); }
    const prefixLength = bytes.readInt32LE(start + 4);
    if (prefixLength < 0 || prefixLength % ALIGN !== 0) {
      fail("corpus-verify-bounds", path, `batch ${index} prefix length ${prefixLength} is not 8-byte aligned`);
    }
    if (metaLength !== 8 + prefixLength) {
      fail("corpus-verify-bounds", path, `batch ${index} extent ${metaLength} is not its ${prefixLength}-byte message`);
    }
    const message = new FlatBuffer(bytes, path, start + 8, start + 8 + prefixLength).root(`batch ${index} message`);
    const version = message.int16(MESSAGE.version, `batch ${index} version`, MetadataVersion.V1);
    if (version !== MetadataVersion.V5) { fail("corpus-verify-version", path, `batch ${index} version ${version}, wanted V5`); }
    const headerType = message.uint8(MESSAGE.headerType, `batch ${index} header`, MessageHeader.NONE);
    if (headerType !== MessageHeader.RecordBatch) { fail("corpus-verify-message", path, `batch ${index} header is ${headerType}, not a record batch`); }
    if (message.int64(MESSAGE.bodyLength, `batch ${index} bodyLength`, 0n) !== bodyLength) {
      fail("corpus-verify-bounds", path, `batch ${index} body length differs from its block`);
    }
    const batch = message.table(MESSAGE.header, `batch ${index} header`);
    if (batch === null) { fail("corpus-verify-header", path, `batch ${index} header is missing`); }
    if (batch.table(BATCH.compression, `batch ${index} compression`) !== null) { fail("corpus-verify-compression", path, `batch ${index} is compressed`); }
    const rows = batch.int64(BATCH.length, `batch ${index} length`, -1n);
    if (rows < 0n || rows > BigInt(maxRows)) { fail("corpus-verify-rows", path, `batch ${index} has ${rows} rows`); }
    checkBuffers(path, bytes, batch, table.fields, rows, start + metaLength, bodyLength);
    total += rows;
    previous = offset + BigInt(metaLength) + bodyLength;
  }
  return total;
}
