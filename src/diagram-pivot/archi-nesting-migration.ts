// Legacy archi nesting migration (typed-nesting r1 §5): a declared placement
// backed by an archi@1 `partOf` (child source, parent target) or a generic@2
// `contains` (parent, child) relation is re-typed through the legacy mapper's
// public API (`archimateRelationshipOf`, default partOf to composition with
// reversed ends). The source relation key and attributes stay; the record
// becomes archimate@2 with the container at the rule's container end. What
// cannot be typed that way (mapper refusal, association fallback, forbidden
// matrix pair, Grouping without aggregation) is refused with a closed nesting
// code before any partial result is emitted. Containment is set only on
// declared placements; this module rewrites the participating records in
// copies of the input maps, so the projection proper sees typed records.
import { archimateRelationshipOf } from "../ontology-guardian/archi-archimate.js";
import { expandMatrixTuples } from "../ontology-guardian/diagram-matrix-data.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import { NESTING_ELIGIBLE_TYPES, NESTING_PROFILE_ID, nestingRuleFor, type NestingCode } from "./nesting-codes.js";
import { sortedKeys } from "./project-shared.js";

type Rec = Record<string, unknown>;
type Maps = Readonly<Record<string, unknown>>;
export interface ArchiNestingMaps { readonly entities: Maps; readonly relations: Maps; readonly entityOccurrences: Maps; readonly groups: Maps; }
export interface MigratedMaps { readonly entities: Maps; readonly relations: Maps; }
const MATRIX = new Set(expandMatrixTuples().filter((t) => nestingRuleFor(t.relationType) !== undefined).map((t) => `${t.relationType}|${t.sourceType}|${t.targetType}`));
const diag = (code: NestingCode, path: string, message: string): CodecDiagnostic => ({ kind: "refused", code, message, path });
const avail = (map: Maps): string => { const keys = sortedKeys(map); return keys.length > 0 ? keys.join(", ") : "none"; };
const occPath = (key: string): string => join("viewDocument.entityOccurrences", key);
function endsOf(rec: Rec): Rec[] | undefined { const ends = rec.endpoints; return Array.isArray(ends) && ends.length === 2 && ends.every(isRecord) ? (ends as Rec[]) : undefined; }
const endForRole = (ends: Rec[], roleName: string): Rec | undefined => { const found = ends.filter((e) => e.role === roleName); return found.length === 1 ? found[0] : undefined; };
function kindOf(rec: Rec): { kind: string; form?: string } { const attrs = isRecord(rec.attributes) ? rec.attributes : {};
  const form = isRecord(attrs.form) && attrs.form.kind === "enum" && typeof attrs.form.value === "string" ? attrs.form.value : undefined;
  return { kind: typeof rec.type === "string" ? rec.type : "", ...(form !== undefined ? { form } : {}) }; }
interface Candidate { readonly key: string; readonly kind: "partOf" | "contains"; }
function candidateOf(key: string, rec: Rec, parentEnt: string, childEnt: string): Candidate | undefined { const ends = endsOf(rec); if (ends === undefined) return undefined;
  if (rec.profile === "archi@1" && rec.type === "partOf") { const child = endForRole(ends, "source"); const parent = endForRole(ends, "target"); return child !== undefined && parent !== undefined && child.target === childEnt && parent.target === parentEnt ? { key, kind: "partOf" } : undefined; }
  if (rec.profile === "generic@2" && rec.type === "contains") { const parent = endForRole(ends, "parent"); const child = endForRole(ends, "child"); return parent !== undefined && child !== undefined && parent.target === parentEnt && child.target === childEnt ? { key, kind: "contains" } : undefined; }
  return undefined; }
function declaredParent(key: string, rec: Rec, groups: Maps, diagnostics: CodecDiagnostic[]): string | undefined { const path = occPath(key);
  let grouped: string | undefined;
  if (typeof rec.group === "string" && rec.group.trim() !== "") { const holder = groups[rec.group]; if (isRecord(holder) && typeof holder.occurrence === "string" && holder.occurrence.trim() !== "") grouped = holder.occurrence; }
  if (rec.parent === undefined) return grouped;
  if (typeof rec.parent !== "string" || rec.parent.trim() === "") { diagnostics.push(invalid(join(path, "parent"), `${join(path, "parent")} is a non-blank string`)); return undefined; }
  if (grouped !== undefined && grouped !== rec.parent) { diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "parent"), `occurrence ${key} declares two parents: ${grouped} (its group) and ${rec.parent}`)); return undefined; }
  return rec.parent; }
