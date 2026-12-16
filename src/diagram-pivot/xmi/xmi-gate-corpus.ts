// engram.sparx-bridge/0.1 — XMI gate baselines and synthetic/bound corpus
// builders (lot M6 helper). Baselines pin the complete admitted projection
// (header, semantics, views, placements, routing, extensions); the corpus
// carries structured refusals and never throws. The stateless-read corpus
// admits at build time to obtain bindings so the writer can restore tool
// identifiers, but the gate read itself carries no state. Pure, no I/O.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js";
import { invalid, isRecord } from "../check-internal.js";
import type { GateCorpus, TamperFault } from "../gate.js";
import type { MetadataBindings } from "../metadata-bind.js";
import { compareCodePoints } from "../order.js";
import type { BaselineBytes, CodecDiagnostic, CodecState } from "../port.js";
import type { Change } from "../port-change.js";
import { resolveSparxIds, type SparxDuplicate } from "../sparx-ids.js";
import type { XmiAdmitResult } from "./xmi-admit.js";
import type { XmiAdmitDiagnostic } from "./xmi-admit-metadata.js";
import { admitXmi } from "./xmi-admit.js";
import { XMI_PROFILE_ID, type XmiGateProfile } from "./xmi-gate-types.js";
import { headerOf, semanticProjectionOf, viewProjectionOf, type XmiSnapshotInput } from "./xmi-gate-snapshots.js";
import { syntheticXmiArchiXml, syntheticXmiErdXml } from "./xmi-gate-witnesses.js";
import { projectXmiArchi } from "./xmi-map-archi.js";
import { projectXmiErd } from "./xmi-map-erd.js";
import { XMI_ARCHI_COVERAGE_ENTRIES, XMI_ERD_COVERAGE_ENTRIES, verifyXmiCoverage } from "./coverage-xmi.js";
import { defaultXmiWitnesses } from "./xmi-gate-coverage-witnesses.js";

export interface XmiGateEnvelope extends XmiSnapshotInput { readonly bindings?: MetadataBindings }
export const XMI_GATE_FRAME = "engram-scene-px/1" as const;
export const xmiGateSection = (profile: XmiGateProfile): string => `xmi-${profile}-synthetic`;
export const XMI_ARCHI_BOUND_ID = "GUID-C1" as const;
export const XMI_ERD_BOUND_ID = "GUID-CUST" as const;
const BOUND_ID: Record<XmiGateProfile, string> = { archimate: XMI_ARCHI_BOUND_ID, erd: XMI_ERD_BOUND_ID };
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);

export function xmiBaselinesOf(sectionId: string, input: XmiSnapshotInput): readonly BaselineBytes[] {
  const safe: XmiSnapshotInput = {
    elements: Array.isArray(input?.elements) ? input.elements : [],
    relations: Array.isArray(input?.relations) ? input.relations : [],
    views: Array.isArray(input?.views) ? input.views : [],
    placements: Array.isArray(input?.placements) ? input.placements : [],
    routing: isRecord(input?.routing) ? input.routing : {},
    metadata: Array.isArray(input?.metadata) ? input.metadata : [],
    holder: input?.holder, snapshotHolder: input?.snapshotHolder, tool: input?.tool ?? "", exporterVersion: input?.exporterVersion ?? "",
  };
  const views = [...safe.views].sort((a, b) => compareCodePoints(a.view, b.view));
  const semantic = canonicalBytes(semanticProjectionOf(safe)), view = canonicalBytes(viewProjectionOf(safe, false));
  const semanticDigest = sha256Hex(semantic), viewDigest = sha256Hex(view), viewId = views[0]?.view ?? "view:none";
  const documentDigest = sha256Hex(canonicalBytes([semanticDigest, viewDigest]));
  return Object.freeze([Object.freeze({ sectionId, viewId, documentDigest, projectionDigest: digestOfPreimage([viewId, viewDigest]), semanticDigest, viewDigest, semantic, view })]);
}

export interface XmiCorpusOptions {
  readonly xml?: Uint8Array; readonly state?: CodecState; readonly boundForeignId?: string;
  readonly rows?: readonly string[]; readonly overrides?: Partial<GateCorpus>;
}
export type XmiCorpusResult =
  | { readonly status: "ok"; readonly corpus: GateCorpus }
  | { readonly status: "refused"; readonly diagnostics: readonly (CodecDiagnostic | SparxDuplicate | XmiAdmitDiagnostic)[] };

type OkAdm = Extract<XmiAdmitResult, { status: "ok" }>;
type AnyProj = ReturnType<typeof projectXmiArchi> | ReturnType<typeof projectXmiErd>;

function projectOf(profile: XmiGateProfile, adm: OkAdm): AnyProj {
  return profile === "archimate" ? projectXmiArchi(adm) : projectXmiErd(adm);
}

