// engram.sparx-bridge/0.1 — OEF gate port adapter and synthetic corpus helper
// (lot O5). Adapts projectOef/writeOef to the shared GateCodec surface so
// runGate executes G1 (round trip), G2 (byte isolation / scripted edit) and G3
// (tamper detection) with no re-implemented gate engine. Pure, no I/O.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js";
import { CHANGE_LIST_FORMAT, CODEC_DIAGNOSTICS } from "../codes.js";
import { isRecord } from "../check-internal.js";
import type { PivotDocument } from "../contract-fields.js";
import type { GateCodec, GateCorpus, TamperFault } from "../gate.js";
import { compareCodePoints } from "../order.js";
import type { BaselineBytes, CodecDiagnostic, CodecRequest, CodecState } from "../port.js";
import type { Change, ImportResult } from "../port-change.js";
import { deriveSourceId } from "../sparx-ids.js";
import { OEF_NAMESPACE } from "./oef-detect.js";
import { OEF_CLAIMED_ROWS } from "./coverage-oef.js";
import { oefConnectionRefs, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefRelationshipRefs, projectOef, type OefDefinition, type OefNameFact, type OefStyleFact, type OefViewPlacements } from "./oef-map.js";
import { writeOef } from "./oef-write.js";

export interface OefGateFaults { readonly g2ByteIsolation?: boolean; readonly blindTamper?: boolean }
export const OEF_GATE_SECTION = "oef-synthetic" as const, OEF_GATE_FRAME = "engram-scene-px/1" as const;
const XSI = "http://www.w3.org/2001/XMLSchema-instance", D = "exchange-3.1", enc = new TextEncoder();
const dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b), dId = (refs: readonly string[]): string => deriveSourceId(D, refs);
const PORT_CODES = new Map<string, string>(CODEC_DIAGNOSTICS.map((e) => [e.code, e.kind]));

export function oefBaselinesOf(sectionId: string, pivot: PivotDocument): readonly BaselineBytes[] {
  const views = [...pivot.views].sort((a, b) => compareCodePoints(a.view, b.view));
  const semantic = canonicalBytes({
    elements: [...pivot.elements].sort((a, b) => compareCodePoints(a.entity, b.entity)).map((e) => ({ entity: e.entity, profile: e.profile, type: e.type, name: e.name, attributes: e.attributes })),
    relations: [...pivot.relations].sort((a, b) => compareCodePoints(a.relation, b.relation)).map((r) => ({ relation: r.relation, profile: r.profile, type: r.type, name: r.name ?? null, attributes: r.attributes, ends: r.ends })),
  });
  const view = canonicalBytes({ views: views.map((v) => ({ view: v.view, kind: v.kind, name: v.name, nodes: v.nodes, edges: v.edges })) });
  const semanticDigest = sha256Hex(semantic), viewDigest = sha256Hex(view), viewId = views[0]?.view ?? "view:none";
  const documentDigest = sha256Hex(canonicalBytes([semanticDigest, viewDigest]));
  return Object.freeze([Object.freeze({ sectionId, viewId, documentDigest, projectionDigest: digestOfPreimage([viewId, viewDigest]), semanticDigest, viewDigest, semantic, view })]);
}

/** Stateless derived-ID OEF model exercising R05, R06, R11, R14, and R27. */
export function syntheticOefXml(): Uint8Array {
  const m = oefModelRefs(), g = oefElementRefs("Grouping", 0), host = oefElementRefs("Node", 0), os = oefElementRefs("SystemSoftware", 0);
  const agg = oefRelationshipRefs("Aggregation", g, host, 0), comp = oefRelationshipRefs("Composition", host, os, 0);
  const d1 = oefDiagramRefs("Technology", 0), d2 = oefDiagramRefs("Application", 0);
  const ng = oefNodeRefs(d1, g, 0), nh = oefNodeRefs(d1, host, 0), no = oefNodeRefs(d1, os, 0), c1 = oefConnectionRefs(d1, comp, nh, no, 0);
  const n2h = oefNodeRefs(d2, host, 0), n2o = oefNodeRefs(d2, os, 0), c2 = oefConnectionRefs(d2, comp, n2h, n2o, 0);
  return enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${dId(m)}" version="1"><name>Synthetic</name><elements><element identifier="${dId(g)}" xsi:type="Grouping"><name>Zone</name></element><element identifier="${dId(host)}" xsi:type="Node"><name>Host</name><documentation xml:lang="en">Host node</documentation></element><element identifier="${dId(os)}" xsi:type="SystemSoftware"><name>Kernel</name></element></elements><relationships><relationship identifier="${dId(agg)}" xsi:type="Aggregation" source="${dId(g)}" target="${dId(host)}"><name>contains</name></relationship><relationship identifier="${dId(comp)}" xsi:type="Composition" source="${dId(host)}" target="${dId(os)}"><name>hosts</name></relationship></relationships><diagrams><diagram identifier="${dId(d1)}" viewpoint="Technology"><name>Tech</name><node identifier="${dId(ng)}" elementRef="${dId(g)}"><bounds x="10" y="20" width="100" height="40"/><node identifier="${dId(nh)}" elementRef="${dId(host)}"><bounds x="20" y="30" width="80" height="20"/><node identifier="${dId(no)}" elementRef="${dId(os)}"><bounds x="25" y="35" width="40" height="10"/></node></node></node><connection identifier="${dId(c1)}" relationshipRef="${dId(comp)}" source="${dId(nh)}" target="${dId(no)}"><bendpoint x="30" y="30"/></connection></diagram></diagrams><diagram identifier="${dId(d2)}" viewpoint="Application"><name>App</name><node identifier="${dId(n2h)}" elementRef="${dId(host)}"><bounds x="0" y="0" width="50" height="30"/></node><node identifier="${dId(n2o)}" elementRef="${dId(os)}"><bounds x="60" y="0" width="50" height="30"/></node><connection identifier="${dId(c2)}" relationshipRef="${dId(comp)}" source="${dId(n2h)}" target="${dId(n2o)}"/></diagram></model>`);
}