interface Eligible { readonly candidate: Candidate; readonly type: string; readonly mappedParent: string; readonly mappedChild: string; }
function evaluate(cand: Candidate, childRec: Rec, parentRec: Rec, authored: string | undefined): Eligible | string { let mappedParent: string; let mappedChild: string; let nominal: string | undefined;
  const archiPair = childRec.profile === "archi@1" && parentRec.profile === "archi@1";
  if (cand.kind === "partOf" || (cand.kind === "contains" && archiPair)) {
    const res = archimateRelationshipOf({ relationType: "partOf", source: kindOf(childRec), target: kindOf(parentRec) });
    if (!res.ok) return `the legacy mapper refuses relation ${cand.key}: ${res.diagnostics[0].message}`;
    if (res.value.usedAssociationFallback) return `relation ${cand.key} uses the association fallback, which cannot carry formal nesting`;
    nominal = res.value.nominalTypeId; mappedParent = res.value.archimateSource.archimateTypeId; mappedChild = res.value.archimateTarget.archimateTypeId;
  } else if (cand.kind === "contains" && childRec.profile === NESTING_PROFILE_ID && parentRec.profile === NESTING_PROFILE_ID) {
    if (authored === undefined) return `contains relation ${cand.key} needs an authored nestingType mapping before it can be typed`;
    mappedParent = String(parentRec.type); mappedChild = String(childRec.type);
  } else return `relation ${cand.key} joins ${String(childRec.profile)} and ${String(parentRec.profile)} records that cannot be typed`;
  const type = authored ?? nominal!; const rule = nestingRuleFor(type);
  if (rule === undefined) return `type ${type} cannot carry formal nesting (${NESTING_ELIGIBLE_TYPES.join(", ")})`; if (mappedParent === "junction" || mappedChild === "junction") return "junctions supply no nesting endpoints";
  if (mappedParent === "grouping" && type !== "aggregation") return "a Grouping container requires explicit aggregation"; const srcType = rule.containerEnd === 0 ? mappedParent : mappedChild; const tgtType = rule.containerEnd === 0 ? mappedChild : mappedParent;
  if (!MATRIX.has(`${type}|${srcType}|${tgtType}`)) return `the ${NESTING_PROFILE_ID} matrix forbids ${type} from ${srcType} to ${tgtType}`; return { candidate: cand, type, mappedParent, mappedChild }; }
