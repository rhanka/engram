import { describe, expect, it } from "vitest";
import { ROLE_CONDITIONS, eligible, isCleanSession, type EligibilityRequest, type ExposureRow, type FamilyRow, type SessionManifest } from "../../src/refstd/exposure.js";
import type { SourceRecord } from "../../src/refstd/sources.js";

const D1 = "1".repeat(64);
const D2 = "2".repeat(64);
const FAMILIES: readonly FamilyRow[] = [
  { family: "fam-a", sectors: ["sector-one"] },
  { family: "fam-b", sectors: ["sector-one"] },
  { family: "fam-c", sectors: ["sector-two"] },
];
const PUBLIC_SOURCE: SourceRecord = { locator: "evidence-1", sha256: D1, termsDigest: D2, access: "terms-accepted", hold: "nowhere", process: "no", publish: "no" };
const MEMBER_SOURCE: SourceRecord = { locator: "evidence-2", sha256: D2, termsDigest: D1, access: "member", hold: "tenant", holdDecider: "owner-a", process: "no", publish: "no" };
const WIDENED_SOURCE: SourceRecord = { ...MEMBER_SOURCE, locator: "evidence-3", hold: "forge" };
const SOURCES: readonly SourceRecord[] = [PUBLIC_SOURCE, MEMBER_SOURCE];
const session = (over: Record<string, unknown> = {}): SessionManifest =>
  ({ session: "session-1", memory: "off", inputs: [{ digest: D1 }], ...over }) as SessionManifest;
const row = (over: Record<string, unknown> = {}): ExposureRow =>
  ({ actor: "actor-1", kind: "model-session", family: "fam-a", class: "interface", evidence: "evidence-1", ...over }) as ExposureRow;
const restrictedRow = (over: Record<string, unknown> = {}): ExposureRow => row({ class: "restricted", evidence: "evidence-2", ...over });
const ask = (over: Record<string, unknown> = {}): EligibilityRequest =>
  ({ actor: "actor-1", kind: "model-session", role: "interface-reader", scope: "fam-a", session: session(), ...over }) as EligibilityRequest;
const check = (rows: ExposureRow[], over: Record<string, unknown> = {}, sources: readonly SourceRecord[] = SOURCES) =>
  eligible(ask(over), { families: FAMILIES, ledger: rows, sources });

