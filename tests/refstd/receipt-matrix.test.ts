import { describe, expect, it } from "vitest";
import { BINDINGS, requiredRoles, sign } from "../../src/refstd/receipt.js";
import { base, codeOf, dg, forge, inputsFor, iss, ISSUER_PUB, ISSUERS_CSV, KINDS, MATRIX, otherOwner, ratify, RATS, VER, VERIFIERS_CSV, verifiersCsv } from "./harness.js";

describe("binding matrix, expected independently", () => {
  it("covers exactly the ten kinds", () => {
    expect(Object.keys(BINDINGS).sort()).toEqual([...KINDS].sort());
    expect(KINDS).toHaveLength(10);
  });
  it.each(KINDS)("%s requires exactly the expected roles", (kind) => {
    expect(requiredRoles(kind)).toEqual([...MATRIX[kind]].sort());
  });
});

describe("required roles are enforced", () => {
  it.each(KINDS)("%s refuses a missing role", (kind) => {
    const missing = [...MATRIX[kind]].sort()[0]!;
    const inputs = inputsFor(kind).filter((i) => i.role !== missing);
    expect(inputs).toHaveLength(inputsFor(kind).length - 1);
    expect(codeOf(kind, forge(base(kind, { inputs })))).toMatchObject({ ok: false, code: "refstd-receipt-inputs" });
  });
  it.each(KINDS)("%s refuses a duplicate appended to a complete role set", (kind) => {
    const inputs = [...inputsFor(kind), inputsFor(kind)[0]!];
    expect(codeOf(kind, forge(base(kind, { inputs })))).toMatchObject({ ok: false, code: "refstd-receipt-inputs" });
    expect(sign(base(kind, { inputs }), iss.privateKey)).toMatchObject({ ok: false, code: "refstd-receipt-inputs" });
  });
});

describe("verifier identity is matched field by field", () => {
  const refused = (over: Record<string, unknown>) => expect(codeOf("G1", forge(base("G1", { verifier: { ...VER, ...over } })))).toMatchObject({ ok: false, code: "refstd-receipt-verifier-unapproved" });
  it("refuses another verifier name", () => refused({ name: "verifier-b" }));
  it("refuses another package digest", () => refused({ package_digest: dg("pkg-b") }));
  it("refuses another configuration digest", () => refused({ configuration_digest: dg("cfg-b") }));
});

describe("issuer identity is matched", () => {
  it("refuses an issuer that holds no row", () => {
    expect(codeOf("L1", forge(base("L1", { issuer: "issuer-b" })))).toMatchObject({ ok: false, code: "refstd-receipt-issuer-unapproved" });
  });
  it("refuses an issuer whose row lacks the kind", () => {
    const csv = ["issuer,key,kinds", `issuer-a,${ISSUER_PUB},G1`].join("\n") + "\n";
    const rats = [ratify("issuers", csv), RATS[1]];
    expect(codeOf("L2", forge(base("L2")), { issuersCsv: csv, ratifications: rats })).toMatchObject({ ok: false, code: "refstd-receipt-issuer-unapproved" });
  });
});

describe("ratification identity", () => {
  it("refuses a ratification of the issuers digest tagged as verifiers", () => {
    const rats = [ratify("verifiers", ISSUERS_CSV), RATS[1]];
    expect(codeOf("L1", forge(base("L1")), { ratifications: rats })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified", reason: expect.stringContaining("issuers") });
  });
  it("refuses noncanonical ratification bytes", () => {
    const pretty = JSON.stringify(JSON.parse(RATS[0]!), null, 1);
    expect(codeOf("L1", forge(base("L1")), { ratifications: [pretty, RATS[1]] })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified" });
  });
  it("refuses a verifiers list ratified by another key", () => {
    const rats = [RATS[0], ratify("verifiers", VERIFIERS_CSV, otherOwner.privateKey)];
    expect(codeOf("L1", forge(base("L1")), { ratifications: rats })).toMatchObject({ ok: false, code: "refstd-receipt-list-unratified", reason: expect.stringContaining("verifiers") });
  });
  it("accepts a list ratified for its own digest", () => {
    expect(codeOf("L1", forge(base("L1")), { verifiersCsv: verifiersCsv(KINDS) })).toEqual({ ok: true, kind: "L1" });
  });
});
