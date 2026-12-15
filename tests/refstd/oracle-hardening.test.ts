import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { ORACLE_VERDICT_FORMAT, REQUIRED_VERDICT, digestOf, fakeOracle, keepCandidate, oracleCheck, signVerdict, verifyVerdict, type FakeRule, type OracleRequest, type Verdict, type VerdictBody } from "../../src/refstd/oracle.js";

const VAL = generateKeyPairSync("ed25519");
const PIN = digestOf("closure-a");
const OLD_PIN = digestOf("closure-b");
const FAMILY = "family-x";
const MSG = "<a>1</a>";
const MUTANT = "<a>2</a>";
const req = (over: Partial<OracleRequest> = {}): OracleRequest => ({ family: FAMILY, candidate: MSG, pin: PIN, ...over });
const body = (over: Partial<VerdictBody> = {}): VerdictBody => ({ format: ORACLE_VERDICT_FORMAT, family: FAMILY, pin: PIN, candidate_digest: digestOf(MSG), validator: "validator-a", verdict: "valid", ...over });
function signedBytes(over: Partial<VerdictBody> = {}): string {
  const s = signVerdict(body(over), VAL.privateKey);
  if (!s.ok) throw new Error("sign failed: " + s.code);
  return canonicalizeJcs(s.value);
}
const boom = () => { throw new Error("boom"); };
const revoked = (): unknown => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };
const fake = (rules: { candidate: string; verdict: Verdict }[] = [{ candidate: MSG, verdict: "valid" }, { candidate: MUTANT, verdict: "invalid" }]) =>
  fakeOracle({ validator: "validator-a", privateKey: VAL.privateKey, rules });