interface Env { readonly pivot: PivotDocument; readonly placements?: readonly OefViewPlacements[]; readonly styles?: readonly OefStyleFact[]; readonly propertyDefinitions?: readonly OefDefinition[]; readonly names?: readonly OefNameFact[] }
interface Snap { readonly sectionId: string; readonly baseline: BaselineBytes; readonly placements: readonly OefViewPlacements[] }

const portDiag = (raw: { readonly code: string; readonly message: string; readonly path?: string }, fallback: "codec-binding-conflict" | "codec-input-invalid"): CodecDiagnostic => {
  const code = PORT_CODES.has(raw.code) ? raw.code : fallback;
  return { kind: PORT_CODES.get(code) ?? "refused", code, message: raw.message, ...(raw.path === undefined ? {} : { path: raw.path }) } as CodecDiagnostic;
};

function diffPlacements(sectionId: string, pivot: PivotDocument, base: readonly OefViewPlacements[], cur: readonly OefViewPlacements[]): readonly Change[] {
  const refOf = new Map<string, string>(), curByView = new Map(cur.map((p) => [p.view, p] as const)), out: Change[] = [];
  for (const v of pivot.views) { for (const n of v.nodes) refOf.set(`${v.view}\0${n.occurrence}`, n.entity); for (const e of v.edges) refOf.set(`${v.view}\0${e.occurrence}`, e.relation); }
  for (const b of base) {
    const c = curByView.get(b.view);
    for (const [occ, before] of Object.entries(b.boxes)) { const after = c?.boxes[occ]; if (after !== undefined && before.join(",") !== after.join(",")) out.push({ sectionId, key: occ, kind: "moved", ref: refOf.get(`${b.view}\0${occ}`) ?? occ, before: { box: before }, after: { box: after } }); }
    for (const [occ, before] of Object.entries(b.routes)) { const after = c?.routes[occ]; if (after !== undefined && canonicalBytes(before) !== canonicalBytes(after)) out.push({ sectionId, key: occ, kind: "moved", ref: refOf.get(`${b.view}\0${occ}`) ?? occ, before: { waypoints: before }, after: { waypoints: after } }); }
  }
  return out.sort((a, b) => compareCodePoints(a.key, b.key) || compareCodePoints(a.kind, b.kind));
}

