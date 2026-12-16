import type { KeyObject } from "node:crypto";
import { checkRatifications, parseIssuers, parseVerifiers } from "./lists.js";
import { IDENT, RECEIPT_FORMAT, edPublic, exactKeys, isB64, isHex64, isRecord, parseSigned, refuse, requiredRoles, signMessage, verifyMessage, BINDINGS, type InputBinding, type ReceiptKind, type Refusal, type SignOutcome, type UnsignedReceipt, type VerifyContext, type VerifyOutcome } from "./signed.js";

export { parseIssuers, parseVerifiers, signRatification } from "./lists.js";
export { BINDINGS, RATIFICATION_FORMAT, RECEIPT_FORMAT, requiredRoles } from "./signed.js";
export type { InputBinding, IssuerRow, RatificationOutcome, ReceiptKind, Refusal, ResultBody, SignOutcome, SignedRatification, SignedReceipt, UnsignedRatification, UnsignedReceipt, VerifierRef, VerifierRow, VerifyContext, VerifyOutcome } from "./signed.js";

const RECEIPT_KEYS = ["format", "kind", "issuer", "verifier", "inputs", "result", "annex_digest"] as const;
const VERIFIER_KEYS = ["name", "version", "package_digest", "configuration_digest"] as const;
type Shape = { ok: true; value: UnsignedReceipt; signature: string | null } | Refusal;
function receiptShape(v: Record<string, unknown>, signed: boolean): Shape {
  const bad = (reason: string): Refusal => refuse("refstd-receipt-malformed", reason);
  if (!exactKeys(v, signed ? [...RECEIPT_KEYS, "signature"] : RECEIPT_KEYS)) return bad("receipt fields are not the closed set");
  const { format, kind, issuer, verifier, inputs, result, annex_digest } = v;
  const signature = signed ? v.signature : null;
  if (format !== RECEIPT_FORMAT) return bad("receipt format is not " + RECEIPT_FORMAT);
  if (typeof kind !== "string" || !Object.hasOwn(BINDINGS, kind)) return bad("receipt kind is unknown");
  if (typeof issuer !== "string" || !IDENT.test(issuer)) return bad("receipt issuer is malformed");
  if (!isRecord(verifier) || !exactKeys(verifier, VERIFIER_KEYS)) return bad("receipt verifier is not the closed set");
  const { name, version, package_digest, configuration_digest } = verifier;
  if (typeof name !== "string" || !IDENT.test(name) || typeof version !== "string" || !IDENT.test(version)) return bad("receipt verifier name or version is malformed");
  if (!isHex64(package_digest) || !isHex64(configuration_digest)) return bad("receipt verifier digest is not sha256");
  if (!isRecord(result) || !exactKeys(result, ["verdict", "counts"])) return bad("receipt result is not the closed set");
  const { verdict, counts } = result;
  if (verdict !== "pass" && verdict !== "fail") return bad("receipt verdict is unknown");
  if (!isRecord(counts) || Object.getOwnPropertyNames(counts).length !== Object.keys(counts).length || Object.getOwnPropertySymbols(counts).length > 0) return bad("receipt counts are malformed");
  const entries = Object.entries(counts);
  if (entries.some(([k, n]) => k === "" || typeof n !== "number" || !Number.isSafeInteger(n) || n < 0)) return bad("receipt counts are malformed");
  const tally = Object.fromEntries(entries) as Record<string, number>;
  if (!isHex64(annex_digest)) return bad("receipt annex_digest is not sha256");
  if (!Array.isArray(inputs)) return bad("receipt inputs are malformed");
  const len = inputs.length;
  if (!Number.isSafeInteger(len) || len < 0 || Object.getOwnPropertySymbols(inputs).length !== 0 || Object.getOwnPropertyNames(inputs).length !== len + 1) return bad("receipt inputs are malformed");
  const bindings: InputBinding[] = [];
  for (let i = 0; i < len; i += 1) {
    const desc = Object.getOwnPropertyDescriptor(inputs, String(i));
    if (desc === undefined || !desc.enumerable) return bad("receipt inputs are malformed");
    const row: unknown = "get" in desc ? desc.get?.call(inputs) : desc.value;
    if (!isRecord(row) || !exactKeys(row, ["role", "digest"])) return bad("receipt inputs are malformed");
    const { role, digest } = row;
    if (typeof role !== "string" || role === "" || !isHex64(digest)) return bad("receipt inputs are malformed");
    bindings.push({ role, digest });
  }
  const body: UnsignedReceipt = { format: RECEIPT_FORMAT, kind: kind as ReceiptKind, issuer, verifier: { name, version, package_digest, configuration_digest }, inputs: bindings, result: { verdict, counts: tally }, annex_digest };
  if (!signed) return { ok: true, value: body, signature: null };
  if (!isB64(signature, 64)) return bad("receipt signature is not base64 Ed25519");
  return { ok: true, value: body, signature };
}
function matrixFault(kind: ReceiptKind, inputs: InputBinding[]): string | null {
  const roles = inputs.map((x) => x.role);
  const dup = roles.find((r, idx) => roles.indexOf(r) !== idx);
  if (dup !== undefined) return `role ${dup} is repeated`;
  const required = requiredRoles(kind);
  const missing = required.filter((r) => !roles.includes(r));
  if (missing.length > 0) return `role ${missing[0]} is missing`;
  const extra = roles.filter((r) => !required.includes(r));
  if (extra.length > 0) return `role ${extra[0]} is extra`;
  return null;
}
const byRole = (a: InputBinding, b: InputBinding): number => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0);
export function sign(unsigned: unknown, privateKey: KeyObject | string): SignOutcome {
  try {
    if (!isRecord(unsigned)) return refuse("refstd-receipt-malformed", "receipt is not an object");
    const shape = receiptShape(unsigned, false);
    if (!shape.ok) return shape;
    const fault = matrixFault(shape.value.kind, shape.value.inputs);
    if (fault !== null) return refuse("refstd-receipt-inputs", fault);
    const body: UnsignedReceipt = { ...shape.value, inputs: [...shape.value.inputs].sort(byRole) };
    const s = signMessage(RECEIPT_FORMAT, body, privateKey);
    if (!s.ok) return s;
    return { ok: true, value: { ...body, signature: s.signature } };
  } catch { return refuse("refstd-receipt-malformed", "receipt cannot be signed"); }
}
export function verify(bytes: string, ctx: VerifyContext): VerifyOutcome {
  try {
    if (typeof bytes !== "string" || !isRecord(ctx)) return refuse("refstd-receipt-malformed", "receipt bytes or context is malformed");
    const p = parseSigned(bytes);
    if (!p.ok) return p;
    const shape = receiptShape(p.value, true);
    if (!shape.ok) return shape;
    const r = shape.value;
    const signature = shape.signature;
    const roles = r.inputs.map((x) => x.role);
    if (roles.some((role, idx) => idx > 0 && roles[idx - 1]! > role)) return refuse("refstd-receipt-inputs", "inputs are not sorted by role");
    const fault = matrixFault(r.kind, r.inputs);
    if (fault !== null) return refuse("refstd-receipt-inputs", fault);
    const { issuersCsv, verifiersCsv, ratifications, expectedInputs, expectedAnnexDigest, ownerPublicKey } = ctx;
    const issuers = parseIssuers(issuersCsv);
    if (!issuers.ok) return issuers;
    const verifiers = parseVerifiers(verifiersCsv);
    if (!verifiers.ok) return verifiers;
    const rat = checkRatifications({ issuersCsv, verifiersCsv, ratifications, expectedInputs, expectedAnnexDigest, ownerPublicKey });
    if (rat !== null) return rat;
    const issuerRow = issuers.rows.find((row) => row.issuer === r.issuer && row.kinds.includes(r.kind));
    if (issuerRow === undefined) return refuse("refstd-receipt-issuer-unapproved", `issuer ${r.issuer} is not listed for ${r.kind}`);
    const v = r.verifier;
    const approved = verifiers.rows.some((row) => row.kind === r.kind && row.name === v.name && row.version === v.version && row.package_digest === v.package_digest && row.configuration_digest === v.configuration_digest);
    if (!approved) return refuse("refstd-receipt-verifier-unapproved", `verifier ${v.name}@${v.version} is not approved for ${r.kind}`);
    for (const input of r.inputs) {
      if (!isRecord(expectedInputs) || !Object.hasOwn(expectedInputs, input.role) || expectedInputs[input.role] !== input.digest) return refuse("refstd-receipt-input-mismatch", `role ${input.role} digest does not match its pin`);
    }
    if (expectedAnnexDigest !== r.annex_digest) return refuse("refstd-receipt-annex-mismatch", "annex digest does not match its pin");
    const key = edPublic(issuerRow.key);
    if (key === null) return refuse("refstd-receipt-issuer-unapproved", `issuer ${r.issuer} key is not Ed25519`);
    if (signature === null || !verifyMessage(RECEIPT_FORMAT, r, key, signature)) return refuse("refstd-receipt-signature-invalid", "signature does not verify");
    return { ok: true, kind: r.kind };
  } catch { return refuse("refstd-receipt-malformed", "receipt cannot be verified"); }
}
