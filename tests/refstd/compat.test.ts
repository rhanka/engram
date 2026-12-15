import { createHash, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { buildClaim, CLAIM_ROLES, checkClaim, type CompatClaim } from "../../src/refstd/compat.js";
import { carriedAnnexFault, evidenceBindFault, identityFault } from "../../src/refstd/compat-bind.js";
import type { MappingRow } from "../../src/refstd/mapping-types.js";
import { fakeOracle } from "../../src/refstd/oracle.js";
import { recordDigest, type DeclarationRecord } from "../../src/refstd/record.js";
import { BINDINGS, requiredRoles, sign, signRatification, type ReceiptKind, type UnsignedReceipt } from "../../src/refstd/receipt.js";

const dg = (s: string): string => createHash("sha256").update(s).digest("hex");
const NS = "urn:example:std-a";
const P1 = `T{${NS}}Doc`;
const P2 = `T{${NS}}Doc/1/1`;
const P3 = `T{${NS}}Doc/1/2`;
const RECORDS: DeclarationRecord[] = [
  { kind: "type", path: P1, content: "element-only", datatype: "" },
  { kind: "element", path: P2, name: `{${NS}}id`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
  { kind: "element", path: P3, name: `{${NS}}note`, min: 0, max: 1, type: "string", nillable: false, default: null, fixed: null },
];
const row = (path: string, id: string): MappingRow => ({ id, org_ref: "core:doc", reference_ref: path, reference_standard: "std-a", reference_version: "1", match: "same", basis: "expert", note: "" });
const ROLES = ["bridge", "code-lists", "codec-tables", "core", "corpus", "mutations", "registry", "reviews", "schema-closure"];
const recordPin = recordDigest(RECORDS);
if (!recordPin.ok) throw new Error("record pin refused");
const PINS: Record<string, string> = { ...Object.fromEntries(ROLES.map((r) => [r, dg("pin-" + r)])), "schema-closure": recordPin.value, bridge: dg(canonicalizeJcs({ standard: "std-a", release: "1", rows: [row(P1, "b-1"), row(P2, "b-2")] })) };
const PIN = PINS["schema-closure"]!;
const ANNEX = dg(P3);
const VER = { name: "verifier-a", version: "1.2.3", package_digest: dg("pkg-a"), configuration_digest: dg("cfg-a") };
const owner = generateKeyPairSync("ed25519");
const issuer = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const validator = generateKeyPairSync("ed25519");
const ISSUER_PUB = issuer.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const KINDS = Object.keys(BINDINGS) as ReceiptKind[];
const ISSUERS_CSV = ["issuer,key,kinds", `issuer-a,${ISSUER_PUB},${KINDS.join(";")}`].join("\n") + "\n";
const VERIFIERS_CSV = ["kind,name,version,package_digest,configuration_digest", ...KINDS.map((k) => `${k},${VER.name},${VER.version},${VER.package_digest},${VER.configuration_digest}`)].join("\n") + "\n";
function ratify(list: "issuers" | "verifiers", text: string): string {
  const r = signRatification(list, dg(text), owner.privateKey);
  if (!r.ok) throw new Error("ratification refused");
  return canonicalizeJcs(r.value);
}
const RATS = [ratify("issuers", ISSUERS_CSV), ratify("verifiers", VERIFIERS_CSV)];
function reviewBytes(key: typeof issuer.privateKey): string {
  const body: UnsignedReceipt = { format: "engram.refstd-receipt/1", kind: "G2", issuer: "issuer-a", verifier: { ...VER }, inputs: requiredRoles("G2").map((role) => ({ role, digest: PINS[role]! })), result: { verdict: "pass", counts: { carried: 1 } }, annex_digest: ANNEX };
  const s = sign(body, key);
  if (!s.ok) throw new Error("review refused");
  return canonicalizeJcs(s.value);
}
const REVIEW = reviewBytes(issuer.privateKey);
const MSG = "<a>1</a>";
const MUT = "<a>2</a>";
const SUB = "<a>9</a>";
const fake = fakeOracle({ validator: "validator-a", privateKey: validator.privateKey, rules: [{ candidate: MSG, verdict: "valid" }, { candidate: MUT, verdict: "invalid" }, { candidate: SUB, verdict: "valid" }] });
function oracleReceipt(xml: string): string {
  const claim = fake.check({ family: "family-x", candidate: xml, pin: PIN }) as { receipt: string };
  return claim.receipt;
}
PINS["corpus"] = dg(canonicalizeJcs({ bound: 2, criteria: 3, corpus: [{ xml: MSG, receipt: oracleReceipt(MSG) }] }));
PINS["mutations"] = dg(canonicalizeJcs([{ xml: MUT, receipt: oracleReceipt(MUT) }]));
function evidence(over: Record<string, unknown> = {}) {
  return { current: { ...PINS }, records: RECORDS, bridgeRows: [row(P1, "b-1"), row(P2, "b-2")], carried: [{ path: P3, review: REVIEW, annexDigest: ANNEX }], corpus: [{ xml: MSG, receipt: oracleReceipt(MSG) }], mutations: [{ xml: MUT, receipt: oracleReceipt(MUT) }], wording: [] as string[], bound: 2, criteria: 3, ...over };
}
const TRUST = { issuersCsv: ISSUERS_CSV, verifiersCsv: VERIFIERS_CSV, ratifications: RATS, ownerPublicKey: owner.publicKey, oracleFamily: "family-x", oraclePublicKey: validator.publicKey };
function freshClaim(): CompatClaim {
  const built = buildClaim({ format: "engram.refstd-compat/1", standard: "std-a", release: "1", scope: "family-x", pins: { ...PINS } });
  if (!built.ok) throw new Error("claim refused: " + built.code);
  return built.value;
}
const check = (over: Record<string, unknown> = {}) => checkClaim(freshClaim(), evidence(over), TRUST);

describe("compat claim: build and check", () => {
  it("builds a claim and checks a fresh disposition, corpus and mutations", () => {
    const out = check();
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.declarations).toBe("Declarations: 3 of 3 recorded and disposed");
    expect(out.value.behaviour).toBe("behaviour: 1 of 1 corpus messages, 3 criteria, bound 2");
    expect([out.value.records, out.value.corpus, out.value.mutations]).toEqual([3, 1, 1]);
  });
  it("build refuses a pin set missing a role", () => {
    const pins = { ...PINS };
    delete pins["core"];
    expect(buildClaim({ format: "engram.refstd-compat/1", standard: "std-a", release: "1", scope: "family-x", pins })).toMatchObject({ ok: false, code: "refstd-compat-malformed" });
  });
});

describe("compat claim: RED refusals", () => {
  it("refuses an emitted message the oracle reads invalid", () => { expect(check({ corpus: [{ xml: MUT, receipt: oracleReceipt(MUT) }] })).toMatchObject({ ok: false, code: "refstd-compat-message-invalid" }); });
  it("refuses a corpus message with no validity receipt", () => { expect(check({ corpus: [{ xml: MSG, receipt: "" }] })).toMatchObject({ ok: false, code: "refstd-compat-no-receipt" }); });
  it("refuses a mutation the oracle accepts", () => { expect(check({ mutations: [{ xml: MSG, receipt: oracleReceipt(MSG) }] })).toMatchObject({ ok: false, code: "refstd-compat-mutation-accepted" }); });
  it("refuses a stale claim when a current digest left its pin", () => { const out = check({ current: { ...PINS, registry: dg("pin-other") } }); expect(out).toMatchObject({ ok: false, code: "refstd-compat-stale" }); if (!out.ok) expect(out.reason).toContain("registry"); });
  it("refuses percentages and lossless-for-every wording", () => { expect(check({ wording: ["behaviour: 100% of messages"] })).toMatchObject({ ok: false, code: "refstd-compat-wording-refused" }); expect(check({ wording: ["lossless for every message"] })).toMatchObject({ ok: false, code: "refstd-compat-wording-refused" }); });
  it("refuses a record disposed twice", () => { expect(check({ bridgeRows: [row(P1, "b-1"), row(P1, "b-2"), row(P2, "b-3")] })).toMatchObject({ ok: false, code: "refstd-compat-record-twice" }); });
  it("refuses a carried record with no review receipt", () => { expect(check({ carried: [{ path: P3, review: "", annexDigest: ANNEX }] })).toMatchObject({ ok: false, code: "refstd-compat-carried-unreviewed" }); });
  it("refuses a carried record whose review does not verify", () => { expect(check({ carried: [{ path: P3, review: reviewBytes(other.privateKey), annexDigest: ANNEX }] })).toMatchObject({ ok: false, code: "refstd-compat-carried-unreviewed" }); });
  it("refuses a record disposed nowhere", () => { expect(check({ bridgeRows: [row(P1, "b-1")], carried: [] })).toMatchObject({ ok: false, code: "refstd-compat-record-undisposed" }); });
  it("returns a closed refusal on hostile evidence", () => { const ev = evidence(); Object.defineProperty(ev, "wording", { enumerable: true, get: () => { throw new Error("hostile"); } }); expect(checkClaim(freshClaim(), ev, TRUST)).toMatchObject({ ok: false, code: "refstd-compat-malformed" }); });
});

describe("compat claim: r1 review witnesses", () => {
  it("r1_ refuses empty corpus and mutations under unchanged pins, and a substituted valid corpus message", () => {
    expect(check({ corpus: [], mutations: [] })).toMatchObject({ ok: false, code: "refstd-compat-stale" });
    expect(check({ corpus: [{ xml: SUB, receipt: oracleReceipt(SUB) }] })).toMatchObject({ ok: false, code: "refstd-compat-stale" });
  });
  it("r1_ refuses one carried-count review reused for two carried records", () => {
    expect(check({ bridgeRows: [row(P1, "b-1")], carried: [P2, P3].map((path) => ({ path, review: REVIEW, annexDigest: ANNEX })) })).toMatchObject({ ok: false, code: "refstd-compat-carried-unreviewed" });
  });
  it("r1_ refuses a claim identity disconnected from the verified profile", () => {
    expect(checkClaim({ ...freshClaim(), standard: "std-b", release: "2", scope: "family-y" }, evidence(), TRUST)).toMatchObject({ ok: false, code: "refstd-compat-identity-mismatch" });
    expect(checkClaim({ ...freshClaim(), standard: "std-b" }, evidence(), TRUST)).toMatchObject({ ok: false, code: "refstd-compat-identity-mismatch" });
  });
  it("r1_ CLAIM_ROLES cannot lose the schema-closure role at runtime", () => {
    let popped: string | undefined;
    try { popped = (CLAIM_ROLES as unknown as string[]).pop(); } catch { popped = undefined; }
    const intact = CLAIM_ROLES.length === 9 && (CLAIM_ROLES as readonly string[]).includes("schema-closure");
    if (popped !== undefined) (CLAIM_ROLES as unknown as string[]).push(popped);
    expect(intact).toBe(true);
    const pins = { ...PINS };
    delete pins["schema-closure"];
    expect(buildClaim({ format: "engram.refstd-compat/1", standard: "std-a", release: "1", scope: "family-x", pins })).toMatchObject({ ok: false, code: "refstd-compat-malformed" });
  });
  it("r1_ refuses the textual percentage wording", () => {
    expect(check({ wording: ["100 percent of messages"] })).toMatchObject({ ok: false, code: "refstd-compat-wording-refused" });
  });
});

describe("compat claim: r2 review witnesses", () => {
  it("r2_ binds criteria and bound to verified corpus evidence", () => { expect(check({ criteria: 999, bound: 999 })).toMatchObject({ ok: false, code: "refstd-compat-stale" }); expect(check({ criteria: 999 })).toMatchObject({ ok: false, code: "refstd-compat-stale" }); expect(check({ bound: 999 })).toMatchObject({ ok: false, code: "refstd-compat-stale" }); });
  it("r2_ refuses arbitrary standard and release with an empty bridge and all records legitimately carried", () => {
    const annex3 = dg([P1, P2, P3].sort().join("\n")); const pins3 = { ...PINS, bridge: dg(canonicalizeJcs({ standard: "std-a", release: "1", rows: [] })) }; const body3: UnsignedReceipt = { format: "engram.refstd-receipt/1", kind: "G2", issuer: "issuer-a", verifier: { ...VER }, inputs: requiredRoles("G2").map((role) => ({ role, digest: pins3[role]! })), result: { verdict: "pass", counts: { carried: 3 } }, annex_digest: annex3 };
    const signed3 = sign(body3, issuer.privateKey); if (!signed3.ok) throw new Error("review3 refused"); const review3 = canonicalizeJcs(signed3.value); const ev3 = evidence({ current: pins3, bridgeRows: [], carried: RECORDS.map((r) => ({ path: r.path, review: review3, annexDigest: annex3 })) });
    const claim3 = (standard: string, release: string) => buildClaim({ format: "engram.refstd-compat/1", standard, release, scope: "family-x", pins: pins3 }); const legit = claim3("std-a", "1"); if (!legit.ok) throw new Error("claim3 refused"); expect(checkClaim(legit.value, ev3, TRUST)).toMatchObject({ ok: true });
    const forged = claim3("std-b", "2"); if (!forged.ok) throw new Error("forged claim3 refused"); expect(checkClaim(forged.value, ev3, TRUST)).toMatchObject({ ok: false, code: "refstd-compat-identity-mismatch" });
  });
  it("r2_ guards every compat-bind export against hostile null input", () => {
    const entry = { path: P3, review: REVIEW, annexDigest: ANNEX }; expect(() => carriedAnnexFault(null as never, entry)).not.toThrow();
    expect(carriedAnnexFault(null as never, entry)).toMatchObject({ ok: false }); expect(identityFault(null as never, null as never, null as never)).toMatchObject({ ok: false }); expect(identityFault({ standard: "std-b", release: "2", scope: "family-x" }, [], "family-x")).toMatchObject({ ok: false, code: "refstd-compat-identity-mismatch" }); expect(evidenceBindFault(null as never, null as never)).toMatchObject({ ok: false }); expect(evidenceBindFault(PINS, { ...evidence(), standard: "std-a", release: "1" })).toBeNull();
  });
  it("r2_ allows percentile wording that makes no percentage claim", () => { expect(check({ wording: ["95th percentile latency"] })).toMatchObject({ ok: true }); expect(check({ wording: ["100 percentage of messages"] })).toMatchObject({ ok: false, code: "refstd-compat-wording-refused" }); expect(check({ wording: ["100 per cent of messages"] })).toMatchObject({ ok: false, code: "refstd-compat-wording-refused" }); });
});
