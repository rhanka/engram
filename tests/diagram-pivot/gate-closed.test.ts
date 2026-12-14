// RED `gate-pivot` closure (REVIEW-P8-fixr1 B1, M1, m1): a codec is foreign
// code, so every structure and status discriminant it returns is checked before
// the gate reads it — a malformed result fails its case and never throws. Only
// a genuine `unverified` read is tamper detection, and an exception is recorded
// as an exception (r2 §4, r3 guarantee 8). Case diagnostics share one order.
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateCodec, GateVerdict } from "../../src/diagram-pivot/gate.js";
import type { Diags } from "../../src/diagram-pivot/port.js";
import { corpus, subject } from "./gate-fixtures.js";
import { decode, digestOf } from "./gate-file.js";
import { plant } from "./gate-plant.js";

const TAMPER_PATHS = ["tamper.binding-removed", "tamper.carrier-stripped", "tamper.digest-altered"];

/** A codec whose export answers `value`: the read is never reached. */
function withExport(value: unknown): GateCodec {
  return {
    exportFiles: (() => value) as unknown as GateCodec["exportFiles"],
    importFile: () => {
      throw new Error("a malformed export hands no bytes to read");
    },
  };
}

/** The planted export, with a scripted read. */
function withRead(read: () => unknown): GateCodec {
  const planted = plant();
  return { exportFiles: planted.port.exportFiles, importFile: read as unknown as GateCodec["importFile"] };
}

function stopped(verdict: GateVerdict, label: string): void {
  expect(verdict.status, label).toBe("refused");
  expect(verdict.pivot, label).toBe("none");
  expect(verdict.directions, label).toEqual(["export"]);
  expect(verdict.cases[0], label).toMatchObject({ case: "G1", status: "failed" });
  expect(verdict.cases[0]?.diagnostics.length, label).toBeGreaterThan(0);
}

const EXPORTS: readonly (readonly [string, unknown])[] = [
  ["null", null],
  ["undefined", undefined],
  ["an empty object", {}],
  ["no status", { diagnostics: [] }],
  ["an unknown status", { status: "bogus", diagnostics: [] }],
  ["files that are not a list", { status: "ok", files: "no" }],
  ["no file list", { status: "ok", diagnostics: [] }],
  ["no file", { status: "ok", files: [], diagnostics: [] }],
  ["an unclosed file", { status: "ok", files: [{}], diagnostics: [] }],
  ["bytes that are not bytes", { status: "ok", files: [{ bytes: "no" }], diagnostics: [] }],
  ["a refusal with no diagnostics", { status: "refused" }],
];

const READS: readonly (readonly [string, unknown])[] = [
  ["null", null],
  ["undefined", undefined],
  ["an empty object", {}],
  ["no status", { diagnostics: [] }],
  ["an unknown status", { status: "bogus", diagnostics: [] }],
  ["no diagnostics", { status: "clean", changeList: { changes: [], baselines: [] } }],
  ["a verified read with no list", { status: "clean", diagnostics: [], changeList: null }],
  ["a list that is not a list", { status: "clean", diagnostics: [], changeList: { changes: "no", baselines: [] } }],
  ["diagnostics that are not diagnostics", { status: "unverified", changeList: null, diagnostics: "no" }],
];

describe("gate-pivot: a malformed codec result closes the verdict (B1)", () => {
  it("fails G1 on any export that is not a closed result, without throwing", () => {
    for (const [label, value] of EXPORTS) {
      const verdict = runGate(subject(withExport(value)), corpus());
      stopped(verdict, label);
      expect(verdict.cases.slice(1).map((one) => one.status), label).toEqual(["absent", "absent"]);
    }
  });

  it("fails G1 on any import that is not a closed result, without throwing", () => {
    for (const [label, value] of READS) {
      const verdict = runGate(subject(withRead(() => value)), corpus());
      stopped(verdict, label);
      expect(verdict.cases[0]?.diagnostics[0]?.kind, label).toBe("refused");
    }
  });
});

describe("gate-pivot: only a genuine unverified read is tamper detection (M1)", () => {
  it("passes G3 on a genuine unverified result", () => {
    const read = () => ({ status: "unverified", changeList: null, diagnostics: [{ kind: "unverified", code: "codec-carrier-mismatch", message: "planted", path: "file" }] });
    const verdict = runGate(subject(withRead(read)), corpus());
    expect(verdict.cases[2]).toMatchObject({ case: "G3", status: "passed" });
  });

  it("fails G3 when the read refuses a tampered copy instead of reporting it", () => {
    const read = () => ({ status: "refused", changeList: null, diagnostics: [{ kind: "refused", code: "codec-read-forbidden", message: "planted", path: "file" }] });
    const verdict = runGate(subject(withRead(read)), corpus());
    const g3 = verdict.cases[2]!;
    expect(g3).toMatchObject({ case: "G3", status: "failed" });
    expect(g3.diagnostics.map((one) => one.path)).toEqual(TAMPER_PATHS);
    expect(g3.diagnostics.map((one) => one.code)).not.toContain("codec-carrier-mismatch");
  });

  it("fails G3 when the read throws on a tampered copy only", () => {
    const planted = plant();
    const port: GateCodec = {
      exportFiles: planted.port.exportFiles,
      importFile: (input) => {
        const body = decode(input.bytes);
        if (body === null || !body.carrier || !body.ledger || body.digests.semantic !== digestOf(body.semantic)) throw new Error("planted throw");
        return planted.port.importFile(input);
      },
    };
    const verdict = runGate(subject(port), corpus());
    const g3 = verdict.cases[2]!;
    expect(g3).toMatchObject({ case: "G3", status: "failed" });
    expect(g3.diagnostics.map((one) => one.path)).toEqual(TAMPER_PATHS);
    expect(g3.diagnostics.map((one) => one.code)).toEqual(["codec-input-invalid", "codec-input-invalid", "codec-input-invalid"]);
    expect(verdict.cases.slice(0, 2).map((one) => one.status)).toEqual(["passed", "passed"]);
  });

  it("fails G3 on an unknown status", () => {
    const verdict = runGate(subject(withRead(() => ({ status: "bogus", diagnostics: [] }))), corpus());
    expect(verdict.cases[2]).toMatchObject({ case: "G3", status: "failed" });
    expect(verdict.cases[2]?.diagnostics.map((one) => one.path)).toEqual(TAMPER_PATHS);
  });
});

describe("gate-pivot: every case reports its diagnostics in one order (m1)", () => {
  const reversed: Diags = [
    { kind: "unverified", code: "codec-carrier-mismatch", message: "second", path: "b" },
    { kind: "unverified", code: "codec-binding-missing", message: "first", path: "a" },
  ];
  const ordered = ["a:codec-binding-missing", "b:codec-carrier-mismatch"];

  it("sorts the diagnostics a failed read brings", () => {
    const verdict = runGate(subject(withRead(() => ({ status: "unverified", changeList: null, diagnostics: reversed }))), corpus());
    expect(verdict.cases[0]?.diagnostics.map((one) => `${one.path}:${one.code}`)).toEqual(ordered);
  });

  it("sorts the diagnostics a refused export brings", () => {
    const verdict = runGate(subject(withExport({ status: "refused", diagnostics: reversed })), corpus());
    expect(verdict.cases[0]?.diagnostics.map((one) => `${one.path}:${one.code}`)).toEqual(ordered);
  });
});
