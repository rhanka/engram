// EOCD discovery: a borrowed signature is never a candidate (pure, browser-safe).
import type { Refused } from "./port.js";
import { SIG_CD, SIG_EOCD, malformed, u16, u32 } from "./zip-binary.js";
import { ZIP64_LOCATOR_BYTES, hasLocator, readEocdAt, zip64RecordAt } from "./zip-zip64.js";
import type { LocatorInfo } from "./zip-zip64.js";

const EOCD_BYTES = 22;
const COMMENT_MAX = 0xffff;
/** One central-directory header: no smaller claim can carry a directory record. */
const CD_HEADER_BYTES = 46;
const SENTINEL16 = 0xffff;
const SENTINEL32 = 0xffffffff;

/** The directory a candidate claims: where it starts, how long it is, where it must end. */
interface Claim {
  readonly cdSize: number;
  readonly cdOffset: number;
  readonly cdLimit: number;
}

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

/** The claim the candidate's own records make, or null when those records do not parse. */
function claimOf(view: DataView, off: number): Claim | null {
  if (hasLocator(view, off)) {
    const rec = zip64RecordAt(view, off - ZIP64_LOCATOR_BYTES);
    if (rec === null || rec.cdSize === null || rec.cdOffset === null) return null;
    return { cdSize: rec.cdSize, cdOffset: rec.cdOffset, cdLimit: rec.offset };
  }
  const sentinel = u16(view, off + 4) === SENTINEL16
    || u16(view, off + 6) === SENTINEL16
    || u16(view, off + 8) === SENTINEL16
    || u16(view, off + 10) === SENTINEL16
    || u32(view, off + 12) === SENTINEL32
    || u32(view, off + 16) === SENTINEL32;
  if (sentinel) return null;
  return { cdSize: u32(view, off + 12), cdOffset: u32(view, off + 16), cdLimit: off };
}

/** A candidate stands only when its claim lands in bounds on a complete directory header. */
function isPlausible(view: DataView, off: number): boolean {
  const claim = claimOf(view, off);
  if (claim === null) return false;
  if (claim.cdOffset < 0 || claim.cdSize < 0 || claim.cdOffset + claim.cdSize > claim.cdLimit) return false;
  if (claim.cdSize === 0) return true;
  if (claim.cdSize < CD_HEADER_BYTES) return false;
  return u32(view, claim.cdOffset) === SIG_CD;
}

/** Reads EOCD and optional ZIP64 EOCD/locator, refusing multi-disk archives. */
export function readLocator(bytes: Uint8Array, view: DataView): LocatorInfo | Refused {
  const candidates = eocdCandidates(bytes, view);
  if (candidates.length === 0) return malformed("missing end of central directory", "archive.eocd");
  if (candidates.length === 1) return readEocdAt(view, candidates[0]!);
  const plausible = candidates.filter((off) => isPlausible(view, off));
  if (plausible.length === 0) return malformed("no readable end of central directory", "archive.eocd");
  if (plausible.length > 1) return malformed("ambiguous end of central directory", "archive.eocd");
  return readEocdAt(view, plausible[0]!);
}
