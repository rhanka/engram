// Corpus identity: digests, strict intake and the score basis (P05).
import { createHash } from "node:crypto";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
export function digestFor(domain: string, value: unknown): string {
  return `sha256:${createHash("sha256").update(`${domain}${String.fromCharCode(0)}${canonicalBytes(value)}`, "utf8").digest("hex")}`;
}
export function slotPreimage(scope: string, subject: string, predicate: string, qualifiers: unknown[]): unknown[] { return [scope, subject, predicate, qualifiers]; } // qualifiers: caller supplies name-sorted pairs; P10 sorts when assembling fragments
export function factPreimage(scope: string, subject: string, predicate: string, typedObject: unknown, qualifiers: unknown[]): unknown[] { return [scope, subject, predicate, typedObject, qualifiers]; } // same qualifier precondition as slotPreimage
export function assertionPreimage(factKey: string, sourceRef: string, evidence: string, producer: string, derivation: string, occurrence: string): unknown[] { return [factKey, sourceRef, evidence, producer, derivation, occurrence]; }
export function evidencePreimage(sourceRef: string, sourceSha: string, textSha: string, conversion: unknown, start: string, end: string, role: string): unknown[] { return [sourceRef, sourceSha, textSha, conversion, start, end, role]; }
export function slotKeyFor(predicate: string, singleValued: string[], scope: string, subject: string, qualifiers: unknown[]): string | null {
  return singleValued.includes(predicate) ? digestFor("engram-corpus/slot/v1", slotPreimage(scope, subject, predicate, qualifiers)) : null;
}
export type ScoreOrigin = "producer" | "default" | "aggregate" | "unknown";
export interface ScoreBasis { basis_label: string; raw_score: number | null; score_origin: ScoreOrigin; calibration: "none"; review_status: string; grounding_score: number | null; }
export function scoreBasis(basis_label: string, raw_score: number | null, score_origin: ScoreOrigin, grounding_score: number | null = null, review_status = "unreviewed"): ScoreBasis { return { basis_label, raw_score, score_origin, calibration: "none", review_status, grounding_score }; }
export class StrictJsonError extends Error {
  constructor(message: string, readonly position: number) { super(`${message} at ${position}`); }
}
export function parseStrictJson(text: string): unknown {
  let pos = 0;
  const fail = (message: string, at: number = pos): never => { throw new StrictJsonError(message, at); };
  const WS = " \t\n\r";
  function ws(): void { while (pos < text.length && WS.includes(text[pos] ?? "")) pos += 1; }
  const digit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";
  function value(d = 0): unknown {
    ws(); if (d > 128) fail("too-deep");
    if (text[pos] === "{") return object(d + 1);
    if (text[pos] === "[") return array(d + 1);
    if (text[pos] === '"') return string();
    if (text.startsWith("true", pos)) { pos += 4; return true; }
    if (text.startsWith("false", pos)) { pos += 5; return false; }
    if (text.startsWith("null", pos)) { pos += 4; return null; }
    if (text[pos] === "-" || digit(text[pos])) return number();
    return fail("invalid-value");
  }
  function string(): string {
    const start = pos++; let out = "";
    for (;;) {
      if (pos >= text.length) fail("unterminated-string", start);
      const c = text[pos] ?? "";
      if (c === '"') { pos += 1; return out; }
      if (c === "\\") { out += escape(start); continue; }
      const unit = c.charCodeAt(0);
      if (unit < 0x20) fail("unescaped-control", pos);
      if (unit >= 0xdc00 && unit <= 0xdfff) fail("invalid-unicode", pos);
      if (unit < 0xd800 || unit > 0xdbff) { out += c; pos += 1; continue; }
      const low = (text[pos + 1] ?? " ").charCodeAt(0);
      if (low < 0xdc00 || low > 0xdfff) fail("invalid-unicode", pos);
      out += `${c}${text[pos + 1] ?? ""}`;
      pos += 2;
    }
  }
  const SIMPLE: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
  function escape(start: number): string {
    pos += 1; const e = text[pos] ?? ""; pos += 1;
    if (e !== "u") {
      const rep = SIMPLE[e] ?? fail("invalid-escape", pos - 1);
      return rep;
    }
    const hex = text.slice(pos, pos + 4);
    if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("invalid-escape", pos);
    pos += 4;
    const unit = parseInt(hex, 16);
    if (unit < 0xd800 || unit > 0xdfff) return String.fromCharCode(unit);
    if (unit > 0xdbff) fail("invalid-unicode", pos - 4);
    const hex2 = text.slice(pos + 2, pos + 6);
    if (text.slice(pos, pos + 2) !== "\\u" || !/^[0-9a-fA-F]{4}$/.test(hex2)) fail("invalid-unicode", pos);
    const low = parseInt(hex2, 16);
    if (low < 0xdc00 || low > 0xdfff) fail("invalid-unicode", pos + 2);
    pos += 6;
    return String.fromCharCode(unit, low);
  }
  function number(): number {
    const start = pos;
    if (text[pos] === "-") pos += 1;
    if (text[pos] === "0") { pos += 1; if (digit(text[pos])) return fail("invalid-number", start); }
    else if (digit(text[pos])) while (digit(text[pos])) pos += 1;
    else return fail("invalid-number", start);
    if (text[pos] === ".") {
      pos += 1;
      if (!digit(text[pos])) return fail("invalid-number", start);
      while (digit(text[pos])) pos += 1;
    }
    if (text[pos] === "e" || text[pos] === "E") {
      pos += 1;
      if (text[pos] === "+" || text[pos] === "-") pos += 1;
      if (!digit(text[pos])) return fail("invalid-number", start);
      while (digit(text[pos])) pos += 1;
    }
    const num = Number(text.slice(start, pos));
    if (!Number.isFinite(num)) fail("non-finite-number", start);
    if (Number.isInteger(num) && Math.abs(num) > 9007199254740991) fail("out-of-range-integer", start);
    return num;
  }
  function array(d: number): unknown[] {
    pos += 1; if (d > 128) fail("too-deep"); const out: unknown[] = [];
    ws();
    if (text[pos] === "]") { pos += 1; return out; }
    for (;;) {
      out.push(value(d));
      ws();
      if (text[pos] === ",") { pos += 1; continue; }
      if (text[pos] === "]") { pos += 1; return out; }
      return fail("invalid-array");
    }
  }
  function object(d: number): Record<string, unknown> {
    pos += 1; if (d > 128) fail("too-deep"); const out: Record<string, unknown> = {};
    ws();
    if (text[pos] === "}") { pos += 1; return out; }
    for (;;) {
      ws();
      if (text[pos] !== '"') fail("invalid-key");
      const keyStart = pos; const key = string();
      if (Object.hasOwn(out, key)) fail(`duplicate-key "${key}"`, keyStart);
      ws();
      if (text[pos] !== ":") fail("invalid-object");
      pos += 1;
      Object.defineProperty(out, key, { value: value(d), enumerable: true, writable: true, configurable: true });
      ws();
      if (text[pos] === ",") { pos += 1; continue; }
      if (text[pos] === "}") { pos += 1; return out; }
      return fail("invalid-object");
    }
  }
  const root = value(); ws();
  if (pos !== text.length) fail("trailing-content"); return root;
}
