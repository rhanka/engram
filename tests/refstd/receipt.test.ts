import { createHash, generateKeyPairSync, sign as edSign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { BINDINGS, requiredRoles, sign, signRatification, verify, type ReceiptKind, type UnsignedReceipt } from "../../src/refstd/receipt.js";

const dg = (s: string): string => createHash("sha256").update(s).digest("hex");
const KINDS = Object.keys(BINDINGS) as ReceiptKind[];
const VER = { name: "verifier-a", version: "1.2.3", package_digest: dg("pkg-a"), configuration_digest: dg("cfg-a") };
const ANNEX = dg("annex-a");
const owner = generateKeyPairSync("ed25519");
const OWNER_PUB = owner.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const otherOwner = generateKeyPairSync("ed25519");
const iss = generateKeyPairSync("ed25519");
const ISSUER_PUB = iss.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const inputsFor = (kind: ReceiptKind) => requiredRoles(kind).map((role) => ({ role, digest: dg("in-" + role) }));
const pinsFor = (kind: ReceiptKind): Record<string, string> => Object.fromEntries(inputsFor(kind).map((i) => [i.role, i.digest]));
function base(kind: ReceiptKind, patch: Partial<UnsignedReceipt> = {}): UnsignedReceipt {
  return { format: "engram.refstd-receipt/1", kind, issuer: "issuer-a", verifier: { ...VER }, inputs: inputsFor(kind), result: { verdict: "pass", counts: { checked: 3 } }, annex_digest: ANNEX, ...patch };
}
function forge(unsigned: UnsignedReceipt): string {
  const inputs = [...unsigned.inputs].sort((a, b) => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0));
  const body = canonicalizeJcs({ ...unsigned, inputs });
  const signature = edSign(null, Buffer.from(`${unsigned.format}\n${body}`, "utf8"), iss.privateKey).toString("base64");
  return canonicalizeJcs({ ...unsigned, inputs, signature });
}
const ISSUERS_CSV = ["issuer,key,kinds", `issuer-a,${ISSUER_PUB},${KINDS.join(";")}`].join("\n") + "\n";
const verifiersCsv = (kinds: ReceiptKind[]): string => ["kind,name,version,package_digest,configuration_digest", ...kinds.map((k) => `${k},${VER.name},${VER.version},${VER.package_digest},${VER.configuration_digest}`)].join("\n") + "\n";
const VERIFIERS_CSV = verifiersCsv(KINDS);
function ratify(list: "issuers" | "verifiers", text: string, key: KeyObject = owner.privateKey): string {
  const r = signRatification(list, dg(text), key);
  if (!r.ok) throw new Error("ratification refused: " + r.code);
  return canonicalizeJcs(r.value);
}
const RATS = [ratify("issuers", ISSUERS_CSV), ratify("verifiers", VERIFIERS_CSV)];
function ctxFor(kind: ReceiptKind, over: Record<string, unknown> = {}) {
  return { issuersCsv: ISSUERS_CSV, verifiersCsv: VERIFIERS_CSV, ratifications: RATS, expectedInputs: pinsFor(kind), expectedAnnexDigest: ANNEX, ownerPublicKey: owner.publicKey, ...over };
}
const codeOf = (kind: ReceiptKind, bytes: string, over: Record<string, unknown> = {}) => verify(bytes, ctxFor(kind, over) as never);

describe("valid receipts", () => {
  it.each(KINDS)("kind %s verifies", (kind) => {
    expect(codeOf(kind, forge(base(kind)))).toEqual({ ok: true, kind });
  });
  it("sign output verifies", () => {
    const r = sign(base("L1"), iss.privateKey);
    expect(r.ok).toBe(true);
    if (r.ok) expect(codeOf("L1", canonicalizeJcs(r.value))).toEqual({ ok: true, kind: "L1" });
  });
  it("sign refuses a repeated role", () => {
    const u = base("L1");
    const first = u.inputs[0]!;
    expect(sign({ ...u, inputs: [...u.inputs, first] }, iss.privateKey).ok).toBe(false);
  });
});

describe("binding matrix", () => {
  for (const kind of KINDS) {
    it(`${kind}: a missing role is refused`, () => {
      expect(codeOf(kind, forge(base(kind, { inputs: inputsFor(kind).slice(1) })))).toMatchObject({ ok: false, code: "refstd-receipt-inputs" });
    });
    it(`${kind}: an extra role is refused`, () => {
      expect(codeOf(kind, forge(base(kind, { inputs: [...inputsFor(kind), { role: "extra-role", digest: dg("in-extra") }] })))).toMatchObject({ ok: false, code: "refstd-receipt-inputs" });
    });
    it(`${kind}: a repeated role is refused`, () => {
      const inputs = [...inputsFor(kind), inputsFor(kind)[0]!];
      expect(codeOf(kind, forge(base(kind, { inputs })))).toMatchObject({ ok: false, code: "refstd-receipt-inputs" });
    });
  }
});