describe("B1: port cannot substitute request fields", () => {
  it("refuses candidate, family, and pin substitution mutated by the port", () => {
    const subCand = { check(r: OracleRequest) { r.candidate = MUTANT; return { verdict: "valid", receipt: signedBytes({ candidate_digest: digestOf(MUTANT) }) }; } };
    const subFam = { check(r: OracleRequest) { r.family = "family-y"; return { verdict: "valid", receipt: signedBytes({ family: "family-y" }) }; } };
    const subPin = { check(r: OracleRequest) { r.pin = OLD_PIN; return { verdict: "valid", receipt: signedBytes({ pin: OLD_PIN }) }; } };
    expect(oracleCheck(subCand, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-candidate-mismatch" });
    expect(oracleCheck(subFam, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-family-mismatch" });
    expect(oracleCheck(subPin, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-stale" });
  });
});

describe("B2: keepCandidate requires verified immutable outcomes", () => {
  it("refuses fabricated partial receipts, forged full receipts, and spread clones", () => {
    const partial = { ok: true, verdict: "valid", receipt: { format: ORACLE_VERDICT_FORMAT, verdict: "valid", signature: "" } };
    const forged = { ok: true, verdict: "valid", receipt: { ...body(), signature: "A".repeat(86) + "==" } };
    expect(keepCandidate("corpus", partial as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(keepCandidate("corpus", forged as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    const real = oracleCheck(fake(), req(), VAL.publicKey);
    expect(real.ok).toBe(true);
    if (real.ok) {
      expect(Object.isFrozen(real)).toBe(true);
      expect(Object.isFrozen(real.receipt)).toBe(true);
      expect(keepCandidate("corpus", { ...real } as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
      const kept = keepCandidate("corpus", real);
      expect(kept).toEqual(real);
      expect(kept).not.toBe(real);
    }
  });
});

describe("B3: refusals are validated once and reconstructed as plain copies", () => {
  it("defeats stateful ok getters and rejects malformed refusals", () => {
    const stateful = () => {
      let n = 0;
      return { get ok() { return n++ !== 0; }, code: "refstd-oracle-no-verdict", reason: "none" };
    };
    const fromPort = oracleCheck({ check: stateful }, req(), VAL.publicKey);
    expect(fromPort).toEqual({ ok: false, code: "refstd-oracle-no-verdict", reason: "none" });
    expect(fromPort.ok).toBe(false);
    expect(fromPort.ok).toBe(false);
    const rawRefusal = stateful();
    const fromKeep = keepCandidate("corpus", rawRefusal as never);
    expect(fromKeep).toEqual({ ok: false, code: "refstd-oracle-no-verdict", reason: "none" });
    expect(fromKeep).not.toBe(rawRefusal);
    expect(fromKeep.ok).toBe(false);
    expect(fromKeep.ok).toBe(false);
    for (const bad of [{ ok: false }, { ok: false, code: "", reason: "x" }, { ok: false, code: 7, reason: "x" }, { ok: false, code: "refstd-oracle-no-verdict", reason: "x", extra: 1 }]) {
      expect(oracleCheck({ check: () => bad }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
      expect(keepCandidate("corpus", bad as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    }
  });
});

describe("M1: never-throw and hostile-input hygiene", () => {
  it("never throws on throwing getters across every public boundary", () => {
    const badReq = { ...req(), get candidate(): string { return boom(); } };
    const badPort = { get check() { return boom(); } };
    const badClaim = { check: () => ({ get verdict() { return boom(); }, receipt: signedBytes() }) };
    const badOutcome = { get ok() { return boom(); } };
    const badBody = { ...body(), get format(): string { return boom(); } };
    const badCfg = { validator: "validator-a", privateKey: VAL.privateKey, get rules() { return boom(); } };
    expect(oracleCheck(fake(), badReq, VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(oracleCheck(badPort, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-unavailable" });
    expect(oracleCheck(badClaim, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(keepCandidate("corpus", badOutcome as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(signVerdict(badBody, VAL.privateKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(fakeOracle(badCfg as never).check(req())).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(fake().check(badReq)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
  it("never throws on revoked proxies or hostile consumers", () => {
    const okOut = oracleCheck(fake(), req(), VAL.publicKey);
    expect(oracleCheck(revoked(), req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-unavailable" });
    expect(oracleCheck(fake(), revoked(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(oracleCheck({ check: () => revoked() }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(verifyVerdict(signedBytes(), revoked(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(signVerdict(revoked(), VAL.privateKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(keepCandidate("corpus", revoked() as never)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(fakeOracle(revoked() as never).check(req())).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(keepCandidate(Symbol("x") as never, okOut)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(keepCandidate({ toString: boom } as never, okOut)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
  it("reads each field once and rejects non-enumerable/symbol extras", () => {
    let reads = 0;
    const shiftyReq = Object.defineProperty({ family: FAMILY, pin: PIN }, "candidate", { enumerable: true, get: () => (reads++ === 0 ? MSG : MUTANT) });
    expect(oracleCheck(fake(), shiftyReq, VAL.publicKey)).toMatchObject({ ok: true, verdict: "valid" });
    expect(reads).toBe(1);
    const hiddenReq = Object.defineProperty(req(), "trace", { value: 1, enumerable: false });
    const symBody = Object.assign(body(), { [Symbol("s")]: 1 });
    expect(oracleCheck(fake(), hiddenReq, VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(signVerdict(symBody, VAL.privateKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
  it("r3_ keeps the construction-time rules when the caller mutates them", () => {
    const rules: FakeRule[] = [{ candidate: MSG, verdict: "valid" }];
    const f = fakeOracle({ validator: "validator-a", privateKey: VAL.privateKey, rules });
    rules[0]!.verdict = "invalid"; rules.push({ candidate: MUTANT, verdict: "invalid" });
    expect(oracleCheck(f, req(), VAL.publicKey)).toMatchObject({ ok: true, verdict: "valid" });
    expect(oracleCheck(f, req({ candidate: MUTANT }), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-no-verdict" });
  });
});

describe("M2, M3, M4: frozen table, well-formed Unicode, and closure discriminators", () => {
  it("M2: freezes REQUIRED_VERDICT so admission cannot be reversed", () => {
    expect(Object.isFrozen(REQUIRED_VERDICT)).toBe(true);
    expect(() => { (REQUIRED_VERDICT as Record<string, string>).corpus = "invalid"; }).toThrow(TypeError);
    expect(REQUIRED_VERDICT.corpus).toBe("valid");
    const inv = oracleCheck(fake(), req({ candidate: MUTANT }), VAL.publicKey);
    expect(keepCandidate("corpus", inv)).toMatchObject({ ok: false, code: "refstd-oracle-candidate-dropped" });
  });
  it("M3: refuses unpaired surrogates while accepting valid surrogate pairs", () => {
    const fffdReceipt = signedBytes({ candidate_digest: digestOf("\uFFFD") });
    expect(verifyVerdict(fffdReceipt, req({ candidate: "\uD800" }), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    for (const bad of ["\uD800", "\uDC00", "a\uD800b", "\uDC00\uD800"]) {
      expect(oracleCheck(fake(), req({ candidate: bad }), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
      expect(fake().check(req({ candidate: bad }))).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    }
    const emoji = "\uD83D\uDE00";
    expect(oracleCheck(fake([{ candidate: emoji, verdict: "valid" }]), req({ candidate: emoji }), VAL.publicKey)).toMatchObject({ ok: true, verdict: "valid" });
  });
  it("M4: refuses unknown verdict literals and extra claim fields", () => {
    expect(signVerdict(body({ verdict: "maybe" as never }), VAL.privateKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    const u = `{"candidate_digest":"${digestOf(MSG)}","family":"${FAMILY}","format":"${ORACLE_VERDICT_FORMAT}","pin":"${PIN}","validator":"validator-a","verdict":"maybe"}`;
    const s = sign(null, Buffer.from(`${ORACLE_VERDICT_FORMAT}\n${u}`, "utf8"), VAL.privateKey).toString("base64");
    const badVerdictBytes = `{"candidate_digest":"${digestOf(MSG)}","family":"${FAMILY}","format":"${ORACLE_VERDICT_FORMAT}","pin":"${PIN}","signature":"${s}","validator":"validator-a","verdict":"maybe"}`;
    expect(verifyVerdict(badVerdictBytes, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(oracleCheck({ check: () => ({ verdict: "maybe", receipt: signedBytes() }) }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    expect(oracleCheck({ check: () => ({ verdict: "valid", receipt: signedBytes(), extra: 1 }) }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    const hiddenClaim = Object.defineProperty({ verdict: "valid", receipt: signedBytes() }, "x", { value: 1, enumerable: false });
    expect(oracleCheck({ check: () => hiddenClaim }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
    const symClaim = Object.assign({ verdict: "valid", receipt: signedBytes() }, { [Symbol("x")]: 1 });
    expect(oracleCheck({ check: () => symClaim }, req(), VAL.publicKey)).toMatchObject({ ok: false, code: "refstd-oracle-malformed" });
  });
});