export function createXmiSyntheticCorpus(profile: XmiGateProfile, options: XmiCorpusOptions = {}): XmiCorpusResult {
  try {
    const optXml = options.xml, optState = options.state, optBound = options.boundForeignId;
    const optRows = options.rows, optOverrides = options.overrides;
    if (!isRecord(options) || Array.isArray(options)) return { status: "refused", diagnostics: [invalid("options", "corpus options must be an object")] };
    const xml = optXml === undefined
      ? (profile === "archimate" ? syntheticXmiArchiXml() : syntheticXmiErdXml(optState === undefined))
      : optXml;
    if (!(xml instanceof Uint8Array)) return { status: "refused", diagnostics: [invalid("xml", "corpus xml must be a Uint8Array")] };
    const init = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
    if (init.status !== "ok") return { status: "refused", diagnostics: init.diagnostics };
    const adm = admitXmi(xml, { state: optState ?? init.state });
    if (adm.status !== "ok") return { status: "refused", diagnostics: adm.diagnostics };
    const proj = projectOf(profile, adm);
    if (proj.status !== "ok") return { status: "refused", diagnostics: proj.diagnostics };
    const sectionId = xmiGateSection(profile);
    const placed = proj.placements.find((p) => Object.values(p.placements).some((v) => "box" in v));
    const occ = placed ? Object.keys(placed.placements).find((k) => "box" in placed.placements[k]!) : undefined;
    const box = occ !== undefined && placed !== undefined ? (placed.placements[occ] as { box: readonly number[] }).box : undefined;
    const view = occ === undefined ? undefined : proj.views.find((v) => v.view === placed!.view);
    const node = view?.nodes.find((n) => n.occurrence === occ);
    if (placed === undefined || occ === undefined || box === undefined || node === undefined) {
      return { status: "refused", diagnostics: [invalid("views", "corpus requires at least one boxed node occurrence")] };
    }
    // The script rewrites Left/Top only, so Right/Bottom stay and the box shrinks.
    const movedBox: readonly [number, number, number, number] = [box[0]! + 20, box[1]! + 5, box[2]! - 20, box[3]! - 5];
    const move: Change = { sectionId, key: occ, kind: "moved", ref: node.entity, before: { box: box as typeof movedBox }, after: { box: movedBox } };
    const header = headerOf(adm.root);
    const plainAdm = optState === undefined ? admitXmi(xml) : adm;
    const envelope: XmiGateEnvelope = {
      elements: proj.elements, relations: proj.relations, views: proj.views, placements: proj.placements,
      routing: proj.routing, metadata: proj.metadata, holder: adm.holder,
      snapshotHolder: plainAdm.status === "ok" ? plainAdm.holder : adm.holder,
      tool: adm.target.tool, exporterVersion: header.exporterVersion,
      ...(adm.bindings === undefined ? {} : { bindings: adm.bindings }),
    };
    const baselines = xmiBaselinesOf(sectionId, envelope);
    const edit = (written: Uint8Array, fn: (t: string) => string): Uint8Array | undefined => { const t = dec(written), h = fn(t); return h === t ? undefined : enc.encode(h); };
    const boundId = optBound;
    const tamper = (written: Uint8Array, fault: TamperFault): Uint8Array | undefined => fault === "binding-removed"
      ? (boundId === undefined ? undefined : edit(written, (t) => t.split(boundId).join(`${boundId}-regen`)))
      : edit(written, (t) => fault === "carrier-stripped"
        ? t.replace(/ name="[0-9a-f]{64}"/, "")
        : t.replace(/name="([0-9a-f])([0-9a-f]{63})"/, (_m, h, rest) => `name="${h === "0" ? "1" : "0"}${rest}"`));
    const entries = profile === "archimate" ? XMI_ARCHI_COVERAGE_ENTRIES : XMI_ERD_COVERAGE_ENTRIES;
    const rows = optRows ?? verifyXmiCoverage(profile, entries, defaultXmiWitnesses(profile)).verified;
    const corpus: GateCorpus = {
      rows, baselines, tamper,
      ...(optState === undefined || adm.state === undefined ? {} : { state: adm.state }),
      request: {
        codec: "xmi", ...(optState === undefined || adm.state === undefined ? {} : { state: adm.state }),
        diagrams: { [sectionId]: { envelope, ranks: [], frame: XMI_GATE_FRAME } },
      },
      script: { bytes: (w) => edit(w, (t) => t.replace(new RegExp(`(<element[^>]*geometry="Left=)${box[0]!}(;Top=)${box[1]!}(;)`), `$1${movedBox[0]}$2${movedBox[1]}$3`)), changes: [move] },
      ...(optOverrides ?? {}),
    };
    return { status: "ok", corpus };
  } catch { return { status: "refused", diagnostics: [invalid("", "failed to construct XMI synthetic corpus")] }; }
}

export function buildXmiBoundCorpus(profile: XmiGateProfile, overrides: Partial<GateCorpus> = {}): XmiCorpusResult {
  const init = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
  if (init.status !== "ok") return { status: "refused", diagnostics: init.diagnostics };
  return createXmiSyntheticCorpus(profile, { state: init.state, boundForeignId: BOUND_ID[profile], overrides });
}

export function buildXmiSyntheticCorpus(profile: XmiGateProfile, overrides: Partial<GateCorpus> = {}): GateCorpus {
  const built = createXmiSyntheticCorpus(profile, { overrides });
  return built.status === "ok" ? built.corpus : { rows: [], baselines: [], request: { codec: "xmi", diagrams: {} } };
}

export { XMI_PROFILE_ID };
