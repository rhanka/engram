// engram.sparx-bridge/0.1 — XMI gate port adapter (lot M6). Adapts
// admission, projection and writing to the shared GateCodec surface so
// runGate executes G1 (complete admitted projection round trip), G2 (byte
// isolation / scripted edit) and G3 (tamper detection) for each profile with
// no re-implemented gate engine. The baseline digest rides in exported
// files as the uml:Model name carrier; a stripped or altered carrier reads
// unverified, as does a bound identifier that arrives regenerated, stripped
// of its binding, or with no lineage state. Validates inputs, never throws.
import { CHANGE_LIST_FORMAT, CODEC_DIAGNOSTICS } from "../codes.js";
import { invalid, isRecord } from "../check-internal.js";
import type { GateCodec } from "../gate.js";
import { compareCodePoints } from "../order.js";
import type { BaselineBytes, CodecDiagnostic, CodecRequest, CodecState } from "../port.js";
import type { Change, ImportResult } from "../port-change.js";
import { resolveSparxIds } from "../sparx-ids.js";
import { openSparxState } from "../sparx-state.js";
import { admitXmi } from "./xmi-admit.js";
import { XMI_GATE_FRAME, xmiBaselinesOf, xmiGateSection, type XmiGateEnvelope } from "./xmi-gate-corpus.js";
import { carrierOf, headerOf, xmiWriteInputOf, type XmiSnapshotInput } from "./xmi-gate-snapshots.js";
import { XMI_PROFILE_ID, type XmiGateProfile } from "./xmi-gate-types.js";
import { projectXmiArchi } from "./xmi-map-archi.js";
import { projectXmiErd } from "./xmi-map-erd.js";
import { writeXmi } from "./xmi-write.js";

export { XMI_GATE_FRAME, xmiBaselinesOf, xmiGateSection };
export interface XmiGateFaults { readonly g2ByteIsolation?: boolean; readonly blindTamper?: boolean; readonly dropImportDiscriminator?: string; readonly dropExportDiscriminator?: string }

const PORT_CODES = new Map<string, string>(CODEC_DIAGNOSTICS.map((e) => [e.code, e.kind]));
interface Snap { readonly sectionId: string; readonly baseline: BaselineBytes; readonly envelope: XmiGateEnvelope; readonly boundCount: number; readonly bytes: Uint8Array }
const emptyState = (): CodecState | undefined => {
  const r = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
  return r.status === "ok" ? r.state : undefined;
};

const portDiag = (raw: { readonly code: string; readonly message: string; readonly path?: string }, fallback: "codec-binding-conflict" | "codec-input-invalid"): CodecDiagnostic => {
  const code = PORT_CODES.has(raw.code) ? raw.code : fallback;
  return { kind: PORT_CODES.get(code) ?? "refused", code, message: raw.message, ...(raw.path === undefined ? {} : { path: raw.path }) } as CodecDiagnostic;
};

function diffPlacements(sectionId: string, snap: Snap, proj: { views: XmiGateEnvelope["views"]; placements: XmiGateEnvelope["placements"] }): readonly Change[] {
  const refOf = new Map<string, string>();
  for (const env of [snap.envelope, proj]) for (const v of env.views ?? []) {
    for (const n of v.nodes) refOf.set(`${v.view}\0${n.occurrence}`, n.entity);
    for (const e of v.edges) refOf.set(`${v.view}\0${e.occurrence}`, e.relation);
  }
  const keyOf = (p: import("../port-change.js").Placement): string => "box" in p ? `box:${p.box.join(",")}` : `wp:${p.waypoints.map((w) => w.join(":")).join(";")}`;
  const out: Change[] = [];
  const baseByView = new Map((snap.envelope.placements ?? []).map((p) => [p.view, p] as const));
  const curByView = new Map((proj.placements ?? []).map((p) => [p.view, p] as const));
  for (const b of snap.envelope.placements ?? []) {
    const c = curByView.get(b.view);
    for (const [occ, before] of Object.entries(b.placements)) {
      const after = c?.placements[occ], ref = refOf.get(`${b.view}\0${occ}`) ?? occ;
      if (after === undefined) out.push({ sectionId, key: occ, kind: "deleted", ref });
      else if (keyOf(before) !== keyOf(after)) out.push({ sectionId, key: occ, kind: "moved", ref, before, after });
    }
  }
  for (const c of proj.placements ?? []) {
    const b = baseByView.get(c.view);
    for (const occ of Object.keys(c.placements)) if (b?.placements[occ] === undefined) out.push({ sectionId, key: occ, kind: "added", text: "placement", parent: c.view });
  }
  return out.sort((a, b) => compareCodePoints(a.key, b.key) || compareCodePoints(a.kind, b.kind));
}

