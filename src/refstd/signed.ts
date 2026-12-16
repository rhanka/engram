import { KeyObject, createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
/** Re-exported so reference-standard tests canonicalize through this module, never the memory package directly. */
export { canonicalizeJcs };

export const RECEIPT_FORMAT = "engram.refstd-receipt/1";
export const RATIFICATION_FORMAT = "engram.refstd-list-ratification/1";
export type ReceiptKind = "L1" | "L2" | "exposure" | "L3" | "L4" | "G1" | "G2" | "G3" | "G4" | "closure";
export const BINDINGS: Record<ReceiptKind, readonly string[]> = {
  L1: ["artefact", "sources-ledger", "source-manifest"],
  L2: ["artefact", "provenance", "exposure-ledger", "families"],
  exposure: ["session-manifest", "exposure-ledger", "families"],
  L3: ["core", "registry", "code-lists", "limits"],
  L4: ["schema-closure", "registry", "code-lists", "second-extraction"],
  G1: ["schema-closure", "registry", "code-lists"],
  G2: ["registry", "code-lists", "bridge", "core", "reviews"],
  G3: ["registry", "code-lists", "bridge", "codec-tables", "corpus"],
  G4: ["schema-closure", "codec-tables", "corpus", "mutations"],
  closure: ["artefact", "closure-manifest", "source-manifest", "clearances"],
};
export function requiredRoles(kind: ReceiptKind): string[] {
  return [...BINDINGS[kind]].sort();
}
export interface InputBinding { role: string; digest: string }
export interface VerifierRef { name: string; version: string; package_digest: string; configuration_digest: string }
export interface ResultBody { verdict: "pass" | "fail"; counts: Record<string, number> }
export interface UnsignedReceipt { format: typeof RECEIPT_FORMAT; kind: ReceiptKind; issuer: string; verifier: VerifierRef; inputs: InputBinding[]; result: ResultBody; annex_digest: string }
export type SignedReceipt = UnsignedReceipt & { signature: string };
export interface UnsignedRatification { format: typeof RATIFICATION_FORMAT; list: "issuers" | "verifiers"; digest: string }
export type SignedRatification = UnsignedRatification & { signature: string };
export interface IssuerRow { issuer: string; key: string; kinds: ReceiptKind[] }
export interface VerifierRow { kind: ReceiptKind; name: string; version: string; package_digest: string; configuration_digest: string }
export interface VerifyContext { issuersCsv: string; verifiersCsv: string; ratifications: readonly string[]; expectedInputs: Readonly<Record<string, string>>; expectedAnnexDigest: string; ownerPublicKey: KeyObject | string }
export type Refusal = { ok: false; code: string; reason: string };
export type SignOutcome = { ok: true; value: SignedReceipt } | Refusal;
export type RatificationOutcome = { ok: true; value: SignedRatification } | Refusal;
export type VerifyOutcome = { ok: true; kind: ReceiptKind } | Refusal;

export const refuse = (code: string, reason: string): Refusal => ({ ok: false, code, reason });
export const HEX64 = /^[0-9a-f]{64}$/;
export const IDENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isHex64 = (v: unknown): v is string => typeof v === "string" && HEX64.test(v);
export const exactKeys = (v: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.getOwnPropertySymbols(v).length === 0 &&
  Object.getOwnPropertyNames(v).length === keys.length &&
  keys.every((k) => Object.getOwnPropertyDescriptor(v, k)?.enumerable === true);
export function numbersOk(v: unknown): boolean {
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0;
  if (Array.isArray(v)) return v.every(numbersOk);
  return !isRecord(v) || Object.values(v).every(numbersOk);
}
export function isB64(v: unknown, bytes?: number): v is string {
  if (typeof v !== "string" || v.length === 0) return false;
  const b = Buffer.from(v, "base64");
  return b.toString("base64") === v && (bytes === undefined || b.length === bytes);
}
const pubProto = Object.getPrototypeOf(generateKeyPairSync("ed25519").publicKey) as object;
const keyTypeOf = Object.getOwnPropertyDescriptor(KeyObject.prototype, "type")?.get as ((this: KeyObject) => string) | undefined;
const asymTypeOf = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(pubProto), "asymmetricKeyType")?.get as ((this: KeyObject) => string | undefined) | undefined;
const pubExportOf = Object.getOwnPropertyDescriptor(pubProto, "export")?.value as ((this: KeyObject, opts: { format: "der"; type: "spki" }) => Buffer) | undefined;
export function edPublic(b64: string): KeyObject | null {
  try {
    if (!isB64(b64) || asymTypeOf === undefined || pubExportOf === undefined) return null;
    const der = Buffer.from(b64, "base64");
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    if (asymTypeOf.call(key) !== "ed25519") return null;
    const back = pubExportOf.call(key, { format: "der", type: "spki" });
    return Buffer.isBuffer(back) && back.equals(der) ? key : null;
  } catch { return null; }
}
export function edTrustRoot(v: unknown): KeyObject | null {
  try {
    if (typeof v === "string") return edPublic(v);
    if (!(v instanceof KeyObject) || keyTypeOf === undefined || asymTypeOf === undefined || pubExportOf === undefined) return null;
    if (keyTypeOf.call(v) !== "public" || asymTypeOf.call(v) !== "ed25519") return null;
    const der = pubExportOf.call(v, { format: "der", type: "spki" });
    return Buffer.isBuffer(der) ? edPublic(der.toString("base64")) : null;
  } catch { return null; }
}
export function signMessage(format: string, unsigned: unknown, raw: KeyObject | string): { ok: true; signature: string } | Refusal {
  let key: KeyObject;
  try {
    if (!(typeof raw === "string" || raw instanceof KeyObject) || keyTypeOf === undefined || asymTypeOf === undefined) return refuse("refstd-receipt-key-invalid", "signing key cannot be read");
    key = typeof raw === "string" ? createPrivateKey(raw) : raw;
    if (keyTypeOf.call(key) !== "private" || asymTypeOf.call(key) !== "ed25519") return refuse("refstd-receipt-key-invalid", "signing key is not an Ed25519 private key");
  } catch { return refuse("refstd-receipt-key-invalid", "signing key cannot be read"); }
  let message: string;
  try { message = `${format}\n${canonicalizeJcs(unsigned)}`; } catch { return refuse("refstd-receipt-malformed", "record is not canonicalizable"); }
  try { return { ok: true, signature: cryptoSign(null, Buffer.from(message, "utf8"), key).toString("base64") }; } catch { return refuse("refstd-receipt-key-invalid", "signing key cannot sign"); }
}
export function verifyMessage(format: string, unsigned: unknown, key: KeyObject, signatureB64: string): boolean {
  try {
    const jcs = canonicalizeJcs(unsigned);
    return cryptoVerify(null, Buffer.from(`${format}\n${jcs}`, "utf8"), key, Buffer.from(signatureB64, "base64"));
  } catch { return false; }
}
function hasDuplicateKey(text: string): boolean {
  type Frame = { obj: boolean; keys: Set<string> | null; mode: string };
  const stack: Frame[] = [];
  const top = (): Frame | undefined => stack[stack.length - 1];
  let dup = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === " " || c === "\n" || c === "\t" || c === "\r") { i += 1; continue; }
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') { if (text[j] === "\\") j += 1; j += 1; }
      let s = "";
      try { s = JSON.parse(text.slice(i, j + 1)) as string; } catch { return false; }
      i = j + 1;
      const f = top();
      if (f?.obj && f.mode === "key") { if (f.keys!.has(s)) dup = true; f.keys!.add(s); f.mode = "colon"; }
      else if (f) f.mode = "after";
      continue;
    }
    if (c === "{") { stack.push({ obj: true, keys: new Set(), mode: "key" }); i += 1; continue; }
    if (c === "[") { stack.push({ obj: false, keys: null, mode: "value" }); i += 1; continue; }
    if (c === "}" || c === "]") { stack.pop(); const f = top(); if (f) f.mode = "after"; i += 1; continue; }
    if (c === ":") { const f = top(); if (f?.obj) f.mode = "value"; i += 1; continue; }
    if (c === ",") { const f = top(); if (f) f.mode = f.obj ? "key" : "value"; i += 1; continue; }
    while (i < text.length && !",}] \t\n\r".includes(text[i]!)) i += 1;
    const f = top();
    if (f) f.mode = "after";
  }
  return dup;
}
export function parseSigned(bytes: string): { ok: true; value: Record<string, unknown> } | Refusal {
  let parsed: unknown;
  try { parsed = JSON.parse(bytes) as unknown; } catch { return refuse("refstd-receipt-malformed", "signed record is not JSON"); }
  if (!isRecord(parsed)) return refuse("refstd-receipt-malformed", "signed record is not an object");
  if (hasDuplicateKey(bytes)) return refuse("refstd-receipt-duplicate-key", "signed record repeats an object key");
  let canon: string;
  try { canon = canonicalizeJcs(parsed); } catch { return refuse("refstd-receipt-malformed", "signed record is not canonicalizable"); }
  if (canon !== bytes) return refuse("refstd-receipt-noncanonical-bytes", "signed bytes are not the canonical form");
  if (!numbersOk(parsed)) return refuse("refstd-receipt-malformed", "a number is not a non-negative safe integer");
  return { ok: true, value: parsed };
}
