// engram.codec-port/0.1 — the reader bounds (r4 §7.2 guarantee 7, r3 §3).
// Frozen with the contract: the XML, archive and pulled readers share these
// counters. Each limit passes at the limit and is refused by name one over, with
// the closed code its class carries; a count is a whole number from 0. The pull
// page bound keeps its E1 owner (`port-check`), so no second copy changes a
// ceiling the port fixes.
import type { CodecDiagnostic, Refused } from "./port.js";
import { PULL_PAGE_BOUND } from "./port-check.js";
import type { CheckResult } from "./port-check.js";
import { refuse } from "./check-internal.js";

const MiB = 1024 * 1024;

/** The frozen bounds of r4 §7.2, nested by reader. */
export const READ_BOUNDS = Object.freeze({
  file: Object.freeze({ bytes: 128 * MiB }),
  pulled: Object.freeze({
    responseBytes: 16 * MiB,
    totalBytes: 256 * MiB,
    items: 50_000,
    pages: PULL_PAGE_BOUND,
  }),
  archive: Object.freeze({
    entries: 4_096,
    nameBytes: 255,
    inflatedPerEntryBytes: 64 * MiB,
    inflatedTotalBytes: 512 * MiB,
    ratio: 200,
  }),
  xml: Object.freeze({
    depth: 64,
    elementsPerPart: 1_000_000,
    attributesPerElement: 256,
    nameBytes: 1_024,
    attributeBytes: MiB,
    textBytes: 8 * MiB,
    tokensPerFile: 8_000_000,
  }),
} as const);

export type ReadLimitName =
  | "file.bytes"
  | "pulled.responseBytes"
  | "pulled.totalBytes"
  | "pulled.items"
  | "pulled.pages"
  | "archive.entries"
  | "archive.nameBytes"
  | "archive.inflatedPerEntryBytes"
  | "archive.inflatedTotalBytes"
  | "archive.ratio"
  | "xml.depth"
  | "xml.elementsPerPart"
  | "xml.attributesPerElement"
  | "xml.nameBytes"
  | "xml.attributeBytes"
  | "xml.textBytes"
  | "xml.tokensPerFile";

export type CounterName = "pulled.totalBytes" | "archive.inflatedTotalBytes";

/** The four closed codes a read bound can carry, all `refused`. */
export type ReadLimitCode = "codec-read-too-large" | "codec-read-too-many" | "codec-read-too-deep" | "codec-read-ratio";

export interface ReadLimit {
  readonly name: ReadLimitName;
  readonly limit: number;
  readonly code: ReadLimitCode;
}

/** One row per bound; the name is the path its refusal carries. */
export const READ_LIMITS: readonly ReadLimit[] = Object.freeze([
  Object.freeze({ name: "file.bytes", limit: READ_BOUNDS.file.bytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "pulled.responseBytes", limit: READ_BOUNDS.pulled.responseBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "pulled.totalBytes", limit: READ_BOUNDS.pulled.totalBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "pulled.items", limit: READ_BOUNDS.pulled.items, code: "codec-read-too-many" }),
  Object.freeze({ name: "pulled.pages", limit: READ_BOUNDS.pulled.pages, code: "codec-read-too-many" }),
  Object.freeze({ name: "archive.entries", limit: READ_BOUNDS.archive.entries, code: "codec-read-too-many" }),
  Object.freeze({ name: "archive.nameBytes", limit: READ_BOUNDS.archive.nameBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "archive.inflatedPerEntryBytes", limit: READ_BOUNDS.archive.inflatedPerEntryBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "archive.inflatedTotalBytes", limit: READ_BOUNDS.archive.inflatedTotalBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "archive.ratio", limit: READ_BOUNDS.archive.ratio, code: "codec-read-ratio" }),
  Object.freeze({ name: "xml.depth", limit: READ_BOUNDS.xml.depth, code: "codec-read-too-deep" }),
  Object.freeze({ name: "xml.elementsPerPart", limit: READ_BOUNDS.xml.elementsPerPart, code: "codec-read-too-many" }),
  Object.freeze({ name: "xml.attributesPerElement", limit: READ_BOUNDS.xml.attributesPerElement, code: "codec-read-too-many" }),
  Object.freeze({ name: "xml.nameBytes", limit: READ_BOUNDS.xml.nameBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "xml.attributeBytes", limit: READ_BOUNDS.xml.attributeBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "xml.textBytes", limit: READ_BOUNDS.xml.textBytes, code: "codec-read-too-large" }),
  Object.freeze({ name: "xml.tokensPerFile", limit: READ_BOUNDS.xml.tokensPerFile, code: "codec-read-too-many" }),
]);

