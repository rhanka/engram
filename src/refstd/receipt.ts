import type { KeyObject } from "node:crypto";
import { checkRatifications, parseIssuers, parseVerifiers } from "./lists.js";
import { IDENT, RECEIPT_FORMAT, edPublic, exactKeys, isB64, isHex64, isRecord, parseSigned, refuse, requiredRoles, signMessage, verifyMessage, BINDINGS, type InputBinding, type ReceiptKind, type Refusal, type SignOutcome, type SignedReceipt, type UnsignedReceipt, type VerifyContext, type VerifyOutcome } from "./signed.js";

export { parseIssuers, parseVerifiers, signRatification } from "./lists.js";
export { BINDINGS, RATIFICATION_FORMAT, RECEIPT_FORMAT, requiredRoles } from "./signed.js";
export type { InputBinding, IssuerRow, RatificationOutcome, ReceiptKind, Refusal, ResultBody, SignOutcome, SignedRatification, SignedReceipt, UnsignedRatification, UnsignedReceipt, VerifierRef, VerifierRow, VerifyContext, VerifyOutcome } from "./signed.js";

function receiptShape(v: Record<string, unknown>, signed: boolean): Refusal | null {
  const bad = (reason: string): Refusal => refuse("refstd-receipt-malformed", reason);
  const keys = ["format", "kind", "issuer", "verifier", "inputs", "result", "annex_digest", ...(signed ? ["signature"] : [])];
  if (!exactKeys(v, keys)) return bad("receipt fields are not the closed set");
  if (v.format !== RECEIPT_FORMAT) return bad("receipt format is not " + RECEIPT_FORMAT);
  if (typeof v.kind !== "string" || !Object.hasOwn(BINDINGS, v.kind)) return bad("receipt kind is unknown");
  if (typeof v.issuer !== "string" || !IDENT.test(v.issuer)) return bad("receipt issuer is malformed");
  if (!isRecord(v.verifier) || !exactKeys(v.verifier, ["name", "version", "package_digest", "configuration_digest"])) return bad("receipt verifier is not the closed set");
  if (typeof v.verifier.name !== "string" || !IDENT.test(v.verifier.name) || typeof v.verifier.version !== "string" || !IDENT.test(v.verifier.version)) return bad("receipt verifier name or version is malformed");
  if (!isHex64(v.verifier.package_digest) || !isHex64(v.verifier.configuration_digest)) return bad("receipt verifier digest is not sha256");
  if (!Array.isArray(v.inputs) || v.inputs.some((x) => !isRecord(x) || !exactKeys(x, ["role", "digest"]) || typeof x.role !== "string" || x.role === "" || !isHex64(x.digest))) return bad("receipt inputs are malformed");
  if (!isRecord(v.result) || !exactKeys(v.result, ["verdict", "counts"])) return bad("receipt result is not the closed set");
  if (v.result.verdict !== "pass" && v.result.verdict !== "fail") return bad("receipt verdict is unknown");
  if (!isRecord(v.result.counts) || Object.entries(v.result.counts).some(([k, x]) => k === "" || typeof x !== "number" || !Number.isSafeInteger(x) || x < 0)) return bad("receipt counts are malformed");
  if (!isHex64(v.annex_digest)) return bad("receipt annex_digest is not sha256");
  if (signed && !isB64(v.signature, 64)) return bad("receipt signature is not base64 Ed25519");
  return null;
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
  if (!isRecord(unsigned)) return refuse("refstd-receipt-malformed", "receipt is not an object");
  const shape = receiptShape(unsigned, false);
  if (shape !== null) return shape;
  const u = unsigned as unknown as UnsignedReceipt;
  const fault = matrixFault(u.kind, u.inputs);
  if (fault !== null) return refuse("refstd-receipt-inputs", fault);
  const body: UnsignedReceipt = { ...u, inputs: [...u.inputs].sort(byRole) };
  const s = signMessage(RECEIPT_FORMAT, body, privateKey);
  if (!s.ok) return s;
  return { ok: true, value: { ...body, signature: s.signature } };
}
export function verify(bytes: string, ctx: VerifyContext): VerifyOutcome {
  try {
    if (typeof bytes !== "string" || !isRecord(ctx)) return refuse("refstd-receipt-malformed", "receipt bytes or context is malformed");
    const p = parseSigned(bytes);
    if (!p.ok) return p;
    const shape = receiptShape(p.value, true);
    if (shape !== null) return shape;
    const r = p.value as unknown as SignedReceipt;
    const roles = r.inputs.map((x) => x.role);
    if (roles.some((role, idx) => idx > 0 && roles[idx - 1]! > role)) return refuse("refstd-receipt-inputs", "inputs are not sorted by role");
    const fault = matrixFault(r.kind, r.inputs);
    if (fault !== null) return refuse("refstd-receipt-inputs", fault);
    const issuers = parseIssuers(ctx.issuersCsv);
    if (!issuers.ok) return issuers;
    const verifiers = parseVerifiers(ctx.verifiersCsv);
    if (!verifiers.ok) return verifiers;
    const rat = checkRatifications(ctx);
    if (rat !== null) return rat;
    const issuerRow = issuers.rows.find((row) => row.issuer === r.issuer && row.kinds.includes(r.kind));
    if (issuerRow === undefined) return refuse("refstd-receipt-issuer-unapproved", `issuer ${r.issuer} is not listed for ${r.kind}`);
    const v = r.verifier;
    const approved = verifiers.rows.some((row) => row.kind === r.kind && row.name === v.name && row.version === v.version && row.package_digest === v.package_digest && row.configuration_digest === v.configuration_digest);
    if (!approved) return refuse("refstd-receipt-verifier-unapproved", `verifier ${v.name}@${v.version} is not approved for ${r.kind}`);
    for (const input of r.inputs) {
      if (!isRecord(ctx.expectedInputs) || ctx.expectedInputs[input.role] !== input.digest) return refuse("refstd-receipt-input-mismatch", `role ${input.role} digest does not match its pin`);
    }
    if (ctx.expectedAnnexDigest !== r.annex_digest) return refuse("refstd-receipt-annex-mismatch", "annex digest does not match its pin");
    const { signature, ...unsigned } = r;
    const key = edPublic(issuerRow.key);
    if (key === null) return refuse("refstd-receipt-issuer-unapproved", `issuer ${r.issuer} key is not Ed25519`);
    if (!verifyMessage(RECEIPT_FORMAT, unsigned, key, signature)) return refuse("refstd-receipt-signature-invalid", "signature does not verify");
    return { ok: true, kind: r.kind };
  } catch { return refuse("refstd-receipt-malformed", "receipt cannot be verified"); }
}
