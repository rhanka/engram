import { createHash, type KeyObject } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import { edTrustRoot, exactKeys, IDENT, isB64, isHex64, isRecord, parseSigned, refuse, signMessage, verifyMessage, type Refusal } from "./signed.js";

export const ORACLE_VERDICT_FORMAT = "engram.refstd-oracle-verdict/1";
const BODY_KEYS = ["format", "family", "pin", "candidate_digest", "validator", "verdict"] as const;
const wellFormed = (s: unknown): s is string => typeof s === "string" && !/(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s);
const malformed = (reason: string): Refusal => refuse("refstd-oracle-malformed", reason);
export type Verdict = "valid" | "invalid";
export type Consumer = "corpus" | "mutations";
export interface OracleRequest { family: string; candidate: string; pin: string }
export interface OraclePort { check(request: OracleRequest): unknown }
export interface VerdictBody { format: string; family: string; pin: string; candidate_digest: string; validator: string; verdict: Verdict }
export type SignedVerdict = VerdictBody & { signature: string };
export type VerdictOutcome = { ok: true; verdict: Verdict; receipt: SignedVerdict } | Refusal;
export interface FakeRule { candidate: string; verdict: Verdict }
export interface FakeConfig { validator: string; privateKey: KeyObject | string; rules: readonly FakeRule[]; unavailable?: readonly string[] }
export const REQUIRED_VERDICT: Readonly<Record<Consumer, Verdict>> = Object.freeze({ corpus: "valid", mutations: "invalid" });
export const digestOf = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
export const isVerdict = (v: unknown): v is Verdict => v === "valid" || v === "invalid";
const VERIFIED = new WeakMap<object, { verdict: Verdict; receipt: SignedVerdict }>();

