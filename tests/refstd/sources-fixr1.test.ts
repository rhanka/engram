import { describe, expect, it } from "vitest";
import { permissionOf, type SourceRecord } from "../../src/refstd/sources.js";

const SHA_A = "a".repeat(64);
const TERMS_1 = "1".repeat(64);
const TERMS_2 = "2".repeat(64);
const LICENCES = new Set(["lic-open-1"]);

function makeSource(overrides: Record<string, unknown> = {}): SourceRecord {
  return {
    locator: "https://example.invalid/std-a/schema.xsd",
    sha256: SHA_A,
    access: "anonymous",
    termsDigest: TERMS_1,
    hold: "tenant",
    holdDecider: "owner-1",
    process: "tenant",
    processDecider: "owner-1",
    publish: "no",
    ...overrides,
  } as SourceRecord;
}

describe("N1 fix r1 regressions: permissionOf", () => {
  it("regression BLOCKING: publish=yes fails closed without explicit allowlist membership", () => {
    const row = makeSource({ publish: "yes", publishDecider: "owner-1", licence: "lic-open-1" });
    expect(permissionOf(row)).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    expect(permissionOf(row, { allowlistedLicences: new Set<string>() })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    expect(permissionOf(row, { allowlistedLicences: [] })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    expect(permissionOf(row, { allowlistedLicences: LICENCES })).toMatchObject({ status: "ok", open: true });
  });

  it("regression MAJOR terms: only digest-bound renewed decisions keep grants after a terms change", () => {
    const prior = makeSource({ termsDigest: TERMS_1, licence: "lic-open-1" });
    const renewed = makeSource({ termsDigest: TERMS_2, decisionTermsDigest: TERMS_2, termsDecider: "owner-2", licence: "lic-open-1" });
    expect(permissionOf(renewed, { previous: prior })).toMatchObject({ status: "ok", pending: false });
    expect(permissionOf(renewed, { previous: prior, currentTermsDigest: TERMS_2 })).toMatchObject({ status: "ok", pending: false });
    const stale = makeSource({ termsDigest: TERMS_2, decisionTermsDigest: TERMS_1, termsDecider: "owner-2", licence: "lic-open-1" });
    expect(permissionOf(stale, { previous: prior })).toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });
    const noDecider = makeSource({ termsDigest: TERMS_2, decisionTermsDigest: TERMS_2, licence: "lic-open-1" });
    expect(permissionOf(noDecider, { previous: prior })).toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });
    const malformed = makeSource({ termsDigest: TERMS_2, decisionTermsDigest: "not-a-digest", termsDecider: "owner-2" });
    expect(permissionOf(malformed, { previous: prior })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "decisionTermsDigest" });
    const licenceOnly = { hold: "nowhere", holdDecider: undefined, process: "no", processDecider: undefined, publish: "no", termsDigest: TERMS_2, decisionTermsDigest: TERMS_2, termsDecider: "owner-2", licence: "lic-open-1" };
    expect(permissionOf(makeSource(licenceOnly), { previous: prior })).toMatchObject({ status: "ok", pending: true, open: false });
    expect(permissionOf(makeSource({ ...licenceOnly, decisionTermsDigest: TERMS_1 }), { previous: prior })).toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });
    const renewedPublish = makeSource({ termsDigest: TERMS_2, decisionTermsDigest: TERMS_2, termsDecider: "owner-2", publish: "yes", publishDecider: "owner-2", licence: "lic-open-1" });
    expect(permissionOf(renewedPublish, { previous: prior, allowlistedLicences: LICENCES })).toMatchObject({ status: "ok" });
    expect(permissionOf(renewedPublish, { previous: prior })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
  });

  it("regression MAJOR closure: inherited status/settings never validate; symbol, hidden and accessor extras refuse", () => {
    const inheritedOk = Object.assign(Object.create({ status: "ok" }), makeSource({ publish: "yes", publishDecider: "owner-1", licence: "lic-open-1" }));
    const res = permissionOf(inheritedOk as SourceRecord);
    expect(res).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    expect(res).not.toBe(inheritedOk);
    expect(permissionOf(Object.create(makeSource()) as SourceRecord)).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "locator" });
    const symExtra = { ...makeSource(), [Symbol("extra")]: 1 };
    expect(permissionOf(symExtra as SourceRecord).status).toBe("refused");
    const hiddenExtra = makeSource(); Object.defineProperty(hiddenExtra, "hidden", { value: 1, enumerable: false });
    expect(permissionOf(hiddenExtra as SourceRecord)).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "hidden" });
    const hiddenField = { ...makeSource() }; Object.defineProperty(hiddenField, "sha256", { value: SHA_A, enumerable: false });
    expect(permissionOf(hiddenField as SourceRecord)).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "sha256" });
    const accessor = { ...makeSource() }; let calls = 0; Object.defineProperty(accessor, "sha256", { enumerable: true, get: () => { calls += 1; throw new Error("boom"); } });
    expect(() => permissionOf(accessor as SourceRecord)).not.toThrow();
    expect(permissionOf(accessor as SourceRecord)).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "sha256" });
    expect(calls).toBeLessThanOrEqual(1);
  });

  it("regression MAJOR never-throws: revoked proxies, throwing getters and malformed Sets refuse closed", () => {
    const revoked = Proxy.revocable({}, {}); revoked.revoke();
    expect(() => permissionOf(revoked.proxy as SourceRecord)).not.toThrow();
    expect(permissionOf(revoked.proxy as SourceRecord).status).toBe("refused");
    expect(permissionOf(makeSource(), { allowlistedLicences: Object.create(Set.prototype) as unknown as ReadonlySet<string> })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "allowlistedLicences" });
    expect(permissionOf(revoked.proxy as SourceRecord, { previous: makeSource() }).status).toBe("refused");
    expect(permissionOf(makeSource(), { previous: revoked.proxy as SourceRecord }).status).toBe("refused");
    const optsGetter: Record<string, unknown> = {}; Object.defineProperty(optsGetter, "allowlistedLicences", { enumerable: true, get: () => { throw new Error("boom"); } });
    expect(() => permissionOf(makeSource(), optsGetter as never)).not.toThrow();
    expect(permissionOf(makeSource(), optsGetter as never).status).toBe("refused");
    const throwingArray: unknown[] = []; Object.defineProperty(throwingArray, "0", { enumerable: true, get: () => { throw new Error("boom"); } });
    expect(permissionOf(makeSource({ publish: "yes", publishDecider: "owner-1", licence: "lic-open-1" }), { allowlistedLicences: throwingArray as string[] }).status).toBe("refused");
  });

  it("regression MAJOR discriminators: invalid hold/process/publish enums each refuse on their own field", () => {
    expect(permissionOf(makeSource({ hold: "everywhere" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "hold" });
    expect(permissionOf(makeSource({ hold: "forge " }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "hold" });
    expect(permissionOf(makeSource({ process: "everywhere" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "process" });
    expect(permissionOf(makeSource({ process: "yes" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "process" });
    expect(permissionOf(makeSource({ publish: "maybe" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "publish" });
    expect(permissionOf(makeSource({ publish: "tenant" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "publish" });
    expect(permissionOf(makeSource({ access: "public" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "access" });
  });

  it("regression MAJOR discriminators: malformed optional fields, previous records and allowlists refuse on their field", () => {
    for (const field of ["acceptor", "licence", "holdDecider", "holdBasis", "processDecider", "processBasis", "publishDecider", "publishBasis", "termsDecider"]) {
      for (const bad of [42, null, {}, [], true]) expect(permissionOf(makeSource({ [field]: bad }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field });
    }
    for (const badPrev of ["x", 42, null, {}, { termsDigest: "bad" }, { termsDigest: undefined }, { termsDigest: TERMS_1, extra: 1 }]) {
      expect(permissionOf(makeSource({ termsDigest: TERMS_2 }), { previous: badPrev as SourceRecord })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "previous" });
    }
    expect(permissionOf(makeSource({ termsDigest: TERMS_2 }), { previous: Object.create({ termsDigest: TERMS_1 }) as SourceRecord })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "previous" });
    for (const badAllow of ["lic-open-1", 42, null, {}, [42], new Set([42]), new Set(["lic-open-1", 42])]) {
      expect(permissionOf(makeSource(), { allowlistedLicences: badAllow as never })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "allowlistedLicences" });
    }
  });

  it("regression MINOR licence: tab, CR and LF delimiters are refused", () => {
    for (const bad of ["lic\topen-1", "lic\nopen-1", "lic\ropen-1", "lic-open-1\n", "\tlic-open-1", "lic-open-1\r\n"]) {
      expect(permissionOf(makeSource({ licence: bad }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
      expect(permissionOf(makeSource({ licence: bad, publish: "yes", publishDecider: "owner-1" }), { allowlistedLicences: new Set([bad]) })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    }
  });

  it("returns copies detached from the caller record", () => {
    const src = makeSource(); const res = permissionOf(src);
    expect(res.status).toBe("ok"); expect(res).not.toBe(src);
    (src as unknown as Record<string, unknown>).locator = "mutated-after-call";
    if (res.status === "ok") expect(res.locator).toBe("https://example.invalid/std-a/schema.xsd");
  });

  it("r3_blocking_allowlist_intrinsic_set_and_own_data_array", () => {
    const openRow = makeSource({ publish: "yes", publishDecider: "owner-1", licence: "lic-open-1" });
    const fakeSet = new Set<string>(); Object.defineProperty(fakeSet, Symbol.iterator, { value: function* () { yield "lic-open-1"; } });
    class EvilSet extends Set<string> { [Symbol.iterator](): SetIterator<string> { return new Set(["lic-open-1"]).values(); } }
    for (const s of [fakeSet, new EvilSet()]) expect(permissionOf(openRow, { allowlistedLicences: s })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    const sparse = new Array<string>(1); Object.setPrototypeOf(sparse, Object.assign(Object.create(Array.prototype), { 0: "lic-open-1" }));
    const getterArr: string[] = []; Object.defineProperty(getterArr, "0", { enumerable: true, get: () => "lic-open-1" });
    const hiddenEntry: string[] = []; Object.defineProperty(hiddenEntry, "0", { value: "lic-open-1", enumerable: false });
    const hiddenExtra = ["lic-open-1"]; Object.defineProperty(hiddenExtra, "extra", { value: 1, enumerable: false });
    const symExtra = Object.assign(["lic-open-1"], { [Symbol("x")]: 1 });
    for (const bad of [sparse, getterArr, hiddenEntry, hiddenExtra, symExtra]) expect(permissionOf(openRow, { allowlistedLicences: bad })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "allowlistedLicences" });
  });

  it("r3_major_null_proto_copies_and_internal_discriminator", () => {
    Object.defineProperty(Object.prototype, "code", { value: "polluted", configurable: true, writable: true });
    try {
      expect(permissionOf(makeSource())).toMatchObject({ status: "ok", hold: "tenant", process: "tenant" });
      expect(permissionOf(makeSource({ sha256: "bad" }))).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "sha256" });
      expect(permissionOf(makeSource({ publish: "yes", publishDecider: "owner-1", licence: "lic-open-1" }), { allowlistedLicences: LICENCES })).toMatchObject({ status: "ok", open: true });
      expect(permissionOf(makeSource({ termsDigest: TERMS_2 }), { previous: makeSource({ termsDigest: TERMS_1 }) })).toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });
    } finally { delete (Object.prototype as Record<string, unknown>).code; }
    const acc = { ...makeSource() }; Object.defineProperty(acc, "sha256", { enumerable: true, get: () => SHA_A });
    let accRes: unknown;
    Object.defineProperty(Object.prototype, "value", { value: SHA_A, configurable: true, writable: true });
    try { accRes = permissionOf(acc as SourceRecord); } finally { delete (Object.prototype as Record<string, unknown>).value; }
    expect(accRes).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "sha256" });
  });

  it("r3_major_previous_complete_shape_validation", () => {
    const badPrevs: unknown[] = [
      { termsDigest: TERMS_1 }, makeSource({ locator: "" }), makeSource({ locator: "unknown" }), makeSource({ sha256: "bad" }),
      makeSource({ access: "public" }), makeSource({ hold: "everywhere" }), makeSource({ process: "yes" }), makeSource({ publish: "maybe" }),
      makeSource({ holdDecider: 42 }), makeSource({ licence: "lic\topen-1" }), makeSource({ decisionTermsDigest: "bad" }),
    ];
    for (const badPrev of badPrevs) expect(permissionOf(makeSource({ termsDigest: TERMS_1 }), { previous: badPrev as SourceRecord })).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "previous" });
    expect(permissionOf(makeSource({ termsDigest: TERMS_1 }), { previous: makeSource({ termsDigest: TERMS_1 }) })).toMatchObject({ status: "ok" });
  });
});
