import { describe, expect, it, vi } from "vitest";
import { buildAliases, type AliasBuildResult, type AliasCandidate, type AliasEntry } from "../src/sheet-ontology/version-aliases.js";

const pin = { artifactId: "engram-diagram-intents-1", version: "1.0.0", digest: "sha256:aa" };
const sheet: AliasEntry = { family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1", target: "0.1.0" };
const view: AliasEntry = { family: "engram.sheet-diagram", namespace: "view", legacy: "2", target: "0.2.0" };
const archi: AliasEntry = { family: "archi", separator: "@", legacy: "archi@1", target: "0.1.0" };
const refusal = (entries: readonly AliasEntry[]): string => { const built = buildAliases(entries); return built.ok ? "built" : built.code; };
const unwrap = (built: AliasBuildResult) => { if (!built.ok) throw new Error(`expected a registry, got ${built.code}`); return built.registry; };
const registry = (entries: readonly AliasEntry[]) => unwrap(buildAliases(entries));
const ports = (grammar: boolean, verified: boolean) => ({ checkGrammar: vi.fn(() => grammar), verifyPin: vi.fn(() => verified) });

describe("version-aliases immutable registry (P2)", () => {
  it("resolves the published legacy spellings to their canonical coordinates", () => {
    const reg = registry([sheet, view, archi]);
    const admit = (candidate: AliasCandidate) => reg.resolve(candidate, ports(true, true));
    expect(admit({ family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1" })).toMatchObject({ ok: true, spelling: "engram.sheet-diagram/1", coordinate: "0.1.0" });
    expect(admit({ family: "engram.sheet-diagram", namespace: "view", legacy: "2" })).toMatchObject({ ok: true, coordinate: "0.2.0" });
    expect(admit({ family: "archi", legacy: "archi@1" })).toMatchObject({ ok: true, coordinate: "@0.1.0" });
  });

  it("refuses each build defect with its own code", () => {
    const key = (target: string, pinned = pin): AliasEntry => ({ family: "f", legacy: "x", target, pin: pinned });
    expect([
      refusal([{ family: "f", legacy: "0.1.0", target: "0.3.0" }]),
      refusal([key("0.1.0"), key("0.1.0")]), refusal([key("0.1.0"), key("0.2.0")]),
      refusal([key("0.1.0"), key("0.1.0", { ...pin, digest: "sha256:bb" })]),
      refusal([{ family: "f", legacy: "0.1.0", target: "0.2.0" }, { family: "f", legacy: "0.2.0", target: "0.3.0" }]),
      refusal([{ family: "f", legacy: "0.1.0", target: "0.2.0" }, { family: "f", legacy: "0.2.0", target: "0.1.0" }]),
    ]).toEqual(["shadowed-coordinate", "duplicate-key", "multiple-targets", "pin-conflict", "alias-chain", "alias-cycle"]);
  });

  it("cannot admit a candidate before the historical grammar and the embedded pin check", () => {
    const reg = registry([{ ...sheet, pin, identity: { original: "engram.sheet-diagram/1", digest: pin.digest, validatorId: "diagram-import-values@1" } }]);
    const source: AliasCandidate = { family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1" };
    const unknown = ports(true, true);
    expect(reg.resolve({ ...source, legacy: "9" }, unknown)).toEqual({ ok: false, code: "unknown-alias" });
    expect([unknown.checkGrammar.mock.calls.length, unknown.verifyPin.mock.calls.length]).toEqual([0, 0]);
    const grammar = ports(false, true);
    expect(reg.resolve(source, grammar)).toEqual({ ok: false, code: "grammar-failed" });
    expect(grammar.verifyPin.mock.calls.length).toBe(0);
    expect(reg.resolve({ ...source, digest: "sha256:zz" }, ports(true, false))).toEqual({ ok: false, code: "pin-mismatch" });
    expect(reg.resolve({ ...source, pin: { ...pin, version: "2.0.0" } }, ports(true, true))).toEqual({ ok: false, code: "conflicting-fields" });
    const admit = ports(true, true);
    expect(reg.resolve({ ...source, digest: pin.digest }, admit)).toMatchObject({ ok: true, coordinate: "0.1.0", digest: pin.digest, validatorId: "diagram-import-values@1" });
    expect([admit.checkGrammar.mock.calls.length, admit.verifyPin.mock.calls.length]).toEqual([1, 1]);
  });

  it("admits a valid unpinned historical document without inventing a digest", () => {
    const admit = ports(true, true);
    const res = registry([sheet]).resolve({ family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1" }, admit);
    expect(res).toMatchObject({ ok: true, spelling: "engram.sheet-diagram/1", coordinate: "0.1.0" });
    expect(res.ok && ["digest", "validatorId", "original"].filter((field) => field in res)).toEqual([]);
    expect([admit.checkGrammar.mock.calls.length, admit.verifyPin.mock.calls.length]).toEqual([1, 0]);
  });

  it("is frozen and keeps old bindings byte-identical when entries are added", () => {
    const base = registry([sheet]);
    const before = JSON.stringify(base.bindings);
    expect([Object.isFrozen(base), Object.isFrozen(base.bindings)]).toEqual([true, true]);
    expect(() => (base.bindings as AliasEntry[]).push(view)).toThrow();
    const grown = unwrap(base.with([view, archi]));
    expect([grown === base, grown.bindings.length, JSON.stringify(base.bindings) === before]).toEqual([false, 3, true]);
    expect(base.resolve({ family: "engram.sheet-diagram", namespace: "view", legacy: "2" }, ports(true, true))).toEqual({ ok: false, code: "unknown-alias" });
  });
});
