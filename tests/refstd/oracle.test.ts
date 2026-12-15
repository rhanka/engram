import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { ORACLE_VERDICT_FORMAT, digestOf, fakeOracle, keepCandidate, oracleCheck, signVerdict, verifyVerdict, type OracleRequest, type Verdict, type VerdictBody, type VerdictOutcome } from "../../src/refstd/oracle.js";

const VAL = generateKeyPairSync("ed25519");
const OTHER = generateKeyPairSync("ed25519");
const PIN = digestOf("closure-a");
const OLD_PIN = digestOf("closure-b");
const FAMILY = "family-x";
const MSG = "<a>1</a>";
const MUTANT = "<a>2</a>";
const RULES: { candidate: string; verdict: Verdict }[] = [{ candidate: MSG, verdict: "valid" }, { candidate: MUTANT, verdict: "invalid" }];
const req = (over: Partial<OracleRequest> = {}): OracleRequest => ({ family: FAMILY, candidate: MSG, pin: PIN, ...over });
const body = (over: Partial<VerdictBody> = {}): VerdictBody => ({ format: ORACLE_VERDICT_FORMAT, family: FAMILY, pin: PIN, candidate_digest: digestOf(MSG), validator: "validator-a", verdict: "valid", ...over });
function receipt(over: Partial<VerdictBody> = {}, key = VAL.privateKey): string {
  const s = signVerdict(body(over), key);
  if (!s.ok) throw new Error("verdict refused: " + s.code);
  return canonicalizeJcs(s.value);
}
const port = (rules: { candidate: string; verdict: Verdict }[]) => fakeOracle({ validator: "validator-a", privateKey: VAL.privateKey, rules });
const claim = (over: Partial<VerdictBody> = {}, patch: Record<string, unknown> = {}) => ({ check: () => ({ verdict: "valid", receipt: receipt(over), ...patch }) });
const bytes = (o: VerdictOutcome): string => (o.ok ? canonicalizeJcs(o.receipt) : o.code);

