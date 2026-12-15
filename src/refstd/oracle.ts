import { createHash, type KeyObject } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import { edTrustRoot, exactKeys, IDENT, isB64, isHex64, isRecord, parseSigned, refuse, signMessage, verifyMessage, type Refusal } from "./signed.js";

export const ORACLE_VERDICT_FORMAT = "engram.refstd-oracle-verdict/1";
const BODY_KEYS = ["format", "family", "pin", "candidate_digest", "validator", "verdict"] as const;
const REQUEST_KEYS = ["family", "candidate", "pin"] as const;
const CLAIM_KEYS = ["verdict", "receipt"] as const;
const malformed = (reason: string): Refusal => refuse("refstd-oracle-malformed", reason);
export type Verdict = "valid" | "invalid";
export type Consumer = "corpus" | "mutations";
export interface OracleRequest { family: string; candidate: string; pin: string }
export interface OraclePort { check(request: OracleRequest): unknown }
export interface VerdictBody { format: string; family: string; pin: string; candidate_digest: string; validator: string; verdict: Verdict }
export type SignedVerdict = VerdictBody & { signature: string };
export type VerdictOutcome = { ok: true; verdict: Verdict; receipt: SignedVerdict } | Refusal;
/** The port's verdict each consumer keeps; anything else is dropped and reported. */
export const REQUIRED_VERDICT: Record<Consumer, Verdict> = { corpus: "valid", mutations: "invalid" };
export const digestOf = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
export const isVerdict = (v: unknown): v is Verdict => v === "valid" || v === "invalid";