function mintOutcome(verdict: Verdict, receipt: SignedVerdict): VerdictOutcome {
  const out: VerdictOutcome = Object.freeze({ ok: true as const, verdict, receipt: Object.freeze({ ...receipt }) });
  VERIFIED.set(out, { verdict, receipt: { ...receipt } });
  return out;
}
function readRefusal(v: unknown): Refusal | null {
  if (!isRecord(v) || !exactKeys(v, ["ok", "code", "reason"])) return null;
  const { ok, code, reason } = v;
  return ok === false && typeof code === "string" && IDENT.test(code) && typeof reason === "string" && reason.length > 0 ? refuse(code, reason) : null;
}
function denseArray(v: unknown): unknown[] | null {
  if (!Array.isArray(v) || !Number.isSafeInteger(v.length) || v.length < 0 || Object.getOwnPropertySymbols(v).length !== 0 || Object.getOwnPropertyNames(v).length !== v.length + 1) return null;
  const out: unknown[] = [];
  for (let i = 0; i < v.length; i += 1) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d?.enumerable) return null;
    out.push("get" in d ? d.get?.call(v) : d.value);
  }
  return out;
}
function requestOf(v: unknown): OracleRequest | Refusal {
  try {
    if (!isRecord(v) || !exactKeys(v, ["family", "candidate", "pin"])) return malformed("oracle request is not the closed set");
    const { family, candidate, pin } = v;
    if (typeof family !== "string" || !IDENT.test(family)) return malformed("oracle request family is malformed");
    if (!wellFormed(candidate)) return malformed("oracle request candidate is not valid UTF-8");
    return isHex64(pin) ? { family, candidate, pin } : malformed("oracle request pin is not sha256");
  } catch { return malformed("oracle request cannot be read"); }
}
function bodyCheck(v: unknown): { ok: true; value: VerdictBody } | Refusal {
  if (!isRecord(v) || !exactKeys(v, BODY_KEYS)) return malformed("verdict body is not the closed set");
  const { format, family, pin, candidate_digest, validator, verdict } = v;
  if (format !== ORACLE_VERDICT_FORMAT) return malformed("verdict format is not " + ORACLE_VERDICT_FORMAT);
  if (typeof family !== "string" || !IDENT.test(family) || typeof validator !== "string" || !IDENT.test(validator)) return malformed("verdict family or validator is malformed");
  if (!isHex64(pin) || !isHex64(candidate_digest)) return malformed("verdict digest is not sha256");
  return isVerdict(verdict) ? { ok: true, value: { format, family, pin, candidate_digest, validator, verdict } } : malformed("verdict is neither valid nor invalid");
}
export function signVerdict(body: unknown, key: KeyObject | string): { ok: true; value: SignedVerdict } | Refusal {
  try {
    const shaped = bodyCheck(body);
    if (!shaped.ok) return shaped;
    const s = signMessage(ORACLE_VERDICT_FORMAT, shaped.value, key);
    return s.ok ? { ok: true, value: { ...shaped.value, signature: s.signature } } : s;
  } catch { return malformed("verdict cannot be signed"); }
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
    return verifyMessage(ORACLE_VERDICT_FORMAT, v, key, signature) ? mintOutcome(v.verdict, { ...v, signature }) : refuse("refstd-oracle-signature-invalid", "signature does not verify");
  } catch { return malformed("verdict cannot be verified"); }
}
export function oracleCheck(port: unknown, request: unknown, publicKey: KeyObject | string): VerdictOutcome {
  try {
    const req = requestOf(request);
    if ("ok" in req) return req;
    let check: unknown;
    try { check = port !== null && (typeof port === "object" || typeof port === "function") ? (port as OraclePort).check : null; } catch { check = null; }
    if (typeof check !== "function") return refuse("refstd-oracle-unavailable", "no oracle port is wired");
    let claim: unknown;
    try { claim = check.call(port, { ...req }); } catch { return refuse("refstd-oracle-unavailable", "the oracle port answered by throwing"); }
    const refusal = readRefusal(claim);
    if (refusal !== null) return refusal;
    if (!isRecord(claim) || !exactKeys(claim, ["verdict", "receipt"])) return malformed("oracle claim is not the closed set of verdict and receipt");
    const { verdict, receipt } = claim;
    if (typeof receipt !== "string" || receipt === "" || !isVerdict(verdict)) return malformed("oracle claim carries no closed verdict and receipt");
    const verified = verifyVerdict(receipt, { ...req }, publicKey);
    if (!verified.ok) return verified;
    return verified.verdict === verdict ? verified : refuse("refstd-oracle-verdict-mismatch", "the claimed verdict contradicts its receipt");
  } catch { return malformed("oracle check failed"); }
}
export function keepCandidate(consumer: Consumer, outcome: VerdictOutcome): VerdictOutcome {
  try {
    if (typeof consumer !== "string" || !Object.hasOwn(REQUIRED_VERDICT, consumer)) return malformed("no candidate consumer is named");
    if (!isRecord(outcome)) return malformed("no verdict to decide on");
    const proven = VERIFIED.get(outcome);
    if (proven === undefined) return readRefusal(outcome) ?? malformed("the verdict is not a closed verified result");
    const required = REQUIRED_VERDICT[consumer as Consumer];
    return proven.verdict === required ? mintOutcome(proven.verdict, proven.receipt) : refuse("refstd-oracle-candidate-dropped", `${consumer} keeps only ${required} verdicts, and this candidate is ${proven.verdict}`);
  } catch { return malformed("verdict cannot be decided"); }
}
function parseFakeConfig(config: unknown) {
  try {
    if (!isRecord(config)) return null;
    const hasU = Object.hasOwn(config, "unavailable");
    if (!exactKeys(config, hasU ? ["validator", "privateKey", "rules", "unavailable"] : ["validator", "privateKey", "rules"])) return null;
    const { validator, privateKey, rules } = config;
    const unavailable = hasU ? config.unavailable : undefined;
    const rawRules = typeof validator === "string" && IDENT.test(validator) ? denseArray(rules) : null;
    if (rawRules === null) return null;
    const ruleMap = new Map<string, Verdict>();
    for (const r of rawRules) {
      if (!isRecord(r) || !exactKeys(r, ["candidate", "verdict"])) return null;
      const { candidate, verdict } = r;
      if (!wellFormed(candidate) || !isVerdict(verdict)) return null;
      if (!ruleMap.has(candidate)) ruleMap.set(candidate, verdict);
    }
    const rawU = hasU && unavailable !== undefined ? denseArray(unavailable) : [];
    return rawU === null || rawU.some((u) => !wellFormed(u)) ? null : { validator: validator as string, privateKey: privateKey as KeyObject | string, rules: ruleMap, unavailable: new Set(rawU as string[]) };
  } catch { return null; }
}
export function fakeOracle(config: FakeConfig): OraclePort {
  const snap = parseFakeConfig(config);
  return { check(request: OracleRequest): unknown { try {
    if (snap === null) return malformed("fake oracle config is malformed");
    const req = requestOf(request);
    if ("ok" in req) return req;
    if (snap.unavailable.has(req.candidate)) return refuse("refstd-oracle-unavailable", "the fake oracle is made unavailable for this candidate");
    const verdict = snap.rules.get(req.candidate);
    if (verdict === undefined) return refuse("refstd-oracle-no-verdict", "the oracle returns no verdict for this candidate");
    const signed = signVerdict({ format: ORACLE_VERDICT_FORMAT, family: req.family, pin: req.pin, candidate_digest: digestOf(req.candidate), validator: snap.validator, verdict }, snap.privateKey);
    return signed.ok ? { verdict: signed.value.verdict, receipt: canonicalizeJcs(signed.value) } : signed;
  } catch { return malformed("fake oracle cannot answer"); } } };
}
