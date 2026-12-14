// Planted fake codecs for the formal gate (P8): the smallest write and read the
// gate calls, over the fake file of `gate-file.ts`. No real format, no customer
// content: P8 proves the gate, not a codec (NOTE-diagram-pivot.r5.md §8).
import { CHANGE_LIST_FORMAT } from "../../src/diagram-pivot/codes.js";
import type { GateCodec } from "../../src/diagram-pivot/gate.js";
import type { CodecState, Diags, Refused } from "../../src/diagram-pivot/port.js";
import type { Change, ImportResult } from "../../src/diagram-pivot/port-change.js";
import type { ExportDone } from "../../src/diagram-pivot/port-surface.js";
import { BOX_ALPHA, KEY_ALPHA, MOVE, STATE, bodyOf, decode, digestOf, encode } from "./gate-file.js";
import type { Body } from "./gate-file.js";
import { baseline } from "./gate-fixtures.js";
import type { BaselineBytes } from "../../src/diagram-pivot/port.js";

function unverified(code: "codec-binding-missing" | "codec-carrier-mismatch" | "codec-carrier-missing" | "codec-read-malformed", path: string): ImportResult {
  const diagnostics: Diags = [{ kind: "unverified", code, message: `planted ${code}`, path }];
  return { status: "unverified", changeList: null, diagnostics };
}

function readBody(body: Body, codec: string): ImportResult {
  const moved = (body.boxes[KEY_ALPHA] ?? []).join(",") !== BOX_ALPHA.join(",");
  const changes: readonly Change[] = moved ? [MOVE] : [];
  const baselines: readonly BaselineBytes[] = [baseline({
    semantic: body.semantic,
    view: body.view,
    semanticDigest: body.digests.semantic,
    viewDigest: body.digests.view,
    documentDigest: body.digests.document,
    projectionDigest: body.digests.projection,
  })];
  const changeList = { format: CHANGE_LIST_FORMAT, codec, baselines, changes };
  return { status: moved ? "changed" : "clean", changeList, diagnostics: [] };
}

export interface PlantOptions {
  readonly dropType?: boolean;
  readonly dropCarrier?: boolean;
  readonly needsState?: boolean;
  readonly blind?: boolean;
  readonly throws?: "export" | "import";
}

export interface Planted {
  readonly port: GateCodec;
  readonly writes: () => number;
  readonly reads: () => number;
  readonly applied: () => number;
  /** Only a caller that applies a change calls this; the gate never does. */
  readonly apply: (changes: readonly Change[]) => number;
  readonly stored: () => Uint8Array | undefined;
}

export function plant(options: PlantOptions = {}): Planted {
  let writes = 0;
  let reads = 0;
  let applied = 0;
  let stored: Uint8Array | undefined;
  const port: GateCodec = {
    exportFiles(): Refused | ExportDone {
      writes += 1;
      if (options.throws === "export") throw new Error("planted export");
      const body = bodyOf(options.dropType === true);
      if (options.dropCarrier === true) body.carrier = false;
      stored = encode(body);
      return {
        status: "ok",
        files: [{ name: "fake.json", mediaType: "application/json", bytes: stored }],
        state: STATE,
        report: { formalPivot: "full", fit: "not-applicable", dispositions: [] },
      };
    },
    importFile(input: { codec: string; bytes: Uint8Array; state?: CodecState }): ImportResult {
      reads += 1;
      if (options.throws === "import") throw new Error("planted import");
      if (options.needsState === true && input.state === undefined) return unverified("codec-binding-missing", "state");
      const body = decode(input.bytes);
      if (body === null) return unverified("codec-read-malformed", "file");
      if (options.blind !== true) {
        if (!body.carrier) return unverified("codec-carrier-missing", "carrier");
        if (body.digests.semantic !== digestOf(body.semantic)) return unverified("codec-carrier-mismatch", "digests");
        if (!body.ledger) return unverified("codec-binding-missing", "ledger");
      }
      return readBody(body, input.codec);
    },
  };
  return {
    port,
    writes: () => writes,
    reads: () => reads,
    applied: () => applied,
    apply(changes) {
      applied += changes.length;
      return applied;
    },
    stored: () => stored,
  };
}
