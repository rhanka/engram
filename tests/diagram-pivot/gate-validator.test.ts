// RED `gate-pivot` deep closure (REVIEW-P8-r2 B1, M1): port results are
// discriminated unions validated field by field, no extra key anywhere.
// Anything else is a closed malformed verdict, never tamper detection.
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateCodec, GateVerdict } from "../../src/diagram-pivot/gate.js";
import { CHANGE_LIST_FORMAT } from "../../src/diagram-pivot/codes.js";
import type { Diags } from "../../src/diagram-pivot/port.js";
import { baseline, corpus, subject } from "./gate-fixtures.js";
import { EXACT, MOVE, STATE } from "./gate-file.js";
import { plant } from "./gate-plant.js";

function withRead(read: () => unknown): GateCodec {
  const planted = plant();
  return { exportFiles: planted.port.exportFiles, importFile: read as unknown as GateCodec["importFile"] };
}

function list(changes: unknown, baselines: unknown = [baseline()]): unknown {
  return { format: CHANGE_LIST_FORMAT, codec: EXACT, baselines, changes };
}

function codes(verdict: GateVerdict): readonly string[] {
  return verdict.diagnostics.map((entry) => `${entry.path ?? ""}:${entry.code}`);
}

function sparse<T>(items: readonly T[]): T[] {
  const out: T[] = [];
  out.length = items.length + 1;
  items.forEach((item, index) => { out[index] = item; });
  return out;
}

/** A clean read whose list piece is `value`: G1 must close it as malformed. */
function malformedList(value: unknown): GateVerdict {
  return runGate(subject(withRead(() => ({ status: "clean", changeList: value, diagnostics: [] }))), corpus());
}

describe("gate-pivot: a verified read is validated field by field (B1)", () => {
  it("accepts a closed clean list (control)", () => {
    const verdict = malformedList(list([]));
    expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "passed" });
  });

  it("refuses changes [null] as malformed, not as a change", () => {
    const verdict = malformedList(list([null]));
    expect(verdict.cases[0]?.status).toBe("failed");
    expect(codes(verdict)).toContain("changeList:codec-input-invalid");
  });

  it("refuses a change record carrying an extra key", () => {
    const verdict = malformedList(list([{ ...MOVE, extra: 1 }]));
    expect(verdict.cases[0]?.status).toBe("failed");
    expect(codes(verdict)).toContain("changeList:codec-input-invalid");
    expect(verdict.cases[0]?.changes).toBeUndefined();
  });

  it("refuses a moved change whose box is not four finite numbers", () => {
    const verdict = malformedList(list([{ ...MOVE, after: { box: [30, 25, 100] } }]));
    expect(codes(verdict)).toContain("changeList:codec-input-invalid");
  });

  it("refuses sparse changes, sparse baselines and a sparse diagnostics list", () => {
    expect(codes(malformedList(list(sparse([MOVE]))))).toContain("changeList:codec-input-invalid");
    expect(codes(malformedList(list([], sparse([baseline()]))))).toContain("changeList:codec-input-invalid");
    const hole: unknown[] = [];
    hole.length = 1;
    const verdict = runGate(subject(withRead(() => ({ status: "unverified", changeList: null, diagnostics: hole }))), corpus());
    expect(verdict.cases[2]?.status).toBe("failed");
  });
});

describe("gate-pivot: diagnostics are closed kind and code pairs (B1)", () => {
  const BAD: readonly (readonly [string, unknown])[] = [
    ["an unknown kind", { kind: "bogus", code: "codec-carrier-mismatch", message: "x" }],
    ["an unknown code", { kind: "unverified", code: "bogus-code", message: "x" }],
    ["a kind that is not the code's", { kind: "refused", code: "codec-carrier-mismatch", message: "x" }],
    ["a diagnostic with an extra key", { kind: "unverified", code: "codec-carrier-mismatch", message: "x", extra: 1 }],
    ["a diagnostic that is null", null],
  ];

  it("fails G1 and G3 (never detection) on a diagnostic outside the inventories", () => {
    for (const [label, entry] of BAD) {
      const verdict = runGate(subject(withRead(() => ({ status: "unverified", changeList: null, diagnostics: [entry] }))), corpus());
      expect(verdict.cases[0]?.status, label).toBe("failed");
      expect(verdict.cases[2]?.status, label).toBe("failed");
      expect(codes(verdict), label).toContain("tamper.binding-removed:codec-input-invalid");
    }
  });
});

describe("gate-pivot: the import union is closed by status (M1)", () => {
  it("fails G3 on {status: unverified, changeList: {}, diagnostics: []}", () => {
    const verdict = runGate(subject(withRead(() => ({ status: "unverified", changeList: {}, diagnostics: [] }))), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.cases[2]?.status).toBe("failed");
    expect(codes(verdict)).toContain("tamper.binding-removed:codec-input-invalid");
  });

  it("fails G1 on an unverified read carrying a list, and on an extra top-level key", () => {
    const withList = runGate(subject(withRead(() => ({ status: "unverified", changeList: list([]), diagnostics: [] }))), corpus());
    expect(withList.cases[0]?.status).toBe("failed");
    const extra = runGate(subject(withRead(() => ({ status: "clean", changeList: list([]), diagnostics: [], extra: 1 }))), corpus());
    expect(extra.cases[0]?.status).toBe("failed");
    expect(codes(extra)).toContain(":codec-input-invalid");
  });

  it("fails G1 on a verified read whose list format is not the closed one", () => {
    const verdict = malformedList({ format: "bogus", codec: EXACT, baselines: [baseline()], changes: [] });
    expect(codes(verdict)).toContain("changeList:codec-input-invalid");
  });
});

describe("gate-pivot: an export result is validated field by field (B1)", () => {
  it("refuses an ok export missing its report, and one with an unclosed file", () => {
    const planted = plant();
    const bytes = planted.port.exportFiles(corpus().request);
    if (bytes.status !== "ok") throw new Error("planted export");
    const cases: readonly (readonly [string, unknown])[] = [
      ["no report", { status: "ok", files: bytes.files, state: STATE }],
      ["a file with an extra key", { status: "ok", files: [{ ...bytes.files[0], extra: 1 }], state: STATE, report: bytes.report }],
      ["a state missing its digest", { status: "ok", files: bytes.files, state: { codec: EXACT, version: "0.1.0", payload: "{}" }, report: bytes.report }],
    ];
    for (const [label, value] of cases) {
      const port: GateCodec = {
        exportFiles: (() => value) as unknown as GateCodec["exportFiles"],
        importFile: planted.port.importFile,
      };
      const verdict = runGate(subject(port), corpus());
      expect(verdict.status, label).toBe("refused");
      expect(verdict.cases[0]?.status, label).toBe("failed");
    }
  });

  it("keeps the planted codec's own closed results passing (control)", () => {
    const verdict = runGate(subject(plant().port), corpus());
    expect(verdict.status).toBe("ok");
  });
});

describe("gate-pivot: a genuine closed unverified read still detects (control)", () => {
  it("passes G3 on a closed diagnostic pair", () => {
    const diagnostics: Diags = [{ kind: "unverified", code: "codec-carrier-mismatch", message: "planted", path: "file" }];
    const read = () => ({ status: "unverified", changeList: null, diagnostics });
    expect(runGate(subject(withRead(read)), corpus()).cases[2]).toMatchObject({ case: "G3", status: "passed" });
  });

});