describe("oracle port: valid and invalid verdicts", () => {
  it("keeps a generated message the port reads valid", () => {
    expect(keepCandidate("corpus", oracleCheck(port(RULES), req(), VAL.publicKey))).toMatchObject({ ok: true, verdict: "valid" });
  });
  it("drops a generated message the port reads invalid", () => {
    const out = oracleCheck(port(RULES), req({ candidate: MUTANT }), VAL.publicKey);
    expect(keepCandidate("corpus", out)).toMatchObject({ ok: false, code: "refstd-oracle-candidate-dropped" });
  });
  it("drops an accepted mutation", () => {
    const out = oracleCheck(port(RULES), req(), VAL.publicKey);
    expect(keepCandidate("mutations", out)).toMatchObject({ ok: false, code: "refstd-oracle-candidate-dropped" });
  });
  it("keeps a mutation the port reads invalid", () => {
    const out = oracleCheck(port(RULES), req({ candidate: MUTANT }), VAL.publicKey);
    expect(keepCandidate("mutations", out)).toMatchObject({ ok: true, verdict: "invalid" });
  });
  it("drops and reports a candidate with no verdict", () => {
    const out = oracleCheck(port([]), req(), VAL.publicKey);
    expect(out).toMatchObject({ ok: false, code: "refstd-oracle-no-verdict" });
    expect(keepCandidate("corpus", out)).toEqual(out);
  });
  it("refuses an unknown consumer", () => {
    const out = oracleCheck(port(RULES), req(), VAL.publicKey);
    expect(keepCandidate("samples" as never, out)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
  it("refuses a verdict that carries no receipt of its own", () => {
    expect(keepCandidate("corpus", { ok: true, verdict: "valid", receipt: {} } as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    const out = oracleCheck(port(RULES), req(), VAL.publicKey);
    expect(keepCandidate("corpus", out.ok ? { ...out, verdict: "invalid" } : out)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
});

describe("oracle port: receipts are the verdict", () => {
  it("refuses a claim with no verdict receipt", () => {
    expect(oracleCheck({ check: () => ({ verdict: "valid" }) }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
  it("refuses a receipt for another pin as stale", () => {
    expect(oracleCheck(claim({ pin: OLD_PIN }), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-stale" });
  });
  it("refuses a receipt naming another family", () => {
    expect(oracleCheck(claim({ family: "family-y" }), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-family-mismatch" });
  });
  it("refuses a receipt for another candidate", () => {
    expect(oracleCheck(claim({ candidate_digest: digestOf(MUTANT) }), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-candidate-mismatch" });
  });
  it("refuses a claim that contradicts its receipt", () => {
    expect(oracleCheck(claim({ verdict: "invalid" }), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-verdict-mismatch" });
  });
  it("refuses a receipt signed by another key", () => {
    expect(oracleCheck(claim({}, { receipt: receipt({}, OTHER.privateKey) }), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-signature-invalid" });
  });
  it("refuses a receipt with a stray space or a repeated key", () => {
    const spaced = claim({}, { receipt: receipt().replace(",", ", ") });
    const r = receipt();
    const repeated = "{" + r.slice(1, r.indexOf(",") + 1) + r.slice(1);
    expect(oracleCheck(spaced, req(), VAL.publicKey).ok).toBe(false);
    expect(oracleCheck(claim({}, { receipt: repeated }), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-receipt-duplicate-key" });
  });
  it("verifies a hand-signed receipt under the pinned key only", () => {
    const unsigned = `{"candidate_digest":"${digestOf(MSG)}","family":"${FAMILY}","format":"${ORACLE_VERDICT_FORMAT}","pin":"${PIN}","validator":"validator-a","verdict":"valid"}`;
    const sig = sign(null, Buffer.from(`${ORACLE_VERDICT_FORMAT}\n${unsigned}`, "utf8"), VAL.privateKey).toString("base64");
    const independent = `{"candidate_digest":"${digestOf(MSG)}","family":"${FAMILY}","format":"${ORACLE_VERDICT_FORMAT}","pin":"${PIN}","signature":"${sig}","validator":"validator-a","verdict":"valid"}`;
    expect(verifyVerdict(independent, req(), VAL.publicKey)).toMatchObject({ ok: true, verdict: "valid" });
    expect(verifyVerdict(independent, req(), OTHER.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-signature-invalid" });
    expect(verifyVerdict(independent, req(), "not-a-key")).toMatchObject({ ok: false, code: "refstd-oracle-key-invalid" });
    expect(verifyVerdict(receipt(), req(), VAL.publicKey)).toMatchObject({ ok: true, verdict: "valid" });
    expect(independent).toBe(receipt());
  });
});

describe("oracle port: closed results", () => {
  it("gives a refusal when the port throws", () => {
    const broken = { check: () => { throw new Error("validator down"); } };
    expect(oracleCheck(broken, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-unavailable" });
  });
  it("refuses a missing port", () => {
    expect(oracleCheck(null, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-unavailable" });
  });
  it("refuses a malformed request before the port is called", () => {
    let calls = 0;
    const spy = { check: () => { calls += 1; return { verdict: "valid", receipt: receipt() }; } };
    expect(oracleCheck(spy, req({ pin: "abc" }), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(oracleCheck(spy, req({ family: "" }), VAL.publicKey).ok).toBe(false);
    expect(oracleCheck(spy, req({ candidate: 7 as never }), VAL.publicKey).ok).toBe(false);
    expect(calls).toBe(0);
  });
  it("signs one request to one receipt", () => {
    const fake = port(RULES);
    const raw1 = fake.check(req());
    const raw2 = fake.check(req());
    expect(raw1).toEqual(raw2);
    expect(raw1).not.toBe(raw2);
    const first = bytes(oracleCheck(fake, req(), VAL.publicKey));
    const second = bytes(oracleCheck(fake, req(), VAL.publicKey));
    expect(first).toBe(second);
    expect(first.startsWith("{")).toBe(true);
  });
});
