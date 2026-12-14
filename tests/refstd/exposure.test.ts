import { describe, expect, it } from "vitest";
import { eligible, isCleanSession, type EligibilityRequest, type ExposureRow, type FamilyRow, type SessionManifest } from "../../src/refstd/exposure.js";

const D1 = "1".repeat(64);
const D2 = "2".repeat(64);
const FAMILIES: readonly FamilyRow[] = [
  { family: "fam-a", sectors: ["sector-one"] },
  { family: "fam-b", sectors: ["sector-one"] },
  { family: "fam-c", sectors: ["sector-two"] },
];
const session = (over: Record<string, unknown> = {}): SessionManifest =>
  ({ session: "session-1", memory: "off", inputs: [{ digest: D1 }], ...over }) as SessionManifest;
const row = (over: Record<string, unknown> = {}): ExposureRow =>
  ({ actor: "actor-1", kind: "model-session", family: "fam-a", class: "interface", evidence: "evidence-1", ...over }) as ExposureRow;
const ask = (over: Record<string, unknown> = {}): EligibilityRequest =>
  ({ actor: "actor-1", kind: "model-session", role: "interface-reader", scope: "fam-a", session: session(), ...over }) as EligibilityRequest;
const check = (rows: ExposureRow[], over: Record<string, unknown> = {}) => eligible(ask(over), { families: FAMILIES, ledger: rows });

describe("N2 exposure: eligible", () => {
  it("admits an interface-class reader of a family to its own family and to mapping roles", () => {
    const exposed = [row({ class: "interface" })];
    for (const role of ["interface-reader", "mapping-writer", "mapping-reviewer"]) {
      expect(check(exposed, { role })).toMatchObject({ status: "ok", role, scope: "fam-a", families: ["fam-a"] });
    }
  });

  it("admits a core role for a sector the actor has no exposure to", () => {
    expect(check([row({ actor: "actor-2" })], { role: "core-writer", scope: "sector-one" }))
      .toMatchObject({ status: "ok", role: "core-writer", families: ["fam-a", "fam-b"] });
    expect(check([])).toMatchObject({ status: "ok", families: ["fam-a"] });
  });

  it("refuses a reader of family A writing A's sector core, of either class", () => {
    for (const cls of ["interface", "restricted"]) {
      for (const role of ["core-writer", "core-reviewer"]) {
        expect(check([row({ class: cls })], { role, scope: "sector-one" }))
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
    const restricted = [row({ class: "restricted" })];
    for (const role of ["interface-reader", "mapping-writer", "mapping-reviewer"]) {
      expect(check(restricted, { role })).toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
    }
  });

  it("never re-admits a human, and refuses a human carrying a session", () => {
    expect(check([row({ kind: "human", class: "restricted" })], { kind: "human", session: undefined }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
    expect(check([row({ kind: "human", class: "restricted", supersededBy: "session-2" })], { kind: "human", session: undefined }))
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
    const superseded = [row({ class: "restricted", supersededBy: "session-1" })];
    expect(check(superseded)).toMatchObject({ status: "ok", families: ["fam-a"] });
    expect(check([row({ class: "restricted", supersededBy: "session-9" })]))
      .toMatchObject({ status: "refused", code: "refstd-exposure-blocked" });
  });

  it("refuses a scope that no family or sector names", () => {
    expect(check([], { scope: "fam-nowhere" })).toMatchObject({ status: "refused", code: "refstd-exposure-scope-unknown" });
    expect(check([], { role: "core-writer", scope: "sector-nowhere" }))
      .toMatchObject({ status: "refused", code: "refstd-exposure-scope-unknown" });
  });

  it("closes malformed requests and ledgers without throwing", () => {
    const bads: [unknown, unknown][] = [
      [null, { families: FAMILIES, ledger: [] }], [{}, { families: FAMILIES, ledger: [] }],
      [ask({ role: "reader" }), { families: FAMILIES, ledger: [] }], [ask({ kind: "team" }), { families: FAMILIES, ledger: [] }],
      [ask({ actor: "" }), { families: FAMILIES, ledger: [] }], [ask(), { families: null, ledger: [] }],
      [ask(), { families: FAMILIES, ledger: null }], [ask(), { families: FAMILIES, ledger: [{ actor: "actor-2" }] }],
      [ask(), { families: FAMILIES, ledger: [row({ class: "public" })] }], [ask(), { families: FAMILIES, ledger: [row({ family: "fam-nowhere" })] }],
      [ask(), { families: [{ family: "fam-a", sectors: [] }, { family: "fam-a", sectors: [] }], ledger: [] }],
    ];
    for (const [request, ledger] of bads) {
      expect(eligible(request as never, ledger as never)).toMatchObject({ status: "refused", code: "refstd-exposure-invalid" });
    }
  });
});