function requestOf(v: unknown): OracleRequest | Refusal {
  if (!isRecord(v) || !exactKeys(v, REQUEST_KEYS)) return malformed("oracle request is not the closed set");
  const { family, candidate, pin } = v;
  if (typeof family !== "string" || !IDENT.test(family)) return malformed("oracle request family is malformed");
  if (typeof candidate !== "string") return malformed("oracle request candidate is not bytes");
  if (!isHex64(pin)) return malformed("oracle request pin is not sha256");
  return { family, candidate, pin };
}
function bodyCheck(v: Record<string, unknown>): { ok: true; value: VerdictBody } | Refusal {
  if (!exactKeys(v, BODY_KEYS)) return malformed("verdict body is not the closed set");
  const { format, family, pin, candidate_digest, validator, verdict } = v;
  if (format !== ORACLE_VERDICT_FORMAT) return malformed("verdict format is not " + ORACLE_VERDICT_FORMAT);
  if (typeof family !== "string" || !IDENT.test(family)) return malformed("verdict family is malformed");
  if (typeof validator !== "string" || !IDENT.test(validator)) return malformed("verdict validator is malformed");
  if (!isHex64(pin) || !isHex64(candidate_digest)) return malformed("verdict digest is not sha256");
  if (!isVerdict(verdict)) return malformed("verdict is neither valid nor invalid");
  return { ok: true, value: { format, family, pin, candidate_digest, validator, verdict } };
}
export function signVerdict(body: unknown, key: KeyObject | string): { ok: true; value: SignedVerdict } | Refusal {
  if (!isRecord(body)) return malformed("verdict body is not an object");
  const shaped = bodyCheck(body);
  if (!shaped.ok) return shaped;
  const s = signMessage(ORACLE_VERDICT_FORMAT, shaped.value, key);
  if (!s.ok) return s;
  return { ok: true, value: { ...shaped.value, signature: s.signature } };
}
export function verifyVerdict(bytes: unknown, request: unknown, publicKey: KeyObject | string): VerdictOutcome {
  try {
    const req = requestOf(request);
    if ("ok" in req) return req;
    if (typeof bytes !== "string") return malformed("verdict receipt is not bytes");
    const parsed = parseSigned(bytes);
    if (!parsed.ok) return parsed;
    if (!exactKeys(parsed.value, [...BODY_KEYS, "signature"])) return malformed("verdict record is not the closed set");
    const { signature, ...unsigned } = parsed.value;
    if (!isB64(signature, 64)) return malformed("verdict signature is not base64 Ed25519");
    const shaped = bodyCheck(unsigned);
    if (!shaped.ok) return shaped;
    const v = shaped.value;
    if (v.family !== req.family) return refuse("refstd-oracle-family-mismatch", `receipt names family ${v.family}, request ${req.family}`);
    if (v.candidate_digest !== digestOf(req.candidate)) return refuse("refstd-oracle-candidate-mismatch", "receipt names another candidate");
    if (v.pin !== req.pin) return refuse("refstd-oracle-stale", "receipt names a pin other than the one recomputed now");
    const key = edTrustRoot(publicKey);
    if (key === null) return refuse("refstd-oracle-key-invalid", "the validator key is not an Ed25519 public key");
    if (!verifyMessage(ORACLE_VERDICT_FORMAT, v, key, signature)) return refuse("refstd-oracle-signature-invalid", "signature does not verify");
    return { ok: true, verdict: v.verdict, receipt: { ...v, signature } };
  } catch { return malformed("verdict cannot be verified"); }
}
export function oracleCheck(port: unknown, request: unknown, publicKey: KeyObject | string): VerdictOutcome {
  const req = requestOf(request);
  if ("ok" in req) return req;
  const check = (port as OraclePort | null | undefined)?.check as OraclePort["check"] | undefined;
  if (typeof check !== "function") return refuse("refstd-oracle-unavailable", "no oracle port is wired");
  let claim: unknown;
  try { claim = check.call(port, req); } catch { return refuse("refstd-oracle-unavailable", "the oracle port answered by throwing"); }
  if (isRecord(claim) && claim.ok === false) return exactKeys(claim, ["ok", "code", "reason"]) && typeof claim.code === "string" && typeof claim.reason === "string" ? (claim as unknown as Refusal) : malformed("the oracle port gave no closed refusal");
  if (!isRecord(claim) || !exactKeys(claim, CLAIM_KEYS)) return malformed("oracle claim is not the closed set of verdict and receipt");
  const { verdict, receipt } = claim;
  if (typeof receipt !== "string" || receipt === "") return malformed("oracle claim carries no verdict receipt");
  if (!isVerdict(verdict)) return malformed("oracle claim is neither valid nor invalid");
  const verified = verifyVerdict(receipt, req, publicKey);
  if (!verified.ok) return verified;
  if (verified.verdict !== verdict) return refuse("refstd-oracle-verdict-mismatch", "the claimed verdict contradicts its receipt");
  return verified;
}
export function keepCandidate(consumer: Consumer, outcome: VerdictOutcome): VerdictOutcome {
  if (typeof consumer !== "string" || !Object.hasOwn(REQUIRED_VERDICT, consumer)) return malformed("no candidate consumer is named: " + String(consumer));
  if (!isRecord(outcome)) return malformed("no verdict to decide on");
  if (outcome.ok !== true) return outcome.ok === false ? (outcome as Refusal) : malformed("the verdict is not a closed result");
  if (!isVerdict(outcome.verdict) || !isRecord(outcome.receipt)) return malformed("the verdict is not a closed result");
  const receipt = outcome.receipt;
  if (receipt.format !== ORACLE_VERDICT_FORMAT || receipt.verdict !== outcome.verdict || typeof receipt.signature !== "string") return malformed("the verdict does not carry its own receipt");
  const required = REQUIRED_VERDICT[consumer as Consumer];
  if (outcome.verdict !== required) return refuse("refstd-oracle-candidate-dropped", `${consumer} keeps only ${required} verdicts, and this candidate is ${outcome.verdict}`);
  return { ok: true, verdict: outcome.verdict, receipt: outcome.receipt as unknown as SignedVerdict };
}
export interface FakeRule { candidate: string; verdict: Verdict }
export interface FakeConfig { validator: string; privateKey: KeyObject | string; rules: readonly FakeRule[]; unavailable?: readonly string[] }
/** A deterministic in-process stand-in for the external validator. It answers by rule, never by guess. */
export function fakeOracle(config: FakeConfig): OraclePort {
  return {
    check(request: OracleRequest): unknown {
      const { validator, privateKey, rules, unavailable } = config ?? ({} as FakeConfig);
      if (typeof validator !== "string" || !IDENT.test(validator) || !Array.isArray(rules)) return malformed("fake oracle config is malformed");
      if (Array.isArray(unavailable) && unavailable.includes(request.candidate)) return refuse("refstd-oracle-unavailable", "the fake oracle is made unavailable for this candidate");
      const rule = rules.find((r) => isRecord(r) && r.candidate === request.candidate);
      if (rule === undefined || !isVerdict(rule.verdict)) return refuse("refstd-oracle-no-verdict", "the oracle returns no verdict for this candidate");
      const signed = signVerdict({ format: ORACLE_VERDICT_FORMAT, family: request.family, pin: request.pin, candidate_digest: digestOf(request.candidate), validator, verdict: rule.verdict }, privateKey);
      return signed.ok ? { verdict: signed.value.verdict, receipt: canonicalizeJcs(signed.value) } : signed;
    },
  };
}
