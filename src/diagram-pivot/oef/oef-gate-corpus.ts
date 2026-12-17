// engram.sparx-bridge/0.1 — OEF gate baselines and synthetic/bound corpus
// builders (lot O5 helper). Builds complete projection baselines (including
// metadata, styles, names, definitions, and extensions) and constructs gate
// corpora with structured refusals and never throws. Pure, no I/O.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js";
import { invalid, isRecord } from "../check-internal.js";
import type { PivotDocument } from "../contract-fields.js";
import type { GateCorpus, TamperFault } from "../gate.js";
import { compareCodePoints } from "../order.js";
import type { BaselineBytes, CodecDiagnostic, CodecState } from "../port.js";
import type { Change } from "../port-change.js";
import { resolveSparxIds, type SparxDuplicate } from "../sparx-ids.js";
import { OEF_COVERAGE_ENTRIES, verifyOefCoverage } from "./coverage-oef.js";
import { defaultOefWitnesses, foreignBoundOefXml, semanticProjectionOf, syntheticOefXml, viewProjectionOf, type OefProjectionSidecars } from "./oef-gate-witnesses.js";
import { projectOef } from "./oef-map.js";

export const OEF_GATE_SECTION = "oef-synthetic" as const, OEF_GATE_FRAME = "engram-scene-px/1" as const;
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);

export function oefBaselinesOf(sectionId: string, pivot: PivotDocument, sidecars: OefProjectionSidecars = {}): readonly BaselineBytes[] {
  const safePivot: PivotDocument = {
    ...pivot,
    profiles: Array.isArray(pivot?.profiles) ? pivot.profiles : [],
    elements: Array.isArray(pivot?.elements) ? pivot.elements : [],
    relations: Array.isArray(pivot?.relations) ? pivot.relations : [],
    views: Array.isArray(pivot?.views) ? pivot.views : [],
  };
  const views = [...safePivot.views].sort((a, b) => compareCodePoints(a.view, b.view));
  const semantic = canonicalBytes(semanticProjectionOf(safePivot, sidecars));
  const view = canonicalBytes(viewProjectionOf(safePivot, sidecars));
  const semanticDigest = sha256Hex(semantic), viewDigest = sha256Hex(view), viewId = views[0]?.view ?? "view:none";
  const documentDigest = sha256Hex(canonicalBytes([semanticDigest, viewDigest]));
  return Object.freeze([Object.freeze({ sectionId, viewId, documentDigest, projectionDigest: digestOfPreimage([viewId, viewDigest]), semanticDigest, viewDigest, semantic, view })]);
}

export interface OefCorpusOptions {
  readonly xml?: Uint8Array; readonly state?: CodecState; readonly boundForeignId?: string;
  readonly rows?: readonly string[]; readonly overrides?: Partial<GateCorpus>;
}
export type OefCorpusResult =
  | { readonly status: "ok"; readonly corpus: GateCorpus }
  | { readonly status: "refused"; readonly diagnostics: readonly (CodecDiagnostic | SparxDuplicate)[] };

export function createOefSyntheticCorpus(options: OefCorpusOptions = {}): OefCorpusResult {
  try {
    if (typeof options !== "object" || options === null || Array.isArray(options)) return { status: "refused", diagnostics: [invalid("options", "corpus options must be an object")] };
    const xml = options.xml === undefined ? syntheticOefXml() : options.xml;
    if (!(xml instanceof Uint8Array)) return { status: "refused", diagnostics: [invalid("xml", "corpus xml must be a Uint8Array")] };
    const proj = projectOef(xml, options.state === undefined ? {} : { state: options.state });
    if (proj.status !== "ok") return { status: "refused", diagnostics: proj.diagnostics };
    const firstPlaced = proj.placements.find((p) => Object.keys(p.boxes).length > 0);
    const firstOcc = firstPlaced ? Object.keys(firstPlaced.boxes)[0] : undefined;
    const placedView = firstPlaced ? proj.pivot.views.find((v) => v.view === firstPlaced.view) : undefined;
    const movedNode = placedView?.nodes.find((n) => n.occurrence === firstOcc);
    if (firstPlaced === undefined || firstOcc === undefined || movedNode === undefined) {
      return { status: "refused", diagnostics: [invalid("views", "corpus requires at least one boxed node occurrence")] };
    }
    const box = firstPlaced.boxes[firstOcc]!, movedBox: readonly [number, number, number, number] = [box[0] + 20, box[1] + 5, box[2], box[3]];
    const move: Change = { sectionId: OEF_GATE_SECTION, key: movedNode.occurrence, kind: "moved", ref: movedNode.entity, before: { box }, after: { box: movedBox } };
    const baselines = oefBaselinesOf(OEF_GATE_SECTION, proj.pivot, proj);
    const edit = (written: Uint8Array, fn: (t: string) => string): Uint8Array | undefined => { const t = dec(written), h = fn(t); return h === t ? undefined : enc.encode(h); };
    const tamper = (written: Uint8Array, fault: TamperFault): Uint8Array | undefined => fault === "binding-removed"
      ? (options.boundForeignId === undefined ? undefined : edit(written, (t) => t.split(options.boundForeignId!).join(`${options.boundForeignId}-regen`)))
      : edit(written, (t) => fault === "carrier-stripped"
        ? t.replace(/ version="[0-9a-f]{64}"/, "")
        : t.replace(/version="([0-9a-f])([0-9a-f]{63})"/, (_, h: string, rest: string) => `version="${h === "0" ? "1" : "0"}${rest}"`));
    const rows = options.rows ?? verifyOefCoverage(OEF_COVERAGE_ENTRIES, defaultOefWitnesses()).verified;
    const reqState = options.state === undefined ? {} : { state: proj.state };
    const corpus: GateCorpus = {
      rows, baselines, tamper, ...(options.state === undefined ? {} : { state: proj.state }),
      request: { codec: "oef", ...reqState, diagrams: { [OEF_GATE_SECTION]: { envelope: { pivot: proj.pivot, model: proj.model, placements: proj.placements, styles: proj.styles, propertyDefinitions: proj.propertyDefinitions, names: proj.names, extensions: proj.extensions }, ranks: [], frame: OEF_GATE_FRAME } } },
      script: { bytes: (w) => edit(w, (t) => t.replace(new RegExp(`(<(?:bounds|node)\\b[^>]*\\bx=)"${box[0]}"([^>]*\\by=)"${box[1]}"`), `$1"${movedBox[0]}"$2"${movedBox[1]}"`)), changes: [move] },
      ...(isRecord(options.overrides) ? options.overrides : {}),
    };
    return { status: "ok", corpus };
  } catch { return { status: "refused", diagnostics: [invalid("", "failed to construct OEF synthetic corpus")] }; }
}

export function buildOefBoundCorpus(overrides: Partial<GateCorpus> = {}): OefCorpusResult {
  const init = resolveSparxIds({ expect: { codec: "oef", version: "0.1.0" }, presented: [] });
  if (init.status !== "ok") return { status: "refused", diagnostics: init.diagnostics };
  return createOefSyntheticCorpus({ xml: foreignBoundOefXml(), state: init.state, boundForeignId: "foreign-host", overrides });
}

export function buildOefSyntheticCorpus(overrides: Partial<GateCorpus> = {}): GateCorpus {
  const built = createOefSyntheticCorpus({ overrides });
  return built.status === "ok" ? built.corpus : { rows: [], baselines: [], request: { codec: "oef", diagrams: {} } };
}