const createdBindings = (prior: CodecState, admitted: CodecState | undefined): boolean => {
  if (admitted === undefined) return false;
  const was = openSparxState(prior, { codec: "xmi", version: "0.1.0" }), now = openSparxState(admitted, { codec: "xmi", version: "0.1.0" });
  if (was.status !== "ok" || now.status !== "ok") return false;
  return Object.keys(now.body.recordBindings).some((k) => !Object.hasOwn(was.body.recordBindings, k));
};

export function createXmiGateCodec(profile: XmiGateProfile, faults: XmiGateFaults = {}): GateCodec {
  let snap: Snap | null = null;
  const profileId = XMI_PROFILE_ID[profile];
  const unverified = (code: "codec-carrier-missing" | "codec-carrier-mismatch" | "codec-binding-missing", path: string, message: string): ImportResult =>
    ({ status: "unverified", changeList: null, diagnostics: [{ kind: "unverified", code, path, message }] });
  const refusedImport = (diagnostics: readonly CodecDiagnostic[]): ImportResult => ({ status: "refused", changeList: null, diagnostics });
  const project = (adm: Extract<ReturnType<typeof admitXmi>, { status: "ok" }>) =>
    profile === "archimate" ? projectXmiArchi(adm) : projectXmiErd(adm);
  const admit = (bytes: Uint8Array, state: CodecState | undefined) => admitXmi(bytes, state === undefined ? {} : { state });
  return {
    exportFiles(request: CodecRequest) {
      try {
        if (!isRecord(request) || request.codec !== "xmi" || !isRecord(request.diagrams)) return { status: "refused", diagnostics: [{ kind: "refused", code: "codec-unknown", message: "expected xmi request", path: "codec" }] };
        const sectionId = Object.keys(request.diagrams).sort(compareCodePoints)[0], entry = sectionId === undefined ? undefined : request.diagrams[sectionId];
        const env = isRecord(entry) ? (entry.envelope as XmiGateEnvelope | undefined) : undefined;
        if (sectionId === undefined || !isRecord(env) || !Array.isArray(env.elements) || !Array.isArray(env.relations) || !Array.isArray(env.views)) {
          return { status: "refused", diagnostics: [invalid("diagrams", "missing XMI envelope")] };
        }
        const baseline = xmiBaselinesOf(sectionId, env)[0]!;
        const written = writeXmi(
          xmiWriteInputOf({ profile: profileId, elements: env.elements, relations: env.relations, views: env.views, placements: env.placements, routing: env.routing, metadata: env.metadata }),
          { bindings: env.bindings, holder: env.holder, tool: env.tool, exporterVersion: env.exporterVersion, modelName: baseline.documentDigest });
        if (written.status !== "ok") return { status: "refused", diagnostics: written.diagnostics.map((d) => portDiag(d, "codec-input-invalid")) };
        const stored = Uint8Array.from(written.bytes);
        const outBytes = faults.g2ByteIsolation === true ? stored : Uint8Array.from(written.bytes);
        snap = { sectionId, baseline, envelope: env, boundCount: request.state === undefined ? 0 : (env.bindings?.length ?? 0), bytes: stored };
        const outState = request.state ?? emptyState();
        if (outState === undefined) return { status: "refused", diagnostics: [invalid("", "XMI export could not seal lineage state")] };
        return { status: "ok", files: [{ name: `${sectionId}.xmi`, mediaType: "application/xml", bytes: outBytes }], state: outState, report: { formalPivot: "none" as const, fit: "not-applicable" as const, dispositions: [] } };
      } catch { return { status: "refused", diagnostics: [invalid("", "XMI export input is invalid")] }; }
    },
    importFile(input: { readonly codec: string; readonly bytes: Uint8Array; readonly state?: CodecState }): ImportResult {
      try {
        if (!isRecord(input) || input.codec !== "xmi") return refusedImport([{ kind: "refused", code: "codec-unknown", message: "expected xmi codec", path: "codec" }]);
        if (!(input.bytes instanceof Uint8Array)) return refusedImport([invalid("bytes", "expected Uint8Array bytes")]);
        const incoming = Uint8Array.from(input.bytes);
        const adm = admit(incoming, input.state);
        const blindClean = (): ImportResult | undefined => faults.blindTamper === true && snap !== null
          ? { status: "clean", changeList: { format: CHANGE_LIST_FORMAT, codec: "xmi", baselines: [snap.baseline], changes: [] }, diagnostics: [] } : undefined;
        if (adm.status !== "ok") {
          const blind = blindClean();
          if (blind !== undefined) return blind;
          const unv = adm.diagnostics.some((d) => d.kind === "unverified");
          return { status: unv ? "unverified" : "refused", changeList: null, diagnostics: adm.diagnostics.map((d) => portDiag(d, unv ? "codec-binding-conflict" : "codec-input-invalid")) };
        }
        const proj = project(adm);
        if (proj.status !== "ok") {
          const blind = blindClean();
          if (blind !== undefined) return blind;
          const unv = proj.diagnostics.some((d) => d.kind === "unverified");
          return { status: unv ? "unverified" : "refused", changeList: null, diagnostics: proj.diagnostics.map((d) => portDiag(d, unv ? "codec-binding-conflict" : "codec-input-invalid")) };
        }
        const header = headerOf(adm.root);
        const snapshot: XmiSnapshotInput = { elements: proj.elements, relations: proj.relations, views: proj.views, placements: proj.placements, routing: proj.routing, metadata: proj.metadata, holder: adm.holder, tool: adm.target.tool, exporterVersion: header.exporterVersion };
        const sectionId = snap?.sectionId ?? xmiGateSection(profile);
        const baseline = xmiBaselinesOf(sectionId, snapshot)[0]!;
        if (faults.blindTamper !== true) {
          if (snap !== null && snap.boundCount > 0) {
            if (input.state === undefined) return unverified("codec-binding-missing", "presented", "bound tool identifier is missing its prior binding");
            if (createdBindings(input.state, adm.state)) return unverified("codec-binding-missing", "presented", "bound tool identifier is missing its prior binding");
          }
          const carrier = carrierOf(incoming);
          if (carrier === undefined || !/^[0-9a-f]{64}$/.test(carrier)) return unverified("codec-carrier-missing", "model/@name", "XMI baseline carrier is missing");
          if (carrier !== baseline.documentDigest) return unverified("codec-carrier-mismatch", "model/@name", "XMI baseline carrier digest mismatch");
        }
        let baseEnv: XmiGateEnvelope = snap?.envelope ?? { elements: [], relations: [], views: [], placements: [] };
        if (faults.g2ByteIsolation === true && snap !== null) {
          snap.bytes.set(incoming.subarray(0, Math.min(incoming.length, snap.bytes.length)));
          const aliasedAdm = admit(incoming.length === snap.bytes.length ? snap.bytes : incoming, input.state);
          if (aliasedAdm.status === "ok") { const aliased = project(aliasedAdm); if (aliased.status === "ok") baseEnv = { ...snap.envelope, placements: aliased.placements, views: aliased.views }; }
        }
        const changes = snap === null ? [] : diffPlacements(sectionId, { ...snap, envelope: baseEnv }, proj);
        if (snap === null) return { status: "clean", changeList: { format: CHANGE_LIST_FORMAT, codec: "xmi", baselines: [baseline], changes: [] }, diagnostics: [] };
        return { status: changes.length === 0 ? "clean" : "changed", changeList: { format: CHANGE_LIST_FORMAT, codec: "xmi", baselines: [baseline], changes }, diagnostics: [] };
      } catch { return refusedImport([invalid("", "XMI import input is invalid")]); }
    },
  };
}