describe("N2 exposure: eligible", () => {
  it("admits an interface-class reader of a family to its own family and to mapping roles", () => {
    const exposed = [row({ class: "interface" })];
    for (const role of ["interface-reader", "mapping-writer", "mapping-reviewer"]) {
      expect(check(exposed, { role })).toMatchObject({ status: "ok", role, scope: "fam-a", families: ["fam-a"] });
    }
  });

  it("states the mapping exemption explicitly: only core roles tolerate no exposure", () => {
    expect(ROLE_CONDITIONS["interface-reader"]).toEqual({ scope: "family", tolerates: ["interface"] });
    expect(ROLE_CONDITIONS["mapping-writer"]).toEqual({ scope: "family", tolerates: ["interface"] });
    expect(ROLE_CONDITIONS["mapping-reviewer"]).toEqual({ scope: "family", tolerates: ["interface"] });
    expect(ROLE_CONDITIONS["core-writer"]).toEqual({ scope: "sector", tolerates: [] });
    expect(ROLE_CONDITIONS["core-reviewer"]).toEqual({ scope: "sector", tolerates: [] });
  });

  it("admits a core role for a sector the actor has no exposure to", () => {
    expect(check([row({ actor: "actor-2" })], { role: "core-writer", scope: "sector-one" }))
      .toMatchObject({ status: "ok", role: "core-writer", families: ["fam-a", "fam-b"] });
    expect(check([])).toMatchObject({ status: "ok", families: ["fam-a"] });
  });

  it("refuses a reader of family A writing A's sector core, of either class", () => {
    for (const exposed of [row({ class: "interface" }), restrictedRow()]) {
      for (const role of ["core-writer", "core-reviewer"]) {
        expect(check([exposed], { role, scope: "sector-one" }))
          .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
      }
    }
  });

  it("refuses a core shared with family B to a reader of family B alone", () => {
    const exposedToB = [row({ family: "fam-b", class: "interface" })];
    expect(check(exposedToB, { role: "core-writer", scope: "sector-one" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
    expect(check(exposedToB, { role: "core-reviewer", scope: "sector-one" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
    expect(check(exposedToB, { role: "interface-reader", scope: "fam-b" })).toMatchObject({ status: "ok" });
  });

  it("refuses a restricted exposure to interface readers and mapping writers or reviewers", () => {
    const restricted = [restrictedRow()];
    for (const role of ["interface-reader", "mapping-writer", "mapping-reviewer"]) {
      expect(check(restricted, { role })).toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
    }
  });

  it("never re-admits a human, and refuses a human carrying a session", () => {
    expect(check([restrictedRow({ kind: "human" })], { kind: "human", session: undefined }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
    expect(check([restrictedRow({ kind: "human", supersededBy: "session-2" })], { kind: "human", session: undefined }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-human-permanent" });
    expect(check([row({ kind: "human", supersededBy: "session-2" })], { kind: "human", role: "core-writer", scope: "sector-two" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-human-permanent" });
    expect(check([], { kind: "human", session: session() }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-human-permanent" });
  });

  it("refuses an incomplete session manifest or memory on", () => {
    expect(check([], { session: undefined })).toMatchObject({ status: "refused", code: "refstd-exposure-manifest-incomplete" });
    for (const manifest of [session({ inputs: [] }), session({ inputs: [{ digest: "unknown" }] }), session({ inputs: [{ digest: D1 }, {}] }), session({ session: "" })]) {
      expect(check([], { session: manifest })).toMatchObject({ status: "refused", code: "refstd-exposure-manifest-incomplete" });
    }
    expect(check([], { session: session({ memory: "on" }) })).toMatchObject({ status: "refused", code: "refstd-exposure-memory-on" });
    expect(isCleanSession(session({ memory: "on" }))).toBe(false);
    expect(isCleanSession(session({ inputs: [{ digest: D2 }] }))).toBe(true);
  });

  it("drops an exposure superseded by the presented clean session only", () => {
    const superseded = [restrictedRow({ supersededBy: "session-1" })];
    expect(check(superseded)).toMatchObject({ status: "ok", families: ["fam-a"] });
    expect(check([restrictedRow({ supersededBy: "session-9" })]))
      .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
  });

  it("refuses a scope that no family or sector names", () => {
    expect(check([], { scope: "fam-nowhere" })).toMatchObject({ status: "refused", code: "refstd-exposure-scope-unknown" });
    expect(check([], { role: "core-writer", scope: "sector-nowhere" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-scope-unknown" });
  });

  it("resolves the evidence of an exposure against the source permission records", () => {
    expect(check([row({ evidence: "evidence-absent" })], { role: "core-writer", scope: "sector-two" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-evidence-missing" });
    expect(check([row({ evidence: "evidence-2" })]))
      .toMatchObject({ status: "refused", code: "refstd-exposure-evidence-inconsistent" });
    expect(check([restrictedRow({ evidence: "evidence-1" })], { role: "core-writer", scope: "sector-two" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-evidence-inconsistent" });
    expect(check([row({ evidence: "evidence-3" })], {}, [...SOURCES, WIDENED_SOURCE]))
      .toMatchObject({ status: "refused", code: "refstd-exposure-evidence-disallowed" });
  });

  it("closes malformed requests and ledgers without throwing", () => {
    const bads: [unknown, unknown][] = [
      [null, { families: FAMILIES, ledger: [], sources: SOURCES }], [{}, { families: FAMILIES, ledger: [], sources: SOURCES }],
      [ask({ role: "reader" }), { families: FAMILIES, ledger: [], sources: SOURCES }], [ask({ kind: "team" }), { families: FAMILIES, ledger: [], sources: SOURCES }],
      [ask({ actor: "" }), { families: FAMILIES, ledger: [], sources: SOURCES }], [ask(), { families: null, ledger: [], sources: SOURCES }],
      [ask(), { families: FAMILIES, ledger: null, sources: SOURCES }], [ask(), { families: FAMILIES, ledger: [{ actor: "actor-2" }], sources: SOURCES }],
      [ask(), { families: FAMILIES, ledger: [row({ class: "public" })], sources: SOURCES }],
      [ask(), { families: FAMILIES, ledger: [row({ family: { toString: null } })], sources: SOURCES }],
      [ask(), { families: FAMILIES, ledger: [row({ family: "fam-nowhere" })], sources: SOURCES }],
      [ask(), { families: FAMILIES, ledger: [], sources: null }], [ask(), { families: FAMILIES, ledger: [], sources: [null] }],
      [ask(), { families: [{ family: "fam-a", sectors: [] }, { family: "fam-a", sectors: [] }], ledger: [], sources: SOURCES }],
    ];
    for (const [request, ledger] of bads) {
      expect(eligible(request as never, ledger as never)).toMatchObject({ status: "refused", code: "refstd-exposure-invalid" });
    }
  });

  it("rejects non-enumerable, symbol and accessor extras on a row", () => {
    const hidden = row();
    Object.defineProperty(hidden, "note", { value: "x", enumerable: false });
    const symbol = row({ [Symbol("note")]: "x" });
    const accessor = { actor: "actor-1", kind: "model-session", family: "fam-a", class: "interface", evidence: "evidence-1", get supersededBy() { return undefined; } };
    for (const bad of [hidden, symbol, accessor]) {
      expect(eligible(ask(), { families: FAMILIES, ledger: [bad as never], sources: SOURCES }))
        .toMatchObject({ status: "refused", code: "refstd-exposure-invalid" });
    }
  });
});
