// EOCD discovery, ZIP64 locator and ZIP64 end-of-central-directory record (pure, browser-safe).
import { forbiddenRefusal } from "./bounds.js";
import type { Refused } from "./port.js";
import { SIG_EOCD, SIG_ZIP64_EOCD, SIG_ZIP64_LOCATOR, malformed, u16, u32, u64 } from "./zip-binary.js";

export interface LocatorInfo {
  readonly totalEntries: number;
  readonly cdSize: number;
  readonly cdOffset: number;
  readonly cdLimit: number;
}

const EOCD_BYTES = 22;
const COMMENT_MAX = 0xffff;
const SENTINEL16 = 0xffff;
const SENTINEL32 = 0xffffffff;

/** Every offset whose EOCD signature and comment length reach the end of the archive. */
function eocdCandidates(bytes: Uint8Array, view: DataView): number[] {
  const offsets: number[] = [];
  const last = Math.max(0, bytes.byteLength - EOCD_BYTES - COMMENT_MAX);
  for (let off = bytes.byteLength - EOCD_BYTES; off >= last; off -= 1) {
    if (u32(view, off) === SIG_EOCD && off + EOCD_BYTES + u16(view, off + 20) === bytes.byteLength) {
      offsets.push(off);
    }
  }
  return offsets;
}

function hasLocator(view: DataView, eocdOff: number): boolean {
  return eocdOff >= 20 && u32(view, eocdOff - 20) === SIG_ZIP64_LOCATOR;
}

/** The directory fits behind the candidate, or the ZIP64 records carry it. */
function structurallyConsistent(view: DataView, off: number): boolean {
  const zip64 = u16(view, off + 4) === SENTINEL16
    || u16(view, off + 6) === SENTINEL16
    || u16(view, off + 8) === SENTINEL16
    || u16(view, off + 10) === SENTINEL16
    || u32(view, off + 12) === SENTINEL32
    || u32(view, off + 16) === SENTINEL32;
  if (zip64) return hasLocator(view, off);
  return u32(view, off + 12) + u32(view, off + 16) <= off;
}

interface LegacyFields {
  readonly diskEntries: number;
  readonly total16: number;
  readonly cdSize32: number;
  readonly cdOffset32: number;
}

/** The ZIP64 end record, refusing every multi-disk field and every legacy contradiction. */
function readZip64(view: DataView, eocdOff: number, legacy: LegacyFields): LocatorInfo | Refused {
  const locOff = eocdOff - 20;
  if (u32(view, locOff + 4) !== 0) return forbiddenRefusal("multi-disk");
  const totalDisks = u32(view, locOff + 16);
  if (totalDisks > 1) return forbiddenRefusal("multi-disk");
  if (totalDisks === 0) return malformed("invalid zip64 disk count", "archive.zip64");
  const z64Off = u64(view, locOff + 8);
  if (z64Off === null || z64Off + 56 > locOff || u32(view, z64Off) !== SIG_ZIP64_EOCD) {
    return malformed("invalid zip64 end of central directory", "archive.zip64");
  }
  const recSize = u64(view, z64Off + 4);
  if (recSize === null || recSize < 44 || z64Off + 12 + recSize > locOff) {
    return malformed("truncated zip64 end of central directory", "archive.zip64");
  }
  if (u32(view, z64Off + 16) !== 0 || u32(view, z64Off + 20) !== 0) return forbiddenRefusal("multi-disk");
  const diskEntries = u64(view, z64Off + 24);
  const totalEntries = u64(view, z64Off + 32);
  const cdSize = u64(view, z64Off + 40);
  const cdOffset = u64(view, z64Off + 48);
  if (diskEntries !== null && totalEntries !== null && diskEntries !== totalEntries) {
    return forbiddenRefusal("multi-disk");
  }
  if (totalEntries === null || cdSize === null || cdOffset === null) {
    return malformed("zip64 archive size exceeds safe integer range", "archive.zip64");
  }
  const contradiction = (legacy.total16 !== SENTINEL16 && legacy.total16 !== totalEntries)
    || (legacy.diskEntries !== SENTINEL16 && legacy.diskEntries !== totalEntries)
    || (legacy.cdSize32 !== SENTINEL32 && legacy.cdSize32 !== cdSize)
    || (legacy.cdOffset32 !== SENTINEL32 && legacy.cdOffset32 !== cdOffset);
  if (contradiction) return malformed("eocd field contradicts the zip64 metadata", "archive.eocd");
  return { totalEntries, cdSize, cdOffset, cdLimit: z64Off };
}

/** Reads one EOCD candidate: each non-sentinel legacy field is validated on its own. */
function readEocdAt(view: DataView, eocdOff: number): LocatorInfo | Refused {
  const disk = u16(view, eocdOff + 4);
  const cdDisk = u16(view, eocdOff + 6);
  const legacy: LegacyFields = {
    diskEntries: u16(view, eocdOff + 8),
    total16: u16(view, eocdOff + 10),
    cdSize32: u32(view, eocdOff + 12),
    cdOffset32: u32(view, eocdOff + 16),
  };
  if (disk !== SENTINEL16 && disk !== 0) return forbiddenRefusal("multi-disk");
  if (cdDisk !== SENTINEL16 && cdDisk !== 0) return forbiddenRefusal("multi-disk");
  if (legacy.diskEntries !== SENTINEL16 && legacy.total16 !== SENTINEL16 && legacy.diskEntries !== legacy.total16) {
    return forbiddenRefusal("multi-disk");
  }
  if (hasLocator(view, eocdOff)) return readZip64(view, eocdOff, legacy);
  const zip64 = disk === SENTINEL16
    || cdDisk === SENTINEL16
    || legacy.diskEntries === SENTINEL16
    || legacy.total16 === SENTINEL16
    || legacy.cdSize32 === SENTINEL32
    || legacy.cdOffset32 === SENTINEL32;
  if (zip64) return malformed("zip64 locator missing", "archive.zip64");
  return { totalEntries: legacy.total16, cdSize: legacy.cdSize32, cdOffset: legacy.cdOffset32, cdLimit: eocdOff };
}

/** Reads EOCD and optional ZIP64 EOCD/locator, refusing multi-disk archives. */
export function readLocator(bytes: Uint8Array, view: DataView): LocatorInfo | Refused {
  const candidates = eocdCandidates(bytes, view);
  if (candidates.length === 0) return malformed("missing end of central directory", "archive.eocd");
  if (candidates.length === 1) return readEocdAt(view, candidates[0]!);
  const consistent = candidates.filter((off) => structurallyConsistent(view, off));
  if (consistent.length !== 1) return malformed("ambiguous end of central directory", "archive.eocd");
  return readEocdAt(view, consistent[0]!);
}
