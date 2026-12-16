import { createHash } from "node:crypto";
import {
  canonicalBytes,
  compareCodePoints,
  type DeclarationRecord,
  type RefstdErrorCode,
} from "./record.js";
import { hasUnpairedSurrogate } from "./record-path.js";

export type RederiveErrorCode = RefstdErrorCode | "refstd-input-invalid" | "refstd-rederivation-diverges";

export interface L4RederiveReceipt {
  readonly kind: "L4";
  readonly check: "rederive";
  readonly verdict: "pass" | "fail";
  readonly counts: {
    readonly recordsA: number;
    readonly recordsB: number;
    readonly onlyInA: number;
    readonly onlyInB: number;
  };
  readonly inputDigests: { readonly extractionA: string; readonly extractionB: string };
  readonly annexDigest: string;
}

export type SameRecordsResult =
  | {
      readonly ok: true;
      readonly value: {
        readonly equal: true;
        readonly digest: string;
        readonly receipt: L4RederiveReceipt;
        readonly annex: { readonly onlyInA: readonly string[]; readonly onlyInB: readonly string[] };
      };
    }
  | {
      readonly ok: false;
      readonly code: RederiveErrorCode;
      readonly message: string;
      readonly receipt?: L4RederiveReceipt;
      readonly annexDigest?: string;
    };

export interface WriterOutput {
  readonly writerId: string;
  readonly modelFamily: string;
  readonly matchedRefIds: readonly string[];
}

export interface CoreRederiveReceipt {
  readonly kind: "L4";
  readonly check: "rederive-core";
  readonly verdict: "pass" | "fail";
  readonly counts: {
    readonly matchesA: number;
    readonly matchesB: number;
    readonly onlyInA: number;
    readonly onlyInB: number;
  };
  readonly inputDigests: { readonly writerA: string; readonly writerB: string };
  readonly annexDigest: string;
}

export type CoreRederiveResult =
  | { readonly ok: true; readonly value: { readonly receipt: CoreRederiveReceipt; readonly sharedMatches: readonly string[] } }
  | { readonly ok: false; readonly code: RederiveErrorCode; readonly message: string; readonly receipt?: CoreRederiveReceipt; readonly annexDigest?: string };

const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
const pathFromLine = (line: string): string => line.split("\t")[1] ?? "";
const isHostileExtra = (v: unknown): boolean => { try { JSON.stringify(v); return typeof v === "bigint" || typeof v === "function" || typeof v === "symbol"; } catch { return true; } };
const hasHostileExtra = (obj: object, allowed: ReadonlySet<string>): boolean => Object.entries(obj).some(([k, v]) => !allowed.has(k) && isHostileExtra(v));

function splitLines(bytes: Uint8Array): string[] {
  const text = Buffer.from(bytes).toString("utf8");
  return text.length === 0 ? [] : text.split("\n");
}

function diffSortedLines(a: readonly string[], b: readonly string[]): { onlyInA: string[]; onlyInB: string[] } {
  const setA = new Set(a);
  const setB = new Set(b);
  const onlyInA = a.filter((line) => !setB.has(line)).map(pathFromLine).sort(compareCodePoints);
  const onlyInB = b.filter((line) => !setA.has(line)).map(pathFromLine).sort(compareCodePoints);
  return { onlyInA, onlyInB };
}

