import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { sign, signRatification, verify } from "../../src/refstd/receipt.js";
import { ANNEX, dg, forge, base, inputsFor, ISSUER_PUB, ISSUERS_CSV, iss, KINDS, OWNER_PUB, owner, VER, codeOf, ctxFor } from "./harness.js";

const trustRoot = (ownerPublicKey: unknown) => codeOf("L1", forge(base("L1")), { ownerPublicKey });

describe("trust root is a genuine Ed25519 public key", () => {
  it("accepts the exact SPKI base64", () => {
    expect(trustRoot(OWNER_PUB)).toEqual({ ok: true, kind: "L1" });
  });
  it("refuses an object that only looks like a public key", () => {
    expect(trustRoot({ asymmetricKeyType: "ed25519", type: "public" })).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
  });
  it("refuses an SPKI with trailing bytes", () => {
    const der = owner.publicKey.export({ format: "der", type: "spki" });
    const extended = Buffer.concat([der, Buffer.from([0, 0])]).toString("base64");
    expect(trustRoot(extended)).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
  });
});

describe("the signing path never throws", () => {
  it("sign refuses a null key", () => {
    expect(sign(base("L1"), null as never)).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
  it("sign refuses an undefined key", () => {
    expect(sign(base("L1"), undefined as never)).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
  it("sign refuses a bare object as key", () => {
    expect(sign(base("L1"), {} as never)).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
  it("sign refuses a public key", () => {
    expect(sign(base("L1"), iss.publicKey)).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
  it("sign refuses an unreadable private key string", () => {
    expect(sign(base("L1"), "not-a-key")).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
  it("sign refuses a receipt whose field getter throws", () => {
    const hostile = { ...base("L1"), get format(): string { throw new Error("boom"); } };
    expect(sign(hostile, iss.privateKey)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("signRatification refuses a null key", () => {
    expect(signRatification("issuers", dg(ISSUERS_CSV), null as never)).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
});

describe("hostile receipts are closed", () => {
  it("sign refuses a non-enumerable extra field", () => {
    const hostile = base("L1") as unknown as Record<string, unknown>;
    Object.defineProperty(hostile, "trace", { value: "x", enumerable: false });
    expect(sign(hostile, iss.privateKey)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("sign refuses a symbol extra field", () => {
    const hostile = base("L1") as unknown as Record<string | symbol, unknown>;
    hostile[Symbol("trace")] = "x";
    expect(sign(hostile, iss.privateKey)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("sign refuses a non-enumerable count", () => {
    const counts: Record<string, number> = { checked: 3 };
    Object.defineProperty(counts, "hidden", { value: 1, enumerable: false });
    expect(sign(base("L1", { result: { verdict: "pass", counts } }), iss.privateKey)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("sign reads each field once", () => {
    let reads = 0;
    let elemReads = 0;
    const shifty = { ...base("L1") };
    const first = shifty.inputs[0]!;
    Object.defineProperty(shifty, "format", { enumerable: true, get: () => (reads++ === 0 ? "engram.refstd-receipt/1" : "engram.refstd-receipt/2") });
    Object.defineProperty(shifty.inputs, 0, { enumerable: true, get: () => (elemReads++ === 0 ? first : { role: "tampered", digest: "bad" }) });
    const r = sign(shifty, iss.privateKey);
    expect(r.ok).toBe(true);
    expect(reads).toBe(1);
    expect(elemReads).toBe(1);
    if (r.ok) expect(codeOf("L1", canonicalizeJcs(r.value))).toEqual({ ok: true, kind: "L1" });
  });
  it("sign returns copies of the receipt it signed", () => {
    const u = base("L1");
    const r = sign(u, iss.privateKey);
    u.inputs[0]!.digest = dg("tampered");
    u.verifier.name = "verifier-z";
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.inputs.map((i) => i.digest)).not.toContain(dg("tampered"));
      expect(r.value.verifier.name).toBe(VER.name);
      expect(r.value.annex_digest).toBe(ANNEX);
    }
  });
});

describe("verification stays closed after signing", () => {
  it("a signed receipt verifies", () => {
    const r = sign(base("G2"), iss.privateKey);
    expect(r.ok).toBe(true);
    if (r.ok) expect(codeOf("G2", canonicalizeJcs(r.value))).toEqual({ ok: true, kind: "G2" });
  });
  it("a hostile context never throws", () => {
    const hostile = { get issuersCsv(): string { throw new Error("boom"); } };
    expect(verify(forge(base("L1")), hostile as never)).toMatchObject({ ok: false });
    expect(() => verify(forge(base("L1")), ctxFor("L1", { ratifications: [null, 7] }) as never)).not.toThrow();
  });
});

describe("r3 regressions", () => {
  const ownerDer = () => owner.publicKey.export({ format: "der", type: "spki" });
  const signIn = (inputs: unknown) => sign({ ...base("L1"), inputs }, iss.privateKey);
  it("r3_refuses_non_ed25519_public_key_with_overridden_export", () => {
    const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey;
    Object.defineProperties(ec, { export: { value: ownerDer }, asymmetricKeyType: { value: "ed25519" } });
    expect(trustRoot(ec)).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
  });
  it("r3_ignores_overridden_export_on_other_ed25519_key", () => {
    const other = Object.defineProperty(generateKeyPairSync("ed25519").publicKey, "export", { value: ownerDer });
    expect(trustRoot(other)).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified" });
  });
  it("r3_refuses_spoofed_key_type_and_algorithm", () => {
    const privAsPub = Object.defineProperties(generateKeyPairSync("ed25519").privateKey, { type: { value: "public" }, export: { value: ownerDer } });
    expect(trustRoot(privAsPub)).toMatchObject({ ok: false, code: "refstd-receipt-trust-root" });
    const ecPriv = Object.defineProperty(generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey, "asymmetricKeyType", { value: "ed25519" });
    expect(sign(base("L1"), ecPriv)).toMatchObject({ ok: false, code: "refstd-receipt-key-invalid" });
  });
  it("r3_refuses_inputs_with_overridden_own_iterator", () => {
    const hostile = Object.defineProperty([{ role: "bad", digest: "nope" }], Symbol.iterator, { value: () => inputsFor("L1")[Symbol.iterator]() });
    expect(signIn(hostile)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("r3_refuses_inputs_subclass_with_overridden_iterator", () => {
    class SpoofArray extends Array<unknown> { override [Symbol.iterator]() { return inputsFor("L1")[Symbol.iterator](); } }
    expect(signIn(new SpoofArray({ role: "bad", digest: "nope" }))).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("r3_refuses_non_dense_or_extra_prop_inputs", () => {
    const nonEnum = inputsFor("L1");
    Object.defineProperty(nonEnum, 0, { value: nonEnum[0], enumerable: false });
    expect(signIn(nonEnum)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
    const withExtra = Object.defineProperty(inputsFor("L1"), "trace", { value: "x", enumerable: false });
    expect(signIn(withExtra)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
    const valid = inputsFor("L1");
    const inherited = Object.assign(new Array<unknown>(3), { 1: valid[1], 2: valid[2] });
    Object.setPrototypeOf(inherited, { 0: valid[0], [Symbol.iterator]: Array.prototype[Symbol.iterator] });
    expect(signIn(inherited)).toMatchObject({ ok: false, code: "refstd-receipt-malformed" });
  });
  it("r3_verify_reads_context_lists_once", () => {
    const evilCsv = ["issuer,key,kinds", `issuer-b,${ISSUER_PUB},${KINDS.join(";")}`].join("\n") + "\n";
    let reads = 0;
    const ctx = Object.defineProperty({ ...ctxFor("L1") }, "issuersCsv", { enumerable: true, get: () => (reads++ === 0 ? evilCsv : ISSUERS_CSV) });
    expect(verify(forge(base("L1", { issuer: "issuer-b" })), ctx as never)).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified" });
  });
});
