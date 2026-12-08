// S6 metamodel resolution (note §4 Stage 2, §6): caller `meta` field validation in
// exact check order, primary/secondary `profileRefs` resolution, the `#19..#21`
// refusals and the sorted `marker.extraMetamodels` pin list.
import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { deriveMajor } from "./metamodel-pins.js";
import { isRecord } from "./metamodel-rows.js";
import { cmp, type Mk } from "./diagram-export-guards.js";
import type { DiagramTabMeta, MetamodelResolver, ResolvedMetamodel, SheetDiagnostic } from "./types.js";

export interface ResolvedBundleMetamodels {
  readonly primary: ResolvedMetamodel; readonly profilesById: ReadonlyMap<string, ResolvedMetamodel>;
  readonly extra: readonly { readonly metamodel: string; readonly ref: string; readonly contentDigest?: string }[];
}
type Res<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly diagnostic: SheetDiagnostic };

const MM = /^[a-z][a-z0-9-]{0,39}$/, HEX = /^[0-9a-f]{64}$/;
const one = (cands: readonly ResolvedMetamodel[]): ResolvedMetamodel | null => (cands.length === 1 ? cands[0]! : null);
const invalid = (r: ResolvedMetamodel): boolean => r.projection === null || r.nativeStatus === "invalid";

/** §4 Stage 2 steps 1: caller `meta` fields, in the note's order, each refusing `#3`/`#18`. */
function checkMetaFields(meta: DiagramTabMeta, D: NativeSemanticDocument, mk: Mk): SheetDiagnostic | null {
  const field = (subjectRef: string, path: string): SheetDiagnostic => mk("sheet-meta-field-invalid", subjectRef, `marker ${path} leaves the §1.2 contract (#18)`, path);
  const subject = `${meta.metamodel}|${meta.ref}`, sv = meta.schemaVersion as unknown;
  if (meta.format !== "engram.sheet-diagram/1") return mk("sheet-format-unsupported", String(meta.format), `unknown diagram format ${String(meta.format)} (#3)`, "/format");
  if (meta.documentId !== D.documentId) return field(String(meta.documentId), "/documentId");
  if (!isRecord(sv) || sv["major"] !== D.schemaVersion.major || sv["minor"] !== D.schemaVersion.minor) return field(D.documentId, "/schemaVersion");
  if (!Number.isInteger(meta.revision) || meta.revision !== D.revision) return field(D.documentId, "/revision");
  if (typeof meta.metamodel !== "string" || !MM.test(meta.metamodel)) return field(subject, "/metamodel");
  if (typeof meta.ref !== "string" || meta.ref === "") return field(subject, "/ref");
  if (meta.contentDigest !== undefined && (typeof meta.contentDigest !== "string" || !HEX.test(meta.contentDigest))) return field(subject, "/contentDigest");
  return null;
}

