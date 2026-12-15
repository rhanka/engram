// RED `gate-pivot` buffer boundaries (REVIEW-P8-r3 new MAJOR, fixfinal
// family): a detached buffer from the export, the scripted edit or a tamper
// callback closes its case inside the guarded boundary, a shared buffer the
// read scribbles cannot reach the retained original, and BOM or invalid
// UTF-8 bytes are not silently decoded into a verified file.
import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateCodec, GateCorpus, TamperFault } from "../../src/diagram-pivot/gate.js";
import { CHANGE_LIST_FORMAT } from "../../src/diagram-pivot/codes.js";
import { baseline, corpus, subject } from "./gate-fixtures.js";
import { EXACT, MOVE, decode, scriptMove, tamperWith } from "./gate-file.js";
import { plant } from "./gate-plant.js";

const DIAG = { kind: "unverified", code: "codec-carrier-mismatch", message: "planted", path: "file" };

function withRead(read: () => unknown): GateCodec {
  const planted = plant();
  return { exportFiles: planted.port.exportFiles, importFile: read as unknown as GateCodec["importFile"] };
}

function list(changes: unknown): unknown {
  return { format: CHANGE_LIST_FORMAT, codec: EXACT, baselines: [baseline()], changes };
}

/** A `Uint8Array` whose buffer was detached: every read of its bytes throws. */
function detachedBytes(): Uint8Array {
  const buffer = new ArrayBuffer(8);
  const bytes = new Uint8Array(buffer);
  bytes.fill(65);
  structuredClone(buffer, { transfer: [buffer] });
  return bytes;
}

function bomPrefixed(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(bytes, 3);
  return out;
}

/** The planted bytes with one invalid UTF-8 byte inside an ignored note. */
function invalidUtf8(bytes: Uint8Array): Uint8Array {
  const text = new TextDecoder().decode(bytes);
  const encoder = new TextEncoder();
  const head = encoder.encode(`${text.slice(0, -1)},"note":"`);
  const tail = encoder.encode('"}');
  const out = new Uint8Array(head.length + 1 + tail.length);
  out.set(head);
  out.set([0xff], head.length);
  out.set(tail, head.length + 1);
  return out;
}

describe("gate-pivot: detached buffers close the case, never throw (r3 MAJOR)", () => {
  it("r3_detached_script_bytes fails G2 when the scripted edit returns detached bytes", () => {
    const read = () => ({ status: "changed", changeList: list([MOVE]), diagnostics: [] });
    const scripted: GateCorpus = corpus({ script: { bytes: () => detachedBytes(), changes: [MOVE] } });
    const verdict = runGate(subject(withRead(read)), scripted);
    expect(verdict.cases[1]?.status).toBe("failed");
  });

  it("r3_detached_tamper_bytes fails G3 when every tampered copy is detached", () => {
    const read = () => ({ status: "unverified", changeList: null, diagnostics: [{ ...DIAG }] });
    const verdict = runGate(subject(withRead(read)), corpus({ tamper: () => detachedBytes() }));
    expect(verdict.cases[2]?.status).toBe("failed");
  });

  it("r3_shared_buffers scribbling reads cannot zero retained script or tamper buffers", () => {
    const planted = plant();
    let scriptRetained: Uint8Array | undefined;
    const tamperRetained: Uint8Array[] = [];
    const port: GateCodec = {
      exportFiles: planted.port.exportFiles,
      importFile: (input) => {
        const read = planted.port.importFile(input);
        input.bytes.fill(0);
        return read;
      },
    };
    const script = {
      bytes: (bytes: Uint8Array): Uint8Array | undefined => {
        const edited = scriptMove(bytes);
        scriptRetained = edited === undefined ? undefined : Buffer.from(edited);
        return scriptRetained;
      },
      changes: [MOVE],
    };
    const tamper = (bytes: Uint8Array, fault: TamperFault): Uint8Array | undefined => {
      const tampered = tamperWith(bytes, fault);
      const retained = tampered === undefined ? undefined : Buffer.from(tampered);
      if (retained !== undefined) tamperRetained.push(retained);
      return retained;
    };
    const verdict = runGate(subject(port), corpus({ script, tamper }));
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("ok");
    expect(decode(scriptRetained!)).not.toBeNull();
    expect(tamperRetained).toHaveLength(3);
    for (const retained of tamperRetained) expect(decode(retained)).not.toBeNull();
  });
});

describe("gate-pivot: BOM and invalid UTF-8 bytes are not silently read (family)", () => {
  it("r3_bom_export_bytes refuses an export prefixed with a byte-order mark", () => {
    const planted = plant();
    const port: GateCodec = {
      exportFiles: (request) => {
        const done = planted.port.exportFiles(request);
        if (done.status !== "ok") return done;
        return { ...done, files: [{ ...done.files[0]!, bytes: bomPrefixed(done.files[0]!.bytes) }] };
      },
      importFile: planted.port.importFile,
    };
    const verdict = runGate(subject(port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.cases[0]?.status).toBe("failed");
  });

  it("r3_invalid_utf8_export_bytes refuses an export with an invalid UTF-8 byte", () => {
    const planted = plant();
    const port: GateCodec = {
      exportFiles: (request) => {
        const done = planted.port.exportFiles(request);
        if (done.status !== "ok") return done;
        return { ...done, files: [{ ...done.files[0]!, bytes: invalidUtf8(done.files[0]!.bytes) }] };
      },
      importFile: planted.port.importFile,
    };
    const verdict = runGate(subject(port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.cases[0]?.status).toBe("failed");
  });
});
