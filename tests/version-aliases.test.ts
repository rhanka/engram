import { describe, expect, it, vi } from "vitest";
import { buildAliases, type AliasBuildResult, type AliasCandidate, type AliasEntry, type AliasRegistry } from "../src/sheet-ontology/version-aliases.js";

const pin = { artifactId: "engram-diagram-intents-1", version: "1.0.0", digest: "sha256:aa" };
const sheet: AliasEntry = { family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1", target: "0.1.0" };
const view: AliasEntry = { family: "engram.sheet-diagram", namespace: "view", legacy: "2", target: "0.2.0" };
const archi: AliasEntry = { family: "archi", separator: "@", legacy: "archi@1", target: "0.1.0" };
const tuples: AliasEntry = { family: "t", tuple: [1, 2], target: "0.3.0" }; const t1: AliasCandidate = { family: "t", tuple: [1, 2] };
const backed: AliasEntry = { ...sheet, pin, identity: { original: "engram.sheet-diagram/1", digest: pin.digest, validatorId: "diagram-import-values@1" } };
const source: AliasCandidate = { family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1" };
const refusal = (entries: unknown[]): string => { const built = buildAliases(entries as AliasEntry[]); return built.ok ? "built" : built.code; };
const unwrap = (built: AliasBuildResult) => { if (!built.ok) throw new Error(`expected a registry, got ${built.code}`); return built.registry; };
const registry = (entries: readonly AliasEntry[]) => unwrap(buildAliases(entries));
const ports = (grammar: boolean, verified: boolean) => ({ checkGrammar: vi.fn(() => grammar), verifyPin: vi.fn(() => verified) });
const stage = (reg: AliasRegistry, candidate: AliasCandidate, grammar = true, verified = true) => {
  const probe = ports(grammar, verified); const res = reg.resolve(candidate, probe);
  return [res.ok ? "admitted" : res.code, probe.checkGrammar.mock.calls.length, probe.verifyPin.mock.calls.length];
};

describe("version-aliases immutable registry (P2)", () => {
  it("resolves published legacy spellings and structured tuples to their canonical coordinates", () => {
    const reg = registry([sheet, view, archi, tuples]); const admit = (candidate: AliasCandidate) => { const res = reg.resolve(candidate, ports(true, true)); return res.ok ? [res.spelling, res.coordinate] : res.code; };
    expect([
      admit({ family: "engram.sheet-diagram", legacy: "engram.sheet-diagram/1" }), admit({ family: "engram.sheet-diagram", namespace: "view", legacy: "2" }),
      admit({ family: "archi", legacy: "archi@1" }), admit(t1), admit({ family: "t", tuple: [1, 3] }),
    ]).toEqual([["engram.sheet-diagram/1", "0.1.0"], ["2", "0.2.0"], ["archi@1", "@0.1.0"], ["1.2", "0.3.0"], "unknown-alias"]);
  });

  it("compares a tuple candidate against the binding's source tuple, never against its target", () => {
    const reg = registry([tuples]);
    expect([stage(reg, t1), stage(reg, { ...t1, legacy: "1.2" }), stage(reg, { ...t1, legacy: "1.2", tuple: [0, 3, 0] })]).toEqual([["admitted", 1, 0], ["admitted", 1, 0], ["conflicting-fields", 1, 0]]);
    expect(reg.resolve(t1, ports(true, true))).toMatchObject({ coordinate: "0.3.0", versionTuple: [0, 3, 0], sourceTuple: [1, 2] });
  });

  it("refuses each build defect with its own code", () => {
    const key = (target: string, pinned = pin): AliasEntry => ({ family: "f", legacy: "x", target, pin: pinned });
    expect([
      refusal([{ family: "f", legacy: "0.1.0", target: "0.3.0" }]),
      refusal([key("0.1.0"), key("0.1.0")]), refusal([key("0.1.0"), key("0.2.0")]), refusal([key("0.1.0"), key("0.1.0", { ...pin, digest: "sha256:bb" })]),
      refusal([{ family: "f", legacy: "0.1.0", target: "0.2.0" }, { family: "f", legacy: "0.2.0", target: "0.3.0" }]),
      refusal([{ family: "f", legacy: "0.1.0", target: "0.2.0" }, { family: "f", legacy: "0.2.0", target: "0.1.0" }]),
      refusal([{ family: "f", legacy: "x", target: "bogus" }]),
    ]).toEqual(["shadowed-coordinate", "duplicate-key", "multiple-targets", "pin-conflict", "alias-chain", "alias-cycle", "invalid-entry"]);
  });

  it("turns malformed entries and throwing ports into closed refusals, never a throw", () => {
    const boom = (): never => { throw new Error("port"); };
    expect([
      refusal([null]), refusal([{ family: "f", legacy: "", target: "0.1.0" }]), refusal([{ family: "f", tuple: [], target: "0.1.0" }]), refusal([{ family: "f", tuple: [1, -2], target: "0.1.0" }]),
      refusal([{ family: "f", tuple: [1, 1.5], target: "0.1.0" }]), refusal([{ family: "f", tuple: [1, Number.MAX_SAFE_INTEGER + 1], target: "0.1.0" }]), refusal([{ family: "f", legacy: "1.3", tuple: [1, 2], target: "0.1.0" }]),
    ]).toEqual(Array(7).fill("invalid-entry"));
    expect(registry([{ family: "f", legacy: "1.2", tuple: [1, 2], target: "0.3.0" }]).bindings[0]).toMatchObject({ spelling: "1.2", sourceTuple: [1, 2], coordinate: "0.3.0" });
    expect([registry([backed]).resolve(source, { checkGrammar: boom, verifyPin: () => true }), registry([backed]).resolve(source, { checkGrammar: () => true, verifyPin: boom })]).toEqual([{ ok: false, code: "grammar-failed" }, { ok: false, code: "pin-mismatch" }]);
  });

  it("verifies grammar, then pins, then field conflicts, in that order", () => {
    const reg = registry([backed, tuples]); const clash = { ...source, pin: { ...pin, version: "2.0.0" } };
    expect([stage(reg, { ...source, legacy: "9" }), stage(reg, clash, false), stage(reg, clash, true, false), stage(reg, clash), stage(reg, { ...source, digest: pin.digest })]).toEqual([
      ["unknown-alias", 0, 0], ["grammar-failed", 1, 0], ["pin-mismatch", 1, 1], ["conflicting-fields", 1, 1], ["admitted", 1, 1],
    ]);
    expect(reg.resolve({ ...source, digest: pin.digest }, ports(true, true))).toMatchObject({ ok: true, coordinate: "0.1.0", digest: pin.digest, validatorId: "diagram-import-values@1" });
  });

  it("never admits a candidate pin or digest unverified, even on an unpinned binding", () => {
    const reg = registry([sheet]); const res = reg.resolve(source, ports(true, true));
    expect([stage(reg, { ...source, pin }, true, false), stage(reg, { ...source, digest: "sha256:zz" }, true, false), stage(reg, { ...source, pin }), stage(reg, source)]).toEqual([
      ["pin-mismatch", 1, 1], ["pin-mismatch", 1, 1], ["admitted", 1, 1], ["admitted", 1, 0],
    ]);
    expect(res.ok && ["digest", "validatorId", "original"].filter((field) => field in res)).toEqual([]);
  });

  it("is deeply frozen and never retains the caller's objects", () => {
    const mutablePin = { ...pin }; const mutableTuple: number[] = [1, 2];
    const entry: AliasEntry = { family: "t", tuple: mutableTuple, target: "0.3.0", pin: mutablePin };
    const base = registry([entry]); const before = JSON.stringify(base.bindings);
    mutablePin.digest = "sha256:bb"; mutableTuple.push(3); (entry as { target: string }).target = "9.9.9";
    expect(JSON.stringify(base.bindings) === before).toBe(true);
    expect([Object.isFrozen(base), Object.isFrozen(base.bindings), Object.isFrozen(base.bindings[0]!.pin), Object.isFrozen(base.bindings[0]!.sourceTuple)]).toEqual([true, true, true, true]);
    expect(() => ((base.bindings[0]!.pin as { digest: string }).digest = "x")).toThrow();
    const res = base.resolve({ family: "t", legacy: "1.2" }, ports(true, true));
    expect(Object.isFrozen(res)).toBe(true);
    expect(() => ((res as { version: string }).version = "9.9.9")).toThrow();
    const later: AliasEntry = { family: "z", legacy: "k", target: "0.4.0" }; const grown = unwrap(base.with([later]));
    (later as { target: string }).target = "9.9.9";
    expect([grown === base, grown.bindings.length, grown.bindings[1]!.version, JSON.stringify(base.bindings) === before]).toEqual([false, 2, "0.4.0", true]);
    expect(base.resolve({ family: "z", legacy: "k" }, ports(true, true))).toEqual({ ok: false, code: "unknown-alias" });
  });
});
