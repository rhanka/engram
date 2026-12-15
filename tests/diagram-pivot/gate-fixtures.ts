// The neutral corpus the formal gate runs on (P8): one section, two entities and
// one view, with the texts the read must return. The fake file lives in
// `gate-file.ts`; P8 proves the gate, not a codec (r5 §8, level 1).
import type { GateCodec, GateCorpus, GateSubject } from "../../src/diagram-pivot/gate.js";
import type { BaselineBytes, CodecDescriptor, CodecDirection, CodecRequest, PivotClass } from "../../src/diagram-pivot/port.js";
import { EXACT, MOVE, ROWS, SEMANTIC, SECTION, VIEW, VIEW_TEXT, scriptMove, tamperWith } from "./gate-file.js";
import { SEMANTIC_DIGEST, VIEW_DIGEST } from "./gate-file.js";

const DOC = "1".repeat(64);
const PROJECTION = "2".repeat(64);

export function baseline(overrides: Partial<BaselineBytes> = {}): BaselineBytes {
  return {
    sectionId: SECTION,
    viewId: VIEW,
    documentDigest: DOC,
    projectionDigest: PROJECTION,
    semanticDigest: SEMANTIC_DIGEST,
    viewDigest: VIEW_DIGEST,
    semantic: SEMANTIC,
    view: VIEW_TEXT,
    ...overrides,
  };
}

export function request(): CodecRequest {
  return {
    codec: EXACT,
    diagrams: { [SECTION]: { envelope: { format: "engram.diagram-pivot/0.1.0" }, ranks: [], frame: "engram-scene-px/1" } },
  };
}

export interface SubjectOptions {
  readonly pivot?: PivotClass;
  readonly directions?: readonly CodecDirection[];
  readonly ontology?: readonly string[];
  readonly id?: string;
}

export function subject(port: GateCodec, options: SubjectOptions = {}): GateSubject {
  const descriptor: CodecDescriptor = {
    id: options.id ?? EXACT,
    name: "Planted fake codec",
    version: "0.1.0",
    contract: "engram.codec-port/0.1",
    directions: options.directions ?? ["export", "import"],
    needsShapes: false,
    pivot: options.pivot ?? "full",
    graphical: "native",
    repeats: false,
  };
  return { descriptor, ontology: options.ontology ?? ROWS, codec: port };
}

export function corpus(overrides: Partial<GateCorpus> = {}): GateCorpus {
  return {
    rows: ROWS,
    request: request(),
    baselines: [baseline()],
    script: { bytes: scriptMove, changes: [MOVE] },
    tamper: tamperWith,
    ...overrides,
  };
}
