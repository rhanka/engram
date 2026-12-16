import { createHash } from "node:crypto";
import { compareCodePoints } from "./record.js";
import { hasUnpairedSurrogate } from "./record-path.js";

export type SimTextErrorCode = "refstd-input-invalid" | "refstd-similarity-unexplained" | "refstd-receipt-text-forbidden";
export interface TextEntry { readonly id: string; readonly text: string }
export interface SimTextLimits { readonly maxWordRun: number }

export interface TextMatchDetail {
  readonly coreId: string; readonly refId: string; readonly wordCount: number;
  readonly coreStart: number; readonly refStart: number; readonly phraseDigest: string;
}
export interface L3TextReceipt {
  readonly kind: "L3"; readonly check: "sim-text"; readonly verdict: "pass" | "fail";
  readonly counts: { readonly coreCount: number; readonly referenceCount: number; readonly pairChecks: number; readonly flaggedPairs: number; readonly maxRunObserved: number };
  readonly inputDigests: { readonly core: string; readonly reference: string; readonly limits: string };
  readonly annexDigest: string;
}

export type SimTextResult =
  | { readonly ok: true; readonly value: { readonly receipt: L3TextReceipt; readonly annex: readonly TextMatchDetail[] } }
  | { readonly ok: false; readonly code: SimTextErrorCode; readonly message: string; readonly receipt?: L3TextReceipt; readonly annexDigest?: string };

const FORBIDDEN_TEXT_KEYS = new Set(["text", "definition", "prose", "snippet", "excerpt", "phrase", "body"]);
const sha256 = (data: string): string => createHash("sha256").update(data, "utf8").digest("hex");
const tokenizeWords = (text: string): string[] => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) as string[] | null) ?? [];
const isCleanStr = (v: unknown, nonEmpty = false): v is string =>
  typeof v === "string" && (!nonEmpty || v.length > 0) && !hasUnpairedSurrogate(v);
const isHostileExtra = (v: unknown): boolean => { try { JSON.stringify(v); return typeof v === "bigint" || typeof v === "function" || typeof v === "symbol"; } catch { return true; } };
const hasHostileExtra = (obj: object, allowed: ReadonlySet<string>): boolean => Object.entries(obj).some(([k, v]) => !allowed.has(k) && isHostileExtra(v));
const hasContent = (v: unknown): boolean => typeof v === "string" ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : v != null && typeof v === "object" ? Object.keys(v).length > 0 : v != null;

function validateEntries(entries: unknown, label: string): readonly TextEntry[] | string {
  if (!Array.isArray(entries)) return `${label} must be an array`;
  for (const item of entries) {
    if (!item || typeof item !== "object" || hasHostileExtra(item, new Set(["id", "text"]))) return `${label} entry must be an object`;
    const rec = item as { id?: unknown; text?: unknown };
    if (!isCleanStr(rec.id, true) || !isCleanStr(rec.text)) return `${label} entry id or text invalid`;
  }
  return entries as readonly TextEntry[];
}

function digestEntries(entries: readonly TextEntry[]): string {
  const sorted = [...entries].sort((a, b) => compareCodePoints(a.id, b.id));
  return sha256(sorted.map((e) => `${e.id}\0${e.text}`).join("\n"));
}

function longestSharedRun(a: readonly string[], b: readonly string[]): { len: number; aStart: number; bStart: number } {
  if (a.length === 0 || b.length === 0) return { len: 0, aStart: 0, bStart: 0 };
  let prev = new Int32Array(b.length + 1);
  let best = { len: 0, aStart: 0, bStart: 0 };
  for (let i = 1; i <= a.length; i++) {
    const curr = new Int32Array(b.length + 1);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        const len = (prev[j - 1] ?? 0) + 1;
        curr[j] = len;
        if (len > best.len) best = { len, aStart: i - len, bStart: j - len };
      }
    }
    prev = curr;
  }
  return best;
}

