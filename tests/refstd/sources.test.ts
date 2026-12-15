import { describe, expect, it } from "vitest";
import { permissionOf, type SourceRecord } from "../../src/refstd/sources.js";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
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

describe("N1 sources: permissionOf", () => {
  it("accepts a valid private-processing row and reports pending only when all three are default", () => {
    const active = permissionOf(makeSource());
    expect(active.status).toBe("ok");
    if (active.status === "ok") {
      expect(active.pending).toBe(false);
      expect(active.open).toBe(false);
      expect(active.hold).toBe("tenant");
      expect(active.process).toBe("tenant");
      expect(active.publish).toBe("no");
      expect(active.manifestLine).toBe(`${SHA_A}\t${TERMS_1}\tanonymous\t\ttenant\ttenant`);
    }

    const pending = permissionOf(
      makeSource({ hold: "nowhere", holdDecider: undefined, process: "no", processDecider: undefined }),
    );
    expect(pending).toMatchObject({ status: "ok", pending: true, open: false });
  });

  it("refuses missing, unknown, or malformed sha256", () => {
    for (const bad of [undefined, "", "   ", "unknown", "abc", "A".repeat(64), "g".repeat(64)]) {
      const res = permissionOf(makeSource({ sha256: bad }));
      expect(res).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "sha256" });
    }
  });

  it("refuses missing, unknown, or malformed termsDigest", () => {
    for (const bad of [undefined, "", "unknown", "1234", "F".repeat(64)]) {
      const res = permissionOf(makeSource({ termsDigest: bad }));
      expect(res).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "termsDigest" });
    }
  });

  it("refuses non-default hold, process, or publish without a known decider", () => {
    for (const badDecider of [undefined, "", "  ", "unknown"]) {
      expect(permissionOf(makeSource({ hold: "tenant", holdDecider: badDecider, process: "no", processDecider: undefined })))
        .toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "holdDecider" });
      expect(permissionOf(makeSource({ process: "tenant", processDecider: badDecider })))
        .toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "processDecider" });
      expect(permissionOf(makeSource({ licence: "lic-open-1", publish: "yes", publishDecider: badDecider }), { allowlistedLicences: LICENCES }))
        .toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "publishDecider" });
    }
  });

  it("refuses process wider than hold and member/licensed access above tenant", () => {
    expect(permissionOf(makeSource({ hold: "nowhere", holdDecider: undefined, process: "tenant" })))
      .toMatchObject({ status: "refused", code: "refstd-source-scope-widened", field: "process" });
    expect(permissionOf(makeSource({ hold: "nowhere", holdDecider: undefined, process: "forge" })))
      .toMatchObject({ status: "refused", code: "refstd-source-scope-widened", field: "process" });
    expect(permissionOf(makeSource({ hold: "tenant", process: "forge" })))
      .toMatchObject({ status: "refused", code: "refstd-source-scope-widened", field: "process" });
    expect(permissionOf(makeSource({ access: "member", hold: "forge", process: "tenant" })))
      .toMatchObject({ status: "refused", code: "refstd-source-scope-widened", field: "hold" });
    expect(permissionOf(makeSource({ access: "licensed", hold: "forge", process: "forge" })))
      .toMatchObject({ status: "refused", code: "refstd-source-scope-widened", field: "hold" });
    expect(permissionOf(makeSource({ access: "member", hold: "tenant", process: "tenant" })))
      .toMatchObject({ status: "ok", open: false });
  });

  it("refuses terms change keeping process, hold, publish, or licence; allows full reset", () => {
    const prior = makeSource({ termsDigest: TERMS_1, licence: "lic-open-1" });
    const keptProcess = makeSource({ termsDigest: TERMS_2, hold: "tenant", process: "tenant", licence: "" });
    expect(permissionOf(keptProcess, { previous: prior }))
      .toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });

    expect(permissionOf(makeSource({ termsDigest: TERMS_2, hold: "tenant", process: "no", processDecider: undefined }), { previous: prior }))
      .toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });

    expect(permissionOf(makeSource({ licence: "lic-open-1" }), { currentTermsDigest: TERMS_2 }))
      .toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });

    const keptLicenceOnly = makeSource({
      termsDigest: TERMS_2,
      hold: "nowhere",
      holdDecider: undefined,
      process: "no",
      processDecider: undefined,
      licence: "lic-open-1",
    });
    expect(permissionOf(keptLicenceOnly, { previous: prior }))
      .toMatchObject({ status: "refused", code: "refstd-source-terms-changed", field: "termsDigest" });

    const reset = makeSource({
      termsDigest: TERMS_2,
      hold: "nowhere",
      holdDecider: undefined,
      process: "no",
      processDecider: undefined,
      publish: "no",
      licence: "",
    });
    expect(permissionOf(reset, { previous: prior })).toMatchObject({ status: "ok", pending: true, open: false, licence: "" });
  });

  it("computes open strictly per r4 and erratum r4.1 and rejects declared open or unlisted publish", () => {
    const openRow = makeSource({
      hold: "forge",
      process: "forge",
      publish: "yes",
      publishDecider: "owner-1",
      licence: "lic-open-1",
    });
    expect(permissionOf(openRow, { allowlistedLicences: LICENCES })).toMatchObject({ status: "ok", open: true });
    expect(permissionOf(openRow, { allowlistedLicences: ["lic-open-1"] })).toMatchObject({ status: "ok", open: true });
    expect(permissionOf(openRow)).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });
    expect(permissionOf(makeSource({ ...openRow, holdBasis: "unknown" }), { allowlistedLicences: LICENCES }))
      .toMatchObject({ status: "ok", open: false });

    const blockedNoProcess = makeSource({
      process: "no",
      processDecider: undefined,
      publish: "yes",
      publishDecider: "owner-1",
      licence: "lic-open-1",
    });
    expect(permissionOf(blockedNoProcess, { allowlistedLicences: LICENCES })).toMatchObject({ status: "ok", open: false });

    expect(permissionOf(makeSource({ publish: "yes", publishDecider: "owner-1" })))
      .toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });

    const unlistedPublish = makeSource({ publish: "yes", publishDecider: "owner-1", licence: "lic-other" });
    expect(permissionOf(unlistedPublish, { allowlistedLicences: LICENCES }))
      .toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "licence" });

    expect(permissionOf(makeSource({ open: true })))
      .toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "open" });
  });

  it("returns closed refusals and never throws on malformed runtime inputs", () => {
    for (const bad of [null, undefined, 42, "str", [], makeSource({ locator: "" }), makeSource({ access: "public" })]) {
      const res = permissionOf(bad as SourceRecord);
      expect(res.status).toBe("refused");
    }
    const badOpts = permissionOf(makeSource({ sha256: SHA_B }), { currentTermsDigest: "bad" });
    expect(badOpts).toMatchObject({ status: "refused", code: "refstd-source-invalid", field: "currentTermsDigest" });
  });
});