export function createOefGateCodec(faults: OefGateFaults = {}): GateCodec {
  let snap: Snap | null = null;
  const unverified = (code: "codec-carrier-missing" | "codec-carrier-mismatch", message: string): ImportResult => ({ status: "unverified", changeList: null, diagnostics: [{ kind: "unverified", code, path: "model/@version", message }] });
  return {
    exportFiles(request: CodecRequest) {
      if (request?.codec !== "oef" || !isRecord(request.diagrams)) return { status: "refused", diagnostics: [{ kind: "refused", code: "codec-unknown", message: "expected oef request", path: "codec" }] };
      const sectionId = Object.keys(request.diagrams).sort(compareCodePoints)[0], env = sectionId === undefined ? undefined : (request.diagrams[sectionId]?.envelope as Env | undefined);
      if (sectionId === undefined || !isRecord(env) || !isRecord(env.pivot)) return { status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid", message: "missing pivot envelope", path: "diagrams" }] };
      const baseline = oefBaselinesOf(sectionId, env.pivot)[0]!, written = writeOef(env.pivot, { placements: env.placements, styles: env.styles, propertyDefinitions: env.propertyDefinitions, names: env.names, modelVersion: baseline.documentDigest });
      if (written.status !== "ok") return { status: "refused", diagnostics: written.diagnostics.map((d) => portDiag(d, "codec-input-invalid")) };
      snap = { sectionId, baseline, placements: env.placements ?? [] };
      return { status: "ok", files: [{ name: `${sectionId}.oef`, mediaType: "application/xml", bytes: Uint8Array.from(written.bytes) }], state: written.state, report: { formalPivot: written.fidelity, fit: "not-applicable", dispositions: [] } };
    },
    importFile(input: { readonly codec: string; readonly bytes: Uint8Array; readonly state?: CodecState }): ImportResult {
      if (input?.codec !== "oef") return { status: "refused", changeList: null, diagnostics: [{ kind: "refused", code: "codec-unknown", message: "expected oef codec", path: "codec" }] };
      const proj = projectOef(Uint8Array.from(input.bytes), input.state === undefined ? {} : { state: input.state });
      if (proj.status !== "ok") {
        if (faults.blindTamper === true && snap !== null) return { status: "clean", changeList: { format: CHANGE_LIST_FORMAT, codec: "oef", baselines: [snap.baseline], changes: [] }, diagnostics: [] };
        const unv = proj.diagnostics.some((d) => d.kind === "unverified");
        return { status: unv ? "unverified" : "refused", changeList: null, diagnostics: proj.diagnostics.map((d) => portDiag(d, unv ? "codec-binding-conflict" : "codec-input-invalid")) };
      }
      const sectionId = snap?.sectionId ?? OEF_GATE_SECTION, baseline = oefBaselinesOf(sectionId, proj.pivot)[0]!;
      if (faults.blindTamper !== true) {
        const ver = proj.report.modelVersion;
        if (ver === undefined || ver === "") return unverified("codec-carrier-missing", "OEF baseline carrier is missing");
        if (ver !== baseline.documentDigest) return unverified("codec-carrier-mismatch", "OEF baseline carrier digest mismatch");
      }
      const changes = snap === null ? [] : diffPlacements(sectionId, proj.pivot, snap.placements, faults.g2ByteIsolation === true ? snap.placements : proj.placements);
      return { status: changes.length === 0 ? "clean" : "changed", changeList: { format: CHANGE_LIST_FORMAT, codec: "oef", baselines: [baseline], changes }, diagnostics: [] };
    },
  };
}

export function buildOefSyntheticCorpus(overrides: Partial<GateCorpus> = {}): GateCorpus {
  const proj = projectOef(syntheticOefXml());
  if (proj.status !== "ok") throw new Error("synthetic OEF corpus failed projection");
  const baselines = oefBaselinesOf(OEF_GATE_SECTION, proj.pivot), groupId = dId(oefElementRefs("Grouping", 0));
  const movedNode = proj.pivot.views.find((v) => v.kind === "Technology")!.nodes[0]!;
  const move: Change = { sectionId: OEF_GATE_SECTION, key: movedNode.occurrence, kind: "moved", ref: movedNode.entity, before: { box: [10, 20, 100, 40] }, after: { box: [30, 25, 100, 40] } };
  const edit = (written: Uint8Array, fn: (t: string) => string): Uint8Array | undefined => { const t = dec(written), h = fn(t); return h === t ? undefined : enc.encode(h); };
  const tamper = (written: Uint8Array, fault: TamperFault): Uint8Array | undefined => edit(written, (t) => fault === "binding-removed" ? t.split(groupId).join("foreign-tampered-id") : fault === "carrier-stripped" ? t.replace(/ version="[0-9a-f]{64}"/, "") : t.replace(/version="([0-9a-f])([0-9a-f]{63})"/, (_, h: string, rest: string) => `version="${h === "0" ? "1" : "0"}${rest}"`));
  return { rows: OEF_CLAIMED_ROWS, baselines, tamper, request: { codec: "oef", diagrams: { [OEF_GATE_SECTION]: { envelope: { pivot: proj.pivot, placements: proj.placements, styles: proj.styles, propertyDefinitions: proj.propertyDefinitions, names: proj.names }, ranks: [], frame: OEF_GATE_FRAME } } }, script: { bytes: (w) => edit(w, (t) => t.replace(/(<bounds\b[^>]*\bx=)"10"([^>]*\by=)"20"/, '$1"30"$2"25"')), changes: [move] }, ...overrides };
}
