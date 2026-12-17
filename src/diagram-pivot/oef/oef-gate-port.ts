// engram.sparx-bridge/0.1 — OEF gate port adapter (lot O5). Adapts
// projectOef/writeOef to the shared GateCodec surface so runGate executes G1
// (complete admitted projection round trip), G2 (byte isolation / scripted
// edit) and G3 (tamper detection) with no re-implemented gate engine.
// Validates all inputs and never throws. Pure, no I/O.
import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import { CHANGE_LIST_FORMAT, CODEC_DIAGNOSTICS } from "../codes.js";
import { invalid, isRecord } from "../check-internal.js";
import { validatePivotDocument } from "../contract.js";
import type { PivotDocument } from "../contract-fields.js";
import type { GateCodec } from "../gate.js";
import { compareCodePoints } from "../order.js";
import type { BaselineBytes, CodecDiagnostic, CodecRequest, CodecState } from "../port.js";
import type { Change, ImportResult } from "../port-change.js";
import { OEF_GATE_FRAME, OEF_GATE_SECTION, buildOefBoundCorpus, buildOefSyntheticCorpus, createOefSyntheticCorpus, oefBaselinesOf, type OefCorpusOptions, type OefCorpusResult } from "./oef-gate-corpus.js";
import { foreignBoundOefXml, syntheticOefXml, type OefProjectionSidecars } from "./oef-gate-witnesses.js";
import { projectOef, type OefViewPlacements } from "./oef-map.js";
import { writeOef } from "./oef-write.js";

export { OEF_GATE_FRAME, OEF_GATE_SECTION, buildOefBoundCorpus, buildOefSyntheticCorpus, createOefSyntheticCorpus, foreignBoundOefXml, oefBaselinesOf, syntheticOefXml };
export type { OefCorpusOptions, OefCorpusResult };
export interface OefGateFaults { readonly g2ByteIsolation?: boolean; readonly blindTamper?: boolean; readonly dropImportDiscriminator?: string; readonly dropExportDiscriminator?: string }

const PORT_CODES = new Map<string, string>(CODEC_DIAGNOSTICS.map((e) => [e.code, e.kind]));
interface Env extends OefProjectionSidecars { readonly pivot: PivotDocument }
interface Snap { readonly sectionId: string; readonly baseline: BaselineBytes; readonly pivot: PivotDocument; readonly placements: readonly OefViewPlacements[]; readonly boundCount: number; readonly bytes: Uint8Array }

const portDiag = (raw: { readonly code: string; readonly message: string; readonly path?: string }, fallback: "codec-binding-conflict" | "codec-input-invalid"): CodecDiagnostic => {
  const code = PORT_CODES.has(raw.code) ? raw.code : fallback;
  return { kind: PORT_CODES.get(code) ?? "refused", code, message: raw.message, ...(raw.path === undefined ? {} : { path: raw.path }) } as CodecDiagnostic;
};

function diffPlacements(sectionId: string, basePivot: PivotDocument, curPivot: PivotDocument, base: readonly OefViewPlacements[], cur: readonly OefViewPlacements[]): readonly Change[] {
  const refOf = new Map<string, string>(), baseByView = new Map(base.map((p) => [p.view, p] as const)), curByView = new Map(cur.map((p) => [p.view, p] as const)), out: Change[] = [];
  for (const p of [basePivot, curPivot]) for (const v of p.views) { for (const n of v.nodes) refOf.set(`${v.view}\0${n.occurrence}`, n.entity); for (const e of v.edges) refOf.set(`${v.view}\0${e.occurrence}`, e.relation); }
  for (const b of base) {
    const c = curByView.get(b.view);
    for (const [occ, before] of Object.entries(b.boxes)) {
      const after = c?.boxes[occ], ref = refOf.get(`${b.view}\0${occ}`) ?? occ;
      if (after === undefined) out.push({ sectionId, key: occ, kind: "deleted", ref });
      else if (canonicalBytes(before) !== canonicalBytes(after)) out.push({ sectionId, key: occ, kind: "moved", ref, before: { box: before }, after: { box: after } });
    }
    for (const [occ, before] of Object.entries(b.routes)) {
      const after = c?.routes[occ], ref = refOf.get(`${b.view}\0${occ}`) ?? occ;
      if (after === undefined) out.push({ sectionId, key: occ, kind: "deleted", ref });
      else if (canonicalBytes(before) !== canonicalBytes(after)) out.push({ sectionId, key: occ, kind: "moved", ref, before: { waypoints: before }, after: { waypoints: after } });
    }
  }
  for (const c of cur) {
    const b = baseByView.get(c.view);
    for (const occ of Object.keys(c.boxes)) if (b?.boxes[occ] === undefined) out.push({ sectionId, key: occ, kind: "added", text: "box", parent: c.view });
    for (const occ of Object.keys(c.routes)) if (b?.routes[occ] === undefined) out.push({ sectionId, key: occ, kind: "added", text: "route", parent: c.view });
  }
  return out.sort((a, b) => compareCodePoints(a.key, b.key) || compareCodePoints(a.kind, b.kind));
}