export function checkTextSimilarity(core: readonly TextEntry[], reference: readonly TextEntry[], limits: SimTextLimits): SimTextResult {
  try {
  const cVal = validateEntries(core, "core");
  if (typeof cVal === "string") return { ok: false, code: "refstd-input-invalid", message: cVal };
  const rVal = validateEntries(reference, "reference");
  if (typeof rVal === "string") return { ok: false, code: "refstd-input-invalid", message: rVal };
  if (!limits || typeof limits !== "object" || hasHostileExtra(limits, new Set(["maxWordRun"])) || !Number.isSafeInteger(limits.maxWordRun) || limits.maxWordRun < 0) {
    return { ok: false, code: "refstd-input-invalid", message: "limits.maxWordRun must be a non-negative safe integer" };
  }
  const coreToks = cVal.map((e) => ({ id: e.id, words: tokenizeWords(e.text) }));
  const refToks = rVal.map((e) => ({ id: e.id, words: tokenizeWords(e.text) }));
  const annex: TextMatchDetail[] = [];
  let maxRunObserved = 0;
  for (const c of coreToks) {
    for (const r of refToks) {
      const run = longestSharedRun(c.words, r.words);
      if (run.len > maxRunObserved) maxRunObserved = run.len;
      if (run.len > limits.maxWordRun) {
        const phraseDigest = sha256(c.words.slice(run.aStart, run.aStart + run.len).join(" "));
        annex.push({ coreId: c.id, refId: r.id, wordCount: run.len, coreStart: run.aStart, refStart: run.bStart, phraseDigest });
      }
    }
  }
  annex.sort((a, b) => compareCodePoints(a.coreId, b.coreId) || compareCodePoints(a.refId, b.refId));
  const annexDigest = sha256(JSON.stringify(annex));
  const receipt: L3TextReceipt = {
    kind: "L3",
    check: "sim-text",
    verdict: annex.length > 0 ? "fail" : "pass",
    counts: { coreCount: cVal.length, referenceCount: rVal.length, pairChecks: cVal.length * rVal.length, flaggedPairs: annex.length, maxRunObserved },
    inputDigests: { core: digestEntries(cVal), reference: digestEntries(rVal), limits: sha256(String(limits.maxWordRun)) },
    annexDigest,
  };
  if (annex.length > 0) {
    return { ok: false, code: "refstd-similarity-unexplained", message: "shared word run exceeds limit", receipt, annexDigest };
  }
  return { ok: true, value: { receipt, annex } };
  } catch { return { ok: false, code: "refstd-input-invalid", message: "unreadable or unserializable input" }; }
}

export function checkReceiptNoText(
  receipt: unknown,
  sourceTexts: readonly string[],
  minWordRun = 4,
): { readonly ok: true; readonly value: true } | { readonly ok: false; readonly code: "refstd-input-invalid" | "refstd-receipt-text-forbidden"; readonly message: string } {
  try {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    return { ok: false, code: "refstd-input-invalid", message: "receipt must be a plain object" };
  }
  if (!Array.isArray(sourceTexts) || sourceTexts.some((s) => !isCleanStr(s))) {
    return { ok: false, code: "refstd-input-invalid", message: "sourceTexts must be an array of valid strings" };
  }
  if (!Number.isSafeInteger(minWordRun) || minWordRun < 1) {
    return { ok: false, code: "refstd-input-invalid", message: "minWordRun must be a positive safe integer" };
  }
  const srcWords = sourceTexts.map(tokenizeWords);
  const strings: string[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown): string | null => {
    if (typeof node === "string") {
      if (hasUnpairedSurrogate(node)) return "invalid surrogate in receipt";
      strings.push(node);
      return null;
    }
    if (!node || typeof node !== "object") return typeof node === "bigint" || typeof node === "function" || typeof node === "symbol" ? "invalid receipt value" : null;
    if (seen.has(node)) return "invalid circular receipt";
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) { const err = walk(item); if (err) return err; }
      return null;
    }
    for (const [k, v] of Object.entries(node)) {
      if (FORBIDDEN_TEXT_KEYS.has(k.toLowerCase()) && hasContent(v)) return `forbidden text field "${k}" in receipt`;
      const keyWords = tokenizeWords(k);
      if (keyWords.length >= minWordRun && srcWords.some((sw) => longestSharedRun(keyWords, sw).len >= minWordRun)) return "receipt contains source text run";
      const err = walk(v);
      if (err) return err;
    }
    return null;
  };
  const err = walk(receipt);
  if (err) {
    return { ok: false, code: err.startsWith("invalid") ? "refstd-input-invalid" : "refstd-receipt-text-forbidden", message: err };
  }
  for (const s of strings) {
    const words = tokenizeWords(s);
    if (words.length >= minWordRun && srcWords.some((sw) => longestSharedRun(words, sw).len >= minWordRun)) {
      return { ok: false, code: "refstd-receipt-text-forbidden", message: "receipt contains source text run" };
    }
  }
  return { ok: true, value: true };
  } catch { return { ok: false, code: "refstd-input-invalid", message: "unreadable receipt input" }; }
}