const LIMIT_BY_NAME = new Map<string, ReadLimit>(READ_LIMITS.map((entry) => [entry.name, entry]));

function malformed(path: string): CodecDiagnostic {
  return {
    kind: "refused",
    code: "codec-read-malformed",
    message: "a read bound counts a whole number from 0",
    path,
  };
}

function entryOf(name: ReadLimitName): ReadLimit {
  const entry = LIMIT_BY_NAME.get(name);
  if (!entry) throw new Error(`unknown read bound: ${String(name)}`);
  return entry;
}

/** A read refusal: the union pairs each code with `refused`, so the pair is
 * rebuilt from the literal the table row holds. */
function readRefusal(code: ReadLimitCode, message: string, path: string): CodecDiagnostic {
  switch (code) {
    case "codec-read-too-large":
      return { kind: "refused", code: "codec-read-too-large", message, path };
    case "codec-read-too-many":
      return { kind: "refused", code: "codec-read-too-many", message, path };
    case "codec-read-too-deep":
      return { kind: "refused", code: "codec-read-too-deep", message, path };
    case "codec-read-ratio":
      return { kind: "refused", code: "codec-read-ratio", message, path };
  }
}

function over(entry: ReadLimit, observed: number): Refused {
  return refuse([readRefusal(entry.code, `${entry.name} is at most ${entry.limit}; observed ${observed}`, entry.name)]);
}

/** Passes at the limit, refuses one over with the bound's closed code. */
export function checkLimit(name: ReadLimitName, observed: number): CheckResult {
  const entry = entryOf(name);
  if (!Number.isInteger(observed) || observed < 0) return refuse([malformed(entry.name)]);
  return observed <= entry.limit ? { status: "ok" } : over(entry, observed);
}

/** A cumulative byte budget: the two totals r4 §7.2 counts across a read. */
export function createBoundCounter(name: CounterName): {
  readonly charge: (bytes: number) => CheckResult;
  readonly total: () => number;
} {
  const entry = entryOf(name);
  if (name !== "pulled.totalBytes" && name !== "archive.inflatedTotalBytes") {
    throw new Error(`not a cumulative bound: ${String(name)}`);
  }
  let total = 0;
  return Object.freeze({
    charge(bytes: number): CheckResult {
      if (!Number.isInteger(bytes) || bytes < 0) return refuse([malformed(entry.name)]);
      total += bytes;
      return total <= entry.limit ? { status: "ok" } : over(entry, total);
    },
    total(): number {
      return total;
    },
  });
}

/** The archive ratio: inflated bytes over stored bytes, refused above 200. */
export function checkArchiveRatio(stored: number, inflated: number): CheckResult {
  const entry = entryOf("archive.ratio");
  if (!Number.isInteger(stored) || !Number.isInteger(inflated) || stored < 0 || inflated < 0) {
    return refuse([malformed(entry.name)]);
  }
  if (inflated === 0) return { status: "ok" };
  if (stored === 0) return refuse([malformed(entry.name)]);
  if (inflated <= stored * entry.limit) return { status: "ok" };
  return over(entry, Math.ceil(inflated / stored));
}

export { READ_FORBIDDEN, forbiddenRefusal } from "./bounds-forbidden.js";
export type { ForbiddenConstruct } from "./bounds-forbidden.js";