export function createOefGateCodec(faults: OefGateFaults = {}): GateCodec {
  let snap: Snap | null = null;
  const unverified = (code: "codec-carrier-missing" | "codec-carrier-mismatch" | "codec-binding-missing", path: string, message: string): ImportResult => ({ status: "unverified", changeList: null, diagnostics: [{ kind: "unverified", code, path, message }] });
  const refusedImport = (diagnostics: readonly CodecDiagnostic[]): ImportResult => ({ status: "refused", changeList: null, diagnostics });
  return {
    exportFiles(request: CodecRequest) {
      try {
        if (!isRecord(request) || request.codec !== "oef" || !isRecord(request.diagrams)) return { status: "refused", diagnostics: [{ kind: "refused", code: "codec-unknown", message: "expected oef request", path: "codec" }] };
        const sectionId = Object.keys(request.diagrams).sort(compareCodePoints)[0], entry = sectionId === undefined ? undefined : request.diagrams[sectionId];
        const env = isRecord(entry) ? (entry.envelope as Env | undefined) : undefined;
        if (sectionId === undefined || !isRecord(env) || !isRecord(env.pivot)) return { status: "refused", diagnostics: [invalid("diagrams", "missing pivot envelope")] };
        const validated = validatePivotDocument(env.pivot);
        if (validated.status !== "ok") return { status: "refused", diagnostics: validated.diagnostics.map((d) => portDiag(d, "codec-input-invalid")) };
        const sidecars: OefProjectionSidecars = { model: env.model, placements: Array.isArray(env.placements) ? env.placements : undefined, styles: Array.isArray(env.styles) ? env.styles : undefined, propertyDefinitions: Array.isArray(env.propertyDefinitions) ? env.propertyDefinitions : undefined, names: Array.isArray(env.names) ? env.names : undefined, extensions: env.extensions };
        const baseline = oefBaselinesOf(sectionId, validated.pivot, sidecars)[0]!;
        const written = writeOef(validated.pivot, { ...sidecars, ...(request.state === undefined ? {} : { state: request.state }), modelVersion: baseline.documentDigest });
        if (written.status !== "ok") return { status: "refused", diagnostics: written.diagnostics.map((d) => portDiag(d, "codec-input-invalid")) };
        const stored = Uint8Array.from(written.bytes), outBytes = faults.g2ByteIsolation === true ? stored : Uint8Array.from(written.bytes);
        snap = { sectionId, baseline, pivot: validated.pivot, placements: sidecars.placements ?? [], boundCount: written.bindings.created + written.bindings.reused, bytes: stored };
        return { status: "ok", files: [{ name: `${sectionId}.oef`, mediaType: "application/xml", bytes: outBytes }], state: written.state, report: { formalPivot: written.fidelity, fit: "not-applicable", dispositions: [] } };
      } catch { return { status: "refused", diagnostics: [invalid("", "OEF export input is invalid")] }; }
    },
    importFile(input: { readonly codec: string; readonly bytes: Uint8Array; readonly state?: CodecState }): ImportResult {
      try {
        if (!isRecord(input) || input.codec !== "oef") return refusedImport([{ kind: "refused", code: "codec-unknown", message: "expected oef codec", path: "codec" }]);
        if (!(input.bytes instanceof Uint8Array)) return refusedImport([invalid("bytes", "expected Uint8Array bytes")]);
        const incoming = Uint8Array.from(input.bytes), proj = projectOef(incoming, input.state === undefined ? {} : { state: input.state });
        if (proj.status !== "ok") {
          if (faults.blindTamper === true && snap !== null) return { status: "clean", changeList: { format: CHANGE_LIST_FORMAT, codec: "oef", baselines: [snap.baseline], changes: [] }, diagnostics: [] };
          const unv = proj.diagnostics.some((d) => d.kind === "unverified");
          return { status: unv ? "unverified" : "refused", changeList: null, diagnostics: proj.diagnostics.map((d) => portDiag(d, unv ? "codec-binding-conflict" : "codec-input-invalid")) };
        }
        const sectionId = snap?.sectionId ?? OEF_GATE_SECTION, baseline = oefBaselinesOf(sectionId, proj.pivot, proj)[0]!;
        if (faults.blindTamper !== true) {
          const ver = proj.report.modelVersion;
          if (ver === undefined || ver === "") return unverified("codec-carrier-missing", "model/@version", "OEF baseline carrier is missing");
          if (ver !== baseline.documentDigest) return unverified("codec-carrier-mismatch", "model/@version", "OEF baseline carrier digest mismatch");
          if (snap !== null && snap.boundCount > 0 && proj.bindings.created > 0) return unverified("codec-binding-missing", "presented", "bound foreign identifier is missing its prior binding");
        }
        let basePlacements = snap?.placements ?? [];
        if (faults.g2ByteIsolation === true && snap !== null) {
          snap.bytes.set(incoming.subarray(0, Math.min(incoming.length, snap.bytes.length)));
          const aliased = projectOef(incoming.length === snap.bytes.length ? snap.bytes : incoming, input.state === undefined ? {} : { state: input.state });
          if (aliased.status === "ok") basePlacements = aliased.placements;
        }
        const changes = snap === null ? [] : diffPlacements(sectionId, snap.pivot, proj.pivot, basePlacements, proj.placements);
        return { status: changes.length === 0 ? "clean" : "changed", changeList: { format: CHANGE_LIST_FORMAT, codec: "oef", baselines: [baseline], changes }, diagnostics: [] };
      } catch { return refusedImport([invalid("", "OEF import input is invalid")]); }
    },
  };
}
