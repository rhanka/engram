import { createHash, generateKeyPairSync, sign as edSign, type KeyObject } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { signRatification, verify, type ReceiptKind, type UnsignedReceipt } from "../../src/refstd/receipt.js";

export const dg = (s: string): string => createHash("sha256").update(s).digest("hex");
/** Expected binding matrix, written down independently of BINDINGS/requiredRoles. */
export const MATRIX: Record<ReceiptKind, readonly string[]> = {
  L1: ["artefact", "source-manifest", "sources-ledger"],
  L2: ["artefact", "exposure-ledger", "families", "provenance"],
  exposure: ["exposure-ledger", "families", "session-manifest"],
  L3: ["code-lists", "core", "limits", "registry"],
  L4: ["code-lists", "registry", "schema-closure", "second-extraction"],
  G1: ["code-lists", "registry", "schema-closure"],
  G2: ["bridge", "code-lists", "core", "registry", "reviews"],
  G3: ["bridge", "code-lists", "codec-tables", "corpus", "registry"],
  G4: ["codec-tables", "corpus", "mutations", "schema-closure"],
  closure: ["artefact", "clearances", "closure-manifest", "source-manifest"],
};
export const KINDS = Object.keys(MATRIX) as ReceiptKind[];
export const VER = { name: "verifier-a", version: "1.2.3", package_digest: dg("pkg-a"), configuration_digest: dg("cfg-a") };
export const ANNEX = dg("annex-a");
export const owner = generateKeyPairSync("ed25519");
export const OWNER_PUB = owner.publicKey.export({ format: "der", type: "spki" }).toString("base64");
export const otherOwner = generateKeyPairSync("ed25519");
export const iss = generateKeyPairSync("ed25519");
export const ISSUER_PUB = iss.publicKey.export({ format: "der", type: "spki" }).toString("base64");
export const inputsFor = (kind: ReceiptKind) => MATRIX[kind].map((role) => ({ role, digest: dg("in-" + role) }));
export const pinsFor = (kind: ReceiptKind): Record<string, string> => Object.fromEntries(inputsFor(kind).map((i) => [i.role, i.digest]));
export function base(kind: ReceiptKind, patch: Partial<UnsignedReceipt> = {}): UnsignedReceipt {
  return { format: "engram.refstd-receipt/1", kind, issuer: "issuer-a", verifier: { ...VER }, inputs: inputsFor(kind), result: { verdict: "pass", counts: { checked: 3 } }, annex_digest: ANNEX, ...patch };
}
export function forge(unsigned: UnsignedReceipt): string {
  const inputs = [...unsigned.inputs].sort((a, b) => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0));
  const body = canonicalizeJcs({ ...unsigned, inputs });
  const signature = edSign(null, Buffer.from(`${unsigned.format}\n${body}`, "utf8"), iss.privateKey).toString("base64");
  return canonicalizeJcs({ ...unsigned, inputs, signature });
}
export const ISSUERS_CSV = ["issuer,key,kinds", `issuer-a,${ISSUER_PUB},${KINDS.join(";")}`].join("\n") + "\n";
export const verifiersCsv = (kinds: ReceiptKind[]): string => ["kind,name,version,package_digest,configuration_digest", ...kinds.map((k) => `${k},${VER.name},${VER.version},${VER.package_digest},${VER.configuration_digest}`)].join("\n") + "\n";
export const VERIFIERS_CSV = verifiersCsv(KINDS);
export function ratify(list: "issuers" | "verifiers", text: string, key: KeyObject = owner.privateKey): string {
  const r = signRatification(list, dg(text), key);
  if (!r.ok) throw new Error("ratification refused: " + r.code);
  return canonicalizeJcs(r.value);
}
export const RATS = [ratify("issuers", ISSUERS_CSV), ratify("verifiers", VERIFIERS_CSV)];
export function ctxFor(kind: ReceiptKind, over: Record<string, unknown> = {}) {
  return { issuersCsv: ISSUERS_CSV, verifiersCsv: VERIFIERS_CSV, ratifications: RATS, expectedInputs: pinsFor(kind), expectedAnnexDigest: ANNEX, ownerPublicKey: owner.publicKey, ...over };
}
export const codeOf = (kind: ReceiptKind, bytes: string, over: Record<string, unknown> = {}) => verify(bytes, ctxFor(kind, over) as never);