/** Rewrites declared legacy nesting pairs to typed records, or refuses them. */
export function migrateArchiNesting(maps: ArchiNestingMaps, diagnostics: CodecDiagnostic[]): MigratedMaps | undefined { const before = diagnostics.length;
  let entities: Maps = maps.entities; let relations: Maps = maps.relations; const mappedTypes = new Map<string, string>();
  for (const key of sortedKeys(maps.entityOccurrences)) {
    const rec = maps.entityOccurrences[key]; if (!isRecord(rec) || typeof rec.entity !== "string" || rec.entity.trim() === "") continue;
    const path = occPath(key); const parentOcc = declaredParent(key, rec, maps.groups, diagnostics); if (parentOcc === undefined) continue;
    if (parentOcc === key) { diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "parent"), `occurrence ${key} cannot parent itself; available occurrences: ${avail(maps.entityOccurrences)}`)); continue; }
    const parentOccRec = maps.entityOccurrences[parentOcc]; if (!isRecord(parentOccRec) || typeof parentOccRec.entity !== "string") continue;
    const childEnt = rec.entity; const parentEnt = parentOccRec.entity; const childRec = maps.entities[childEnt]; const parentRec = maps.entities[parentEnt]; if (!isRecord(childRec) || !isRecord(parentRec)) continue;
    const candidates = sortedKeys(maps.relations).flatMap((rk) => { const rr = maps.relations[rk]; const cand = isRecord(rr) ? candidateOf(rk, rr, parentEnt, childEnt) : undefined; return cand ? [cand] : []; });
    const holder = typeof rec.group === "string" && isRecord(maps.groups[rec.group]) ? (maps.groups[rec.group] as Rec) : undefined; const explicitRaw = rec.nestedBy !== undefined ? rec.nestedBy : holder?.nestedBy;
    const explicitRel = typeof explicitRaw === "string" ? maps.relations[explicitRaw] : undefined;
    const relevant = childRec.profile === "archi@1" || parentRec.profile === "archi@1" || candidates.length > 0
      || (isRecord(explicitRel) && (explicitRel.profile === "archi@1" || (explicitRel.profile === "generic@2" && explicitRel.type === "contains")));
    if (!relevant) continue;
    let explicit: string | undefined; let authored: string | undefined; let bad = false;
    if (rec.nestedBy !== undefined && !(typeof rec.nestedBy === "string" && rec.nestedBy.trim() !== "")) { diagnostics.push(invalid(join(path, "nestedBy"), `${join(path, "nestedBy")} is a non-blank string`)); bad = true; }
    if (holder?.nestedBy !== undefined && !(typeof holder.nestedBy === "string" && holder.nestedBy.trim() !== "")) { diagnostics.push(invalid(join(join("viewDocument.groups", String(rec.group)), "nestedBy"), "group nestedBy is a non-blank string")); bad = true; }
    if (!bad && rec.nestedBy !== undefined && holder?.nestedBy !== undefined && rec.nestedBy !== holder.nestedBy) { diagnostics.push(diag("codec-nesting-ambiguous-relation", join(path, "nestedBy"), `occurrence ${key} selects two nesting relations: ${String(rec.nestedBy)} and ${String(holder.nestedBy)}`)); bad = true; }
    else if (!bad && explicitRaw !== undefined) explicit = explicitRaw as string;
    if (rec.nestingType !== undefined) {
      if (typeof rec.nestingType === "string" && rec.nestingType.trim() !== "") authored = rec.nestingType;
      else { diagnostics.push(invalid(join(path, "nestingType"), `${join(path, "nestingType")} is a non-blank string`)); bad = true; }
    }
    if (bad) continue;
    let selected: Eligible | undefined;
    if (explicit !== undefined) {
      if (!isRecord(maps.relations[explicit])) { diagnostics.push(diag("codec-nesting-missing-relation", join(path, "nestedBy"), `relation ${explicit} is missing from the model; available relations: ${avail(maps.relations)}`)); continue; }
      if ((maps.relations[explicit] as Rec).profile === NESTING_PROFILE_ID) continue;
      const cand = candidates.find((c) => c.key === explicit);
      if (cand === undefined) { diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestedBy"), `relation ${explicit} does not join ${parentOccRec.entity} to ${rec.entity} as partOf or contains; available relations: ${avail(maps.relations)}`)); continue; }
      const ev = evaluate(cand, childRec, parentRec, authored);
      if (typeof ev === "string") { diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestedBy"), ev)); continue; }
      selected = ev;
    } else if (candidates.length === 0) {
      diagnostics.push(diag("codec-nesting-missing-relation", path, `no partOf or contains model relation joins ${parentOccRec.entity} to ${rec.entity}; available relations: ${avail(maps.relations)}`));
      continue;
    } else {
      const evaluated = candidates.map((c) => evaluate(c, childRec, parentRec, authored));
      const eligible = evaluated.filter((e): e is Eligible => typeof e !== "string");
      if (eligible.length > 1) { diagnostics.push(diag("codec-nesting-ambiguous-relation", join(path, "nestedBy"), `multiple eligible legacy relations join ${parentOccRec.entity} to ${rec.entity}: ${eligible.map((e) => e.candidate.key).join(", ")}; select one with nestedBy`)); continue; }
      if (eligible.length === 0) { diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestedBy"), evaluated.find((e) => typeof e === "string") as string)); continue; }
      selected = eligible[0]!;
    }
    const rule = nestingRuleFor(selected.type)!;
    const setEntity = (entKey: string, mapped: string, orig: Rec): void => {
      const seen = mappedTypes.get(entKey);
      if (seen !== undefined && seen !== mapped) { diagnostics.push(diag("codec-nesting-invalid-relation", path, `entity ${entKey} would migrate to both ${seen} and ${mapped}`)); return; }
      mappedTypes.set(entKey, mapped);
      if (orig.profile === NESTING_PROFILE_ID && orig.type === mapped) return;
      if (entities === maps.entities) entities = { ...maps.entities };
      (entities as Rec)[entKey] = { ...orig, profile: NESTING_PROFILE_ID, type: mapped };
    };
    setEntity(parentOccRec.entity, selected.mappedParent, parentRec); setEntity(rec.entity, selected.mappedChild, childRec);
    if (relations === maps.relations) relations = { ...maps.relations };
    const srcEnt = rule.containerEnd === 0 ? parentOccRec.entity : rec.entity; const tgtEnt = rule.containerEnd === 0 ? rec.entity : parentOccRec.entity;
    (relations as Rec)[selected.candidate.key] = { ...(maps.relations[selected.candidate.key] as Rec), profile: NESTING_PROFILE_ID, type: selected.type, endpoints: [{ role: "source", target: srcEnt }, { role: "target", target: tgtEnt }] };
  }
  return diagnostics.length > before ? undefined : { entities, relations };
}