/** §4 Stage 2: validates caller `meta`, resolves primary + secondary `profileRefs`. */
export function resolveBundleMetamodels(D: NativeSemanticDocument, meta: DiagramTabMeta | undefined, R: MetamodelResolver, mk: Mk): Res<ResolvedBundleMetamodels> {
  const bad = (diagnostic: SheetDiagnostic): Res<never> => ({ ok: false, diagnostic });
  if (meta !== undefined) {
    const failure = checkMetaFields(meta, D, mk);
    if (failure !== null) return bad(failure);
  }
  const pair = meta === undefined ? null : { m: meta.metamodel, r: meta.ref }, head = D.profileRefs[0] ?? "";
  const found = pair === null ? (head === "" ? null : one(R.resolveByProfileId(head))) : R.resolve(pair.m, pair.r);
  const subject = pair === null ? head : `${pair.m}|${pair.r}`;
  if (found === null) return bad(mk("sheet-metamodel-unresolved", subject, "the declared primary metamodel does not resolve in the metamodel tab (#19)", "/metamodel"));
  if (!MM.test(found.metamodel) || found.ref === "") return bad(mk("sheet-meta-field-invalid", `${found.metamodel}|${found.ref}`, "the resolved row metamodel/ref leave the §1.2 grammar (#18)", "/metamodel"));
  if (invalid(found)) return bad(mk("sheet-metamodel-invalid", `${found.metamodel}|${found.ref}`, "the primary metamodel row is invalid (#20)", "/metamodel"));
  if (pair !== null && meta?.contentDigest !== undefined && meta.contentDigest !== found.contentDigest) return bad(mk("sheet-metamodel-digest-mismatch", subject, "declared contentDigest differs from the resolved digest (#21)", "/contentDigest"));
  const primary = found, refs = D.profileRefs, effective = refs.length > 0 ? [...refs] : [primary.profileId];
  if (refs.length > 0 && refs[0] !== primary.profileId) return bad(mk("sheet-meta-field-invalid", String(refs[0]), "profileRefs[0] must name the resolved primary profile (#18)", "/profileRefs"));
  if (meta?.profileRefs !== undefined && (meta.profileRefs.length !== effective.length || meta.profileRefs.some((r, i) => r !== effective[i]))) {
    return bad(mk("sheet-meta-field-invalid", D.documentId, "marker profileRefs must equal the document profileRefs (#18)", "/profileRefs"));
  }
  const profiles = new Map<string, ResolvedMetamodel>([[primary.profileId, primary]]), pins: ResolvedMetamodel[] = [];
  for (const pin of meta?.extraMetamodels ?? []) {
    const pinSubject = `${pin.metamodel}|${pin.ref}`, res = R.resolve(pin.metamodel, pin.ref);
    if (!MM.test(String(pin.metamodel)) || typeof pin.ref !== "string" || pin.ref === "" || (pin.contentDigest !== undefined && !HEX.test(String(pin.contentDigest)))) {
      return bad(mk("sheet-meta-field-invalid", pinSubject, "extraMetamodels pin leaves the §1.2 grammar (#18)", "/extraMetamodels"));
    }
    if (res === null) return bad(mk("sheet-metamodel-unresolved", pinSubject, `extraMetamodels pin ${pinSubject} does not resolve (#19)`, "/extraMetamodels"));
    if (invalid(res)) return bad(mk("sheet-metamodel-invalid", pinSubject, `pinned metamodel ${pinSubject} resolves invalid (#20)`, "/extraMetamodels"));
    if (pin.contentDigest !== undefined && pin.contentDigest !== res.contentDigest) return bad(mk("sheet-metamodel-digest-mismatch", pinSubject, "pinned contentDigest differs from the resolved digest (#21)", "/extraMetamodels"));
    if (pins.some((x) => x.profileId === res.profileId)) return bad(mk("sheet-meta-field-invalid", res.profileId, `duplicate extraMetamodels profile ${res.profileId} (#18)`, "/extraMetamodels"));
    pins.push(res);
  }
  const extra: { metamodel: string; ref: string; contentDigest?: string }[] = [];
  for (const pin of pins) if (!extra.some((x) => x.metamodel === pin.metamodel && x.ref === pin.ref)) extra.push({ metamodel: pin.metamodel, ref: pin.ref, contentDigest: pin.contentDigest });
  for (const secRef of effective.slice(1)) {
    const res = pins.find((x) => x.profileId === secRef) ?? one(R.resolveByProfileId(secRef));
    if (res === null) return bad(mk("sheet-metamodel-unresolved", secRef, `secondary profile ${secRef} is absent or ambiguous and carries no pin (#19)`, "/extraMetamodels"));
    if (invalid(res)) return bad(mk("sheet-metamodel-invalid", `${res.metamodel}|${res.ref}`, `secondary metamodel ${secRef} resolves invalid (#20)`, "/extraMetamodels"));
    profiles.set(secRef, res);
    if (deriveMajor(res.ref) === null && !extra.some((x) => x.metamodel === res.metamodel && x.ref === res.ref)) extra.push({ metamodel: res.metamodel, ref: res.ref, contentDigest: res.contentDigest });
  }
  return { ok: true, value: { primary, profilesById: profiles, extra: [...extra].sort((a, b) => cmp(a.metamodel, b.metamodel) || cmp(a.ref, b.ref)) } };
}
