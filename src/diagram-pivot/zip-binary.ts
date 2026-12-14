// Shared ZIP binary primitives, constants and entry-name validation (pure, browser-safe).
import { checkLimit, forbiddenRefusal } from "./bounds.js";
import { refuse } from "./check-internal.js";
import type { Refused } from "./port.js";
import { canonicalEntryIdentity } from "./zip-identity.js";

export const SIG_LFH = 0x04034b50;
export const SIG_CD = 0x02014b50;
export const SIG_EOCD = 0x06054b50;
export const SIG_ZIP64_EOCD = 0x06064b50;
export const SIG_ZIP64_LOCATOR = 0x07064b50;
export const SIG_DATA_DESC = 0x08074b50;

export const DOS_EPOCH_TIME = 0x0000;
export const DOS_EPOCH_DATE = 0x0021;
export const FLAG_ENCRYPTED = 0x0001;
export const FLAG_STRONG_ENCRYPTED = 0x0040;
export const FLAG_DATA_DESC = 0x0008;
export const FLAG_UTF8 = 0x0800;
export const METHOD_STORED = 0;
export const METHOD_DEFLATE = 8;
export const METHOD_AES = 99;

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export function malformed(message: string, path = "archive"): Refused {
  return refuse([{ kind: "refused", code: "codec-read-malformed", message, path }]);
}

export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

export function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

export function u64(view: DataView, offset: number): number | null {
  const value = view.getBigUint64(offset, true);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

export function w16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value & 0xffff, true);
}

export function w32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

export function isEncrypted(flags: number, method: number): boolean {
  return (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED)) !== 0 || method === METHOD_AES;
}

/** Validates entry name bytes against `archive.nameBytes` and the unsafe path rules,
 * publishing the one canonical identity the reader and the writer compare. */
export function validateZipEntryName(
  nameBytes: Uint8Array,
): { readonly status: "ok"; readonly name: string; readonly identity: string } | Refused {
  const sizeCheck = checkLimit("archive.nameBytes", nameBytes.byteLength);
  if (sizeCheck.status !== "ok") return sizeCheck;
  let name: string;
  try {
    name = UTF8_DECODER.decode(nameBytes);
  } catch {
    return malformed("entry name is not valid UTF-8", "archive.name");
  }
  const identity = canonicalEntryIdentity(name);
  if (identity === null) return forbiddenRefusal("unsafe-name");
  return { status: "ok", name, identity };
}