export function sameRecords(
  extractionA: readonly DeclarationRecord[],
  extractionB: readonly DeclarationRecord[],
): SameRecordsResult {
  const bytesA = canonicalBytes(extractionA);
  if (!bytesA.ok) return { ok: false, code: bytesA.code, message: bytesA.message };
  const bytesB = canonicalBytes(extractionB);
  if (!bytesB.ok) return { ok: false, code: bytesB.code, message: bytesB.message };

  const digestA = sha256(bytesA.value);
  const digestB = sha256(bytesB.value);
  const linesA = splitLines(bytesA.value);
  const linesB = splitLines(bytesB.value);
  const annex = diffSortedLines(linesA, linesB);
  const annexDigest = sha256(JSON.stringify(annex));
  const equal = digestA === digestB && Buffer.compare(bytesA.value, bytesB.value) === 0;
  const receipt: L4RederiveReceipt = {
    kind: "L4",
    check: "rederive",
    verdict: equal ? "pass" : "fail",
    counts: { recordsA: linesA.length, recordsB: linesB.length, onlyInA: annex.onlyInA.length, onlyInB: annex.onlyInB.length },
    inputDigests: { extractionA: digestA, extractionB: digestB },
    annexDigest,
  };
  if (!equal) {
    return { ok: false, code: "refstd-rederivation-diverges", message: "rederived record extractions diverge", receipt, annexDigest };
  }
  return { ok: true, value: { equal: true, digest: digestA, receipt, annex } };
}

function validWriter(w: unknown): w is WriterOutput {
  if (!w || typeof w !== "object") return false;
  if (hasHostileExtra(w, new Set(["writerId", "modelFamily", "matchedRefIds"]))) return false;
  const rec = w as Partial<WriterOutput>;
  if (typeof rec.writerId !== "string" || rec.writerId.trim().length === 0 || hasUnpairedSurrogate(rec.writerId)) return false;
  if (typeof rec.modelFamily !== "string" || rec.modelFamily.trim().length === 0 || hasUnpairedSurrogate(rec.modelFamily)) return false;
  return Array.isArray(rec.matchedRefIds) && rec.matchedRefIds.every((id) => typeof id === "string" && id.trim().length > 0 && !hasUnpairedSurrogate(id));
}

export function compareCoreRederivation(writerA: WriterOutput, writerB: WriterOutput): CoreRederiveResult {
  try {
  if (!validWriter(writerA) || !validWriter(writerB)) {
    return { ok: false, code: "refstd-input-invalid", message: "invalid writer output" };
  }
  const setA = new Set(writerA.matchedRefIds.map((s) => s.trim().toLowerCase()));
  const setB = new Set(writerB.matchedRefIds.map((s) => s.trim().toLowerCase()));
  const onlyInA = [...setA].filter((x) => !setB.has(x)).sort(compareCodePoints);
  const onlyInB = [...setB].filter((x) => !setA.has(x)).sort(compareCodePoints);
  const sharedMatches = [...setA].filter((x) => setB.has(x)).sort(compareCodePoints);
  const sameFamily = writerA.modelFamily.trim().toLowerCase() === writerB.modelFamily.trim().toLowerCase();
  const annex = { onlyInA, onlyInB, sameFamily };
  const annexDigest = sha256(JSON.stringify(annex));
  const pass = !sameFamily && onlyInA.length === 0 && onlyInB.length === 0;
  const receipt: CoreRederiveReceipt = {
    kind: "L4",
    check: "rederive-core",
    verdict: pass ? "pass" : "fail",
    counts: { matchesA: setA.size, matchesB: setB.size, onlyInA: onlyInA.length, onlyInB: onlyInB.length },
    inputDigests: {
      writerA: sha256(JSON.stringify({ id: writerA.writerId, family: writerA.modelFamily, matches: [...setA].sort(compareCodePoints) })),
      writerB: sha256(JSON.stringify({ id: writerB.writerId, family: writerB.modelFamily, matches: [...setB].sort(compareCodePoints) })),
    },
    annexDigest,
  };
  if (!pass) {
    const msg = sameFamily ? "core rederivation requires two distinct model families" : "one-writer standard match flagged";
    return { ok: false, code: "refstd-rederivation-diverges", message: msg, receipt, annexDigest };
  }
  return { ok: true, value: { receipt, sharedMatches } };
  } catch { return { ok: false, code: "refstd-input-invalid", message: "unreadable or unserializable input" }; }
}
