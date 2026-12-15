// RED `gate-pivot` hostile results (REVIEW-P8-r3 B1, M1, new detached MAJOR,
// fixfinal family): a codec result carrying hidden or symbol own keys, an
// accessor that changes its answer between validation and use, a detached
// buffer, or BOM / invalid UTF-8 bytes must close the verdict, never pass
// validation and never throw out of the gate.
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateCodec, GateVerdict } from "../../src/diagram-pivot/gate.js";
import { CHANGE_LIST_FORMAT } from "../../src/diagram-pivot/codes.js";
import { baseline, corpus, subject } from "./gate-fixtures.js";
import { EXACT, STATE, decode, digestOf } from "./gate-file.js";
import { plant } from "./gate-plant.js";

const DIAG = { kind: "unverified", code: "codec-carrier-mismatch", message: "planted", path: "file" };

function withRead(read: () => unknown): GateCodec {
  const planted = plant();
  return { exportFiles: planted.port.exportFiles, importFile: read as unknown as GateCodec["importFile"] };
}

function withExport(exportFiles: GateCodec["exportFiles"]): GateCodec {
  return { exportFiles, importFile: plant().port.importFile };
}

function list(changes: unknown, baselines: unknown = [baseline()]): unknown {
  return { format: CHANGE_LIST_FORMAT, codec: EXACT, baselines, changes };
}

function codes(verdict: GateVerdict): readonly string[] {
  return verdict.diagnostics.map((entry) => `${entry.path ?? ""}:${entry.code}`);
}

/** A `Uint8Array` whose buffer was detached: every read of its bytes throws. */
function detachedBytes(): Uint8Array {
  const buffer = new ArrayBuffer(8);
  const bytes = new Uint8Array(buffer);
  bytes.fill(65);
  structuredClone(buffer, { transfer: [buffer] });
  return bytes;
}

describe("gate-pivot: hidden own keys cannot pass validation (r3 B1)", () => {
  it("r3_b1_nonenum_every_diagnostics refuses [null] with a lying own every", () => {
    const diagnostics: unknown[] = [null];
    Object.defineProperty(diagnostics, "every", { value: () => true });
    const verdict = runGate(subject(withRead(() => ({ status: "unverified", changeList: null, diagnostics }))), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.cases[2]?.status).toBe("failed");
    expect(codes(verdict)).toContain("tamper.binding-removed:codec-input-invalid");
  });

  it("r3_b1_symbol_diagnostic refuses a diagnostic carrying a symbol key", () => {
    const diagnostic: Record<string | symbol, unknown> = { ...DIAG };
    diagnostic[Symbol("extra")] = 1;
    const verdict = runGate(subject(withRead(() => ({ status: "unverified", changeList: null, diagnostics: [diagnostic] }))), corpus());
    expect(verdict.cases[2]?.status).toBe("failed");
    expect(codes(verdict)).toContain("tamper.binding-removed:codec-input-invalid");
  });

  it("r3_b1_nonenum_top_level_extra refuses a clean read with a hidden key", () => {
    const result: Record<string, unknown> = { status: "clean", changeList: list([]), diagnostics: [] };
    Object.defineProperty(result, "extra", { value: 1 });
    const verdict = runGate(subject(withRead(() => result)), corpus());
    expect(verdict.cases[0]?.status).toBe("failed");
    expect(codes(verdict)).toContain(":codec-input-invalid");
    expect(verdict.cases[0]?.changes).toBeUndefined();
  });

  it("r3_b1_changes_nonenum_every refuses changes [null] with a lying own every", () => {
    const changes: unknown[] = [null];
    Object.defineProperty(changes, "every", { value: () => true });
    const verdict = runGate(subject(withRead(() => ({ status: "clean", changeList: list(changes), diagnostics: [] }))), corpus());
    expect(codes(verdict)).toContain("changeList:codec-input-invalid");
    expect(verdict.cases[0]?.changes).toBeUndefined();
  });
});

describe("gate-pivot: an accessor cannot change its answer after validation (r3 M1)", () => {
  it("r3_m1_accessor_status refuses a tamper read clean at validation, unverified at use", () => {
    const planted = plant();
    const read = (input: Parameters<GateCodec["importFile"]>[0]): unknown => {
      const body = decode(input.bytes);
      const tampered = body !== null && (!body.carrier || !body.ledger || body.digests.semantic !== digestOf(body.semantic));
      if (!tampered) return planted.port.importFile(input);
      let reads = 0;
      const result: Record<string, unknown> = { changeList: list([]), diagnostics: [] };
      Object.defineProperty(result, "status", {
        enumerable: true,
        get: () => {
          reads += 1;
          return reads <= 3 ? "clean" : "unverified";
        },
      });
      return result;
    };
    const port: GateCodec = { exportFiles: planted.port.exportFiles, importFile: read as unknown as GateCodec["importFile"] };
    const verdict = runGate(subject(port), corpus());
    expect(verdict.cases[2]?.status).toBe("failed");
    expect(codes(verdict)).toContain("tamper.binding-removed:codec-input-invalid");
  });
});

describe("gate-pivot: detached buffers close the case, never throw (r3 MAJOR)", () => {
  it("r3_detached_export_bytes refuses an export whose file bytes are detached", () => {
    const planted = plant();
    const port = withExport((request) => {
      const done = planted.port.exportFiles(request);
      if (done.status !== "ok") return done;
      return { ...done, files: [{ ...done.files[0]!, bytes: detachedBytes() }] };
    });
    const verdict = runGate(subject(port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.cases[0]?.status).toBe("failed");
    expect(codes(verdict)).toContain(":codec-input-invalid");
    expect(verdict.cases.slice(1).map((one) => one.status)).toEqual(["absent", "absent"]);
  });

  it("r3_detached_accessor_bytes refuses bytes that detach between validation and use", () => {
    const planted = plant();
    const port = withExport((request) => {
      const done = planted.port.exportFiles(request);
      if (done.status !== "ok") return done;
      const detached = detachedBytes();
      let reads = 0;
      const file: Record<string, unknown> = { name: "fake.json", mediaType: "application/json" };
      Object.defineProperty(file, "bytes", {
        enumerable: true,
        get: () => {
          reads += 1;
          return reads === 1 ? done.files[0]!.bytes : detached;
        },
      });
      return { status: "ok", files: [file], state: STATE, report: done.report };
    });
    const verdict = runGate(subject(port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.cases[0]?.status).toBe("failed");
    expect(codes(verdict)).toContain("files:codec-input-invalid");
  });
});