describe("signed bytes", () => {
  it("reordered keys are refused", () => {
    const v = JSON.parse(forge(base("L1"))) as Record<string, unknown>;
    const raw = JSON.stringify({ signature: v.signature, format: v.format, kind: v.kind, issuer: v.issuer, verifier: v.verifier, inputs: v.inputs, result: v.result, annex_digest: v.annex_digest });
    expect(codeOf("L1", raw)).toMatchObject({ ok: false, code: "refstd-receipt-noncanonical-bytes" });
  });
  it("a duplicated key is refused", () => {
    const raw = forge(base("L1")).replace('"format":"engram.refstd-receipt/1"', '"format":"engram.refstd-receipt/1","format":"engram.refstd-receipt/1"');
    expect(codeOf("L1", raw)).toMatchObject({ ok: false, code: "refstd-receipt-duplicate-key" });
  });
  it("stray whitespace is refused", () => {
    expect(codeOf("L1", forge(base("L1")).replace('":', '": '))).toMatchObject({ ok: false, code: "refstd-receipt-noncanonical-bytes" });
  });
});

describe("issuers, verifiers and ratification", () => {
  it("an issuer not listed for the kind is refused", () => {
    const csv = ["issuer,key,kinds", `issuer-a,${ISSUER_PUB},L1`].join("\n") + "\n";
    expect(codeOf("G1", forge(base("G1")), { issuersCsv: csv, ratifications: [ratify("issuers", csv), RATS[1]] })).toMatchObject({ ok: false, code: "refstd-receipt-issuer-unapproved" });
  });
  it("a verifier absent from verifiers.csv is refused", () => {
    const csv = verifiersCsv(KINDS.filter((k) => k !== "G1"));
    expect(codeOf("G1", forge(base("G1")), { verifiersCsv: csv, ratifications: [RATS[0], ratify("verifiers", csv)] })).toMatchObject({ ok: false, code: "refstd-receipt-verifier-unapproved" });
  });
  it("a verifier version with no approved row is refused", () => {
    expect(codeOf("G1", forge(base("G1", { verifier: { ...VER, version: "9.9.9" } })))).toMatchObject({ ok: false, code: "refstd-receipt-verifier-unapproved" });
  });
  it("issuers.csv without ratification is refused", () => {
    expect(codeOf("L1", forge(base("L1")), { ratifications: [RATS[1]] })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified", reason: expect.stringContaining("issuers") });
  });
  it("verifiers.csv without ratification is refused", () => {
    expect(codeOf("L1", forge(base("L1")), { ratifications: [RATS[0]] })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified", reason: expect.stringContaining("verifiers") });
  });
  it("a ratification of another digest does not count", () => {
    expect(codeOf("L1", forge(base("L1")), { ratifications: [ratify("issuers", ISSUERS_CSV + "x"), RATS[1]] })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified" });
  });
});

describe("trust root", () => {
  it("a ratification signed by another key than the supplied trust root is refused", () => {
    const rats = [ratify("issuers", ISSUERS_CSV, otherOwner.privateKey), ratify("verifiers", VERIFIERS_CSV, otherOwner.privateKey)];
    expect(codeOf("L1", forge(base("L1")), { ratifications: rats })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified" });
  });
  it("a missing trust root is refused", () => {
    expect(codeOf("L1", forge(base("L1")), { ownerPublicKey: undefined })).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
  });
  it("a malformed trust root is refused", () => {
    expect(codeOf("L1", forge(base("L1")), { ownerPublicKey: "not-spki" })).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
    expect(codeOf("L1", forge(base("L1")), { ownerPublicKey: Buffer.from("hello").toString("base64") })).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
    expect(codeOf("L1", forge(base("L1")), { ownerPublicKey: owner.privateKey })).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
  });
  it("the trust root as SPKI base64 verifies", () => {
    expect(codeOf("L1", forge(base("L1")), { ownerPublicKey: OWNER_PUB })).toEqual({ ok: true, kind: "L1" });
  });
});

describe("pins, annex and signature", () => {
  it("a receipt of another digest is refused", () => {
    const pins = pinsFor("L1");
    const role = requiredRoles("L1")[0]!;
    expect(codeOf("L1", forge(base("L1")), { expectedInputs: { ...pins, [role]: dg("other") } })).toMatchObject({ ok: false, code: "refstd-receipt-input-mismatch" });
  });
  it("an annex mismatch is refused", () => {
    expect(codeOf("L1", forge(base("L1")), { expectedAnnexDigest: dg("annex-other") })).toMatchObject({ ok: false, code: "refstd-receipt-annex-mismatch" });
  });
  it("a bad signature is refused", () => {
    const v = JSON.parse(forge(base("L1"))) as Record<string, unknown>;
    expect(codeOf("L1", canonicalizeJcs({ ...v, signature: Buffer.alloc(64, 7).toString("base64") }))).toMatchObject({ ok: false, code: "refstd-receipt-signature-invalid" });
  });
});
