// ZIP64 locator and end-of-central-directory records (pure, browser-safe).
import { forbiddenRefusal } from "./bounds.js";
import type { Refused } from "./port.js";
import { SIG_ZIP64_EOCD, SIG_ZIP64_LOCATOR, malformed, u16, u32, u64 } from "./zip-binary.js";

export interface LocatorInfo {
  readonly totalEntries: number;
  readonly cdSize: number;
  readonly cdOffset: number;
  readonly cdLimit: number;
}

/** The fields a ZIP64 end record carries; a value past the safe range stays null. */
export interface Zip64Record {
  readonly offset: number;
  readonly diskEntries: number | null;
  readonly totalEntries: number | null;
  readonly cdSize: number | null;
  readonly cdOffset: number | null;
}

export const ZIP64_LOCATOR_BYTES = 20;
/** Signature, size field and the 44 fixed bytes every record carries. */
const ZIP64_RECORD_MIN = 56;
const SENTINEL16 = 0xffff;
const SENTINEL32 = 0xffffffff;

/** True when a ZIP64 locator record sits immediately before the EOCD at `eocdOff`. */
export function hasLocator(view: DataView, eocdOff: number): boolean {
  return eocdOff >= ZIP64_LOCATOR_BYTES && u32(view, eocdOff - ZIP64_LOCATOR_BYTES) === SIG_ZIP64_LOCATOR;
}

/** The record a locator points at: pointer, signature, size and bounds must all hold
 * inside the file, else null. A record that only borrows the signature is no record. */
export function zip64RecordAt(view: DataView, locOff: number): Zip64Record | null {
  const z64Off = u64(view, locOff + 8);
  if (z64Off === null || z64Off + ZIP64_RECORD_MIN > locOff) return null;
  if (u32(view, z64Off) !== SIG_ZIP64_EOCD) return null;
  const recSize = u64(view, z64Off + 4);
  if (recSize === null || recSize < 44 || z64Off + 12 + recSize > locOff) return null;
  return {
    offset: z64Off,
    diskEntries: u64(view, z64Off + 24),
    totalEntries: u64(view, z64Off + 32),
    cdSize: u64(view, z64Off + 40),
    cdOffset: u64(view, z64Off + 48),
  };
}

interface LegacyFields {
  readonly diskEntries: number;
  readonly total16: number;
  readonly cdSize32: number;
  readonly cdOffset32: number;
}

/** The ZIP64 end record, refusing every multi-disk field and every legacy contradiction. */
function readZip64(view: DataView, eocdOff: number, legacy: LegacyFields): LocatorInfo | Refused {
  const locOff = eocdOff - ZIP64_LOCATOR_BYTES;
  if (u32(view, locOff + 4) !== 0) return forbiddenRefusal("multi-disk");
  const totalDisks = u32(view, locOff + 16);
  if (totalDisks > 1) return forbiddenRefusal("multi-disk");
  if (totalDisks === 0) return malformed("invalid zip64 disk count", "archive.zip64");
  const rec = zip64RecordAt(view, locOff);
  if (rec === null) return malformed("invalid zip64 end of central directory", "archive.zip64");
  if (u32(view, rec.offset + 16) !== 0 || u32(view, rec.offset + 20) !== 0) {
    return forbiddenRefusal("multi-disk");
  }
  // An unrepresentable count refuses here, before any comparison can call it consistent.
  if (rec.diskEntries === null || rec.totalEntries === null) {
    return malformed("zip64 entry count exceeds safe integer range", "archive.zip64");
  }
  if (rec.diskEntries !== rec.totalEntries) return forbiddenRefusal("multi-disk");
  if (rec.cdSize === null || rec.cdOffset === null) {
    return malformed("zip64 archive size exceeds safe integer range", "archive.zip64");
  }
  const contradiction = (legacy.total16 !== SENTINEL16 && legacy.total16 !== rec.totalEntries)
    || (legacy.diskEntries !== SENTINEL16 && legacy.diskEntries !== rec.totalEntries)
    || (legacy.cdSize32 !== SENTINEL32 && legacy.cdSize32 !== rec.cdSize)
    || (legacy.cdOffset32 !== SENTINEL32 && legacy.cdOffset32 !== rec.cdOffset);
  if (contradiction) return malformed("eocd field contradicts the zip64 metadata", "archive.eocd");
  return { totalEntries: rec.totalEntries, cdSize: rec.cdSize, cdOffset: rec.cdOffset, cdLimit: rec.offset };
}

/** Reads one EOCD candidate: each non-sentinel legacy field is validated on its own. */
export function readEocdAt(view: DataView, eocdOff: number): LocatorInfo | Refused {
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
