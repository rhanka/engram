// RED `gate-pivot` byte isolation (REVIEW-P8-fixr1 M3): every case receives its
// own copy of the bytes the codec exported, so a scripted edit or a tamper
// callback that writes through its argument cannot reach the original file, the
// next case, or the next fault (r2 §4: G2 reports, never applies).
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateCodec, TamperFault } from "../../src/diagram-pivot/gate.js";
import { corpus, subject } from "./gate-fixtures.js";
import { BOX_ALPHA, KEY_ALPHA, MOVE, decode, scriptMove, storedBody, tamperWith } from "./gate-file.js";
import { plant } from "./gate-plant.js";

/** The scripted move, but the callback also scribbles over the buffer it got. */
function scribblingScript(bytes: Uint8Array): Uint8Array | undefined {
  const edited = scriptMove(bytes);
  bytes.fill(0);
  return edited;
}

/** One planted fault, then the buffer the callback was handed is destroyed. */
function scribblingTamper(bytes: Uint8Array, fault: TamperFault): Uint8Array | undefined {
  const tampered = tamperWith(bytes, fault);
  bytes.fill(0);
  return tampered;
}

describe("gate-pivot: G2 owns the bytes it edits (M3)", () => {
  it("keeps the export, G1 and G3 out of a scripted edit's reach", () => {
    const planted = plant();
    const verdict = runGate(subject(planted.port), corpus({ script: { bytes: scribblingScript, changes: [MOVE] } }));
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("ok");
    expect(verdict.cases.map((one) => one.status)).toEqual(["passed", "passed", "passed"]);
    expect(verdict.cases[1]?.changes).toEqual([MOVE]);
    // The exported bytes still hold the box the codec wrote: nothing wrote through.
    expect(storedBody(planted.stored())?.boxes).toMatchObject({ [KEY_ALPHA]: BOX_ALPHA });
  });
});

describe("gate-pivot: G3 owns every tampered copy (M3)", () => {
  it("hands each fault a whole copy of the written file", () => {
    const seen: string[] = [];
    const tamper = (bytes: Uint8Array, fault: TamperFault): Uint8Array | undefined => {
      seen.push(`${fault}:${decode(bytes) === null ? "lost" : "whole"}`);
      return scribblingTamper(bytes, fault);
    };
    const verdict = runGate(subject(plant().port), corpus({ tamper }));
    expect(seen).toEqual(["binding-removed:whole", "carrier-stripped:whole", "digest-altered:whole"]);
    expect(verdict.cases[2]).toMatchObject({ case: "G3", status: "passed" });
  });

  it("copies a Buffer-backed export so scribbling callbacks cannot zero it", () => {
    const planted = plant();
    let exportedBytes: Uint8Array | undefined;
    const port: GateCodec = {
      exportFiles: (request) => {
        const done = planted.port.exportFiles(request);
        if (done.status !== "ok") return done;
        exportedBytes = Buffer.from(done.files[0]!.bytes);
        return { ...done, files: [{ ...done.files[0]!, bytes: exportedBytes }] };
      },
      importFile: planted.port.importFile,
    };
    const scribbleScript = { bytes: scribblingScript, changes: [MOVE] };
    const verdict = runGate(subject(port), corpus({ script: scribbleScript, tamper: scribblingTamper }));
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("ok");
    expect(decode(exportedBytes!)).not.toBeNull();
    expect(storedBody(exportedBytes)?.boxes).toMatchObject({ [KEY_ALPHA]: BOX_ALPHA });
  });

  it("keeps a read that writes through its input from disarming the next case", () => {
    const planted = plant();
    const whole: boolean[] = [];
    const port: GateCodec = {
      exportFiles: planted.port.exportFiles,
      importFile: (input) => {
        whole.push(decode(input.bytes) !== null);
        const read = planted.port.importFile(input);
        input.bytes.fill(0);
        return read;
      },
    };
    const verdict = runGate(subject(port), corpus());
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("ok");
    expect(whole.every((one) => one)).toBe(true);
    expect(whole).toHaveLength(5);
  });
});
