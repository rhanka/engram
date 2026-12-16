import { createHash, type KeyObject } from "node:crypto";
import { BINDINGS, IDENT, RATIFICATION_FORMAT, edPublic, edTrustRoot, exactKeys, isB64, isHex64, parseSigned, refuse, signMessage, verifyMessage, type IssuerRow, type RatificationOutcome, type ReceiptKind, type Refusal, type SignedRatification, type UnsignedRatification, type VerifierRow, type VerifyContext } from "./signed.js";

const listBad = (reason: string): Refusal => refuse("refstd-receipt-list-malformed", reason);
function csvLines(text: unknown): string[] | null {
  if (typeof text !== "string" || text.includes("\r") || text.includes('"')) return null;
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length === 0 || lines.some((l) => l === "" || l.trim() !== l)) return null;
  return lines;
}
export function parseIssuers(text: unknown): { ok: true; rows: IssuerRow[] } | Refusal {
  const lines = csvLines(text);
  if (lines === null || lines[0] !== "issuer,key,kinds") return listBad("issuers.csv header is not issuer,key,kinds");
  const rows: IssuerRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    if (cells.length !== 3) return listBad("issuers.csv row is not issuer,key,kinds: " + line);
    const [issuer, key, kindsCell] = cells as [string, string, string];
    if (!IDENT.test(issuer)) return listBad("issuers.csv issuer is malformed: " + issuer);
    if (rows.some((r) => r.issuer === issuer)) return listBad("issuers.csv repeats issuer " + issuer);
    if (!isB64(key) || edPublic(key) === null) return listBad("issuers.csv key is not Ed25519 SPKI for " + issuer);
    const kinds = kindsCell.split(";");
    if (kinds.some((k) => !Object.hasOwn(BINDINGS, k)) || new Set(kinds).size !== kinds.length) return listBad("issuers.csv kinds are malformed for " + issuer);
    rows.push({ issuer, key, kinds: kinds as ReceiptKind[] });
  }
  return { ok: true, rows };
}
export function parseVerifiers(text: unknown): { ok: true; rows: VerifierRow[] } | Refusal {
  const lines = csvLines(text);
  if (lines === null || lines[0] !== "kind,name,version,package_digest,configuration_digest") return listBad("verifiers.csv header is not kind,name,version,package_digest,configuration_digest");
  const rows: VerifierRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    if (cells.length !== 5) return listBad("verifiers.csv row has five cells expected: " + line);
    const [kind, name, version, package_digest, configuration_digest] = cells as [string, string, string, string, string];
    if (!Object.hasOwn(BINDINGS, kind)) return listBad("verifiers.csv kind is unknown: " + kind);
    if (!IDENT.test(name) || !IDENT.test(version)) return listBad("verifiers.csv name or version is malformed: " + line);
    if (!isHex64(package_digest) || !isHex64(configuration_digest)) return listBad("verifiers.csv digest is not sha256: " + line);
    if (rows.some((r) => r.kind === kind && r.name === name && r.version === version)) return listBad("verifiers.csv repeats " + kind + "," + name + "," + version);
    rows.push({ kind: kind as ReceiptKind, name, version, package_digest, configuration_digest });
  }
  return { ok: true, rows };
}
export function signRatification(list: "issuers" | "verifiers", digest: string, privateKey: KeyObject | string): RatificationOutcome {
  if (list !== "issuers" && list !== "verifiers") return refuse("refstd-receipt-malformed", "ratification list is unknown");
  if (!isHex64(digest)) return refuse("refstd-receipt-malformed", "ratification digest is not sha256");
  const body: UnsignedRatification = { format: RATIFICATION_FORMAT, list, digest };
  const s = signMessage(RATIFICATION_FORMAT, body, privateKey);
  if (!s.ok) return s;
  return { ok: true, value: { ...body, signature: s.signature } };
}
function ratificationOk(bytes: unknown, list: "issuers" | "verifiers", digest: string, owner: KeyObject): boolean {
  if (typeof bytes !== "string") return false;
  const p = parseSigned(bytes);
  if (!p.ok || !exactKeys(p.value, ["format", "list", "digest", "signature"])) return false;
  if (p.value.format !== RATIFICATION_FORMAT || p.value.list !== list || p.value.digest !== digest || !isB64(p.value.signature, 64)) return false;
  const { signature, ...unsigned } = p.value as unknown as SignedRatification;
  return verifyMessage(RATIFICATION_FORMAT, unsigned, owner, signature);
}
export function checkRatifications(ctx: VerifyContext): Refusal | null {
  const owner = edTrustRoot(ctx?.ownerPublicKey);
  if (owner === null) return refuse("refstd-receipt-trust-root", "trust root is missing or not an Ed25519 public key");
  const rawRats = ctx.ratifications;
  const rats: unknown[] = [];
  if (Array.isArray(rawRats)) {
    const n = rawRats.length;
    if (Number.isSafeInteger(n) && n >= 0 && Object.getOwnPropertySymbols(rawRats).length === 0 && Object.getOwnPropertyNames(rawRats).length === n + 1) {
      for (let i = 0; i < n; i += 1) {
        const d = Object.getOwnPropertyDescriptor(rawRats, String(i));
        if (d === undefined || !d.enumerable) { rats.length = 0; break; }
        rats.push("get" in d ? d.get?.call(rawRats) : d.value);
      }
    }
  }
  for (const list of ["issuers", "verifiers"] as const) {
    const text = list === "issuers" ? ctx.issuersCsv : ctx.verifiersCsv;
    if (typeof text !== "string") return refuse("refstd-receipt-list-unratified", list + ".csv is missing");
    const digest = createHash("sha256").update(text, "utf8").digest("hex");
    if (!rats.some((r) => ratificationOk(r, list, digest, owner))) return refuse("refstd-receipt-list-unratified", list + ".csv has no owner ratification for its digest");
  }
  return null;
}
