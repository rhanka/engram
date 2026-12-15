// Typed nesting at projection (r1 §§3–5, N2): a declared placement (the
// group holder's occurrence, or an occurrence's direct `parent`) becomes
// formal containment only through a model relation — the explicit `nestedBy`
// ref when present, otherwise the unique eligible explicit model relation
// for the pair, judged by the pinned archimate@2 matrix (the N1 rules).
// Legacy archi pairs reach here already migrated by
// `archi-nesting-migration.ts`. Coordinate overlap and ordinary model edges
// never trigger nesting. Zones are presentation only. Never throws.
import { expandMatrixTuples } from "../ontology-guardian/diagram-matrix-data.js";
import type { PivotZone } from "./contract-fields.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import { NESTING_ELIGIBLE_TYPES, NESTING_PROFILE_ID, nestingRuleFor, type NestingCode, type NestingRelationRule } from "./nesting-codes.js";
import type { ProjectionInput } from "./project-input.js";
import { nonBlankField, sortedKeys } from "./project-shared.js";
import type { TraceLog } from "./project-trace.js";
import type { TraceSegment } from "./project-leaves.js";

type Rec = Record<string, unknown>;
const MATRIX = new Set(expandMatrixTuples().filter((t) => nestingRuleFor(t.relationType) !== undefined).map((t) => `${t.relationType}|${t.sourceType}|${t.targetType}`));
const diag = (code: NestingCode, path: string, message: string): CodecDiagnostic => ({ kind: "refused", code, message, path });
const avail = (map: Readonly<Record<string, unknown>>): string => { const keys = sortedKeys(map); return keys.length > 0 ? keys.join(", ") : "none"; };
const occPath = (key: string): string => join("viewDocument.entityOccurrences", key);
function entityOf(input: ProjectionInput, occKey: string): { ent: string; rec: Rec } | undefined { const occ = input.entityOccurrences[occKey]; if (!isRecord(occ) || typeof occ.entity !== "string") return undefined;
  const rec = input.entities[occ.entity]; return isRecord(rec) ? { ent: occ.entity, rec } : undefined; }
function relationProblem(rel: Rec, rule: NestingRelationRule, parentRec: Rec, childRec: Rec, parentEnt: string, childEnt: string): string | null { const ends = rel.endpoints;
  if (!Array.isArray(ends) || ends.length !== 2 || !isRecord(ends[0]) || !isRecord(ends[1])) return "relation ends are not a source and target pair"; if (ends[0].role !== "source" || ends[1].role !== "target") return `relation ${String(rel.id)} end roles are not source and target`;
  if (ends[0].target === ends[1].target) return `relation ${String(rel.id)} ends are not distinct`; const contEnt = ends[rule.containerEnd]!.target; const childEndEnt = ends[1 - rule.containerEnd]!.target;
  if (contEnt !== parentEnt || childEndEnt !== childEnt) return `relation ${String(rel.id)} runs ${String(ends[0].target)} to ${String(ends[1].target)}, so its container end is not ${parentEnt}`; if (rel.profile !== NESTING_PROFILE_ID || parentRec.profile !== NESTING_PROFILE_ID || childRec.profile !== NESTING_PROFILE_ID) return `relation ${String(rel.id)} and its elements must all use profile ${NESTING_PROFILE_ID}`;
  if (parentRec.type === "junction" || childRec.type === "junction") return "junctions supply no nesting endpoints"; if (parentRec.type === "grouping" && rel.type !== "aggregation") return "Grouping membership uses explicit aggregation";
  const srcType = rule.containerEnd === 0 ? parentRec.type : childRec.type; const tgtType = rule.containerEnd === 0 ? childRec.type : parentRec.type;
  if (typeof srcType !== "string" || typeof tgtType !== "string" || !MATRIX.has(`${String(rel.type)}|${srcType}|${tgtType}`)) return `the ${NESTING_PROFILE_ID} matrix forbids ${String(rel.type)} from ${String(srcType)} to ${String(tgtType)}`; return null; }
function explicitOf(input: ProjectionInput, key: string, rec: Rec, diagnostics: CodecDiagnostic[]): { key?: string; from?: TraceSegment[]; bad?: boolean } { const path = occPath(key);
  const holder = typeof rec.group === "string" && isRecord(input.groups[rec.group]) ? (input.groups[rec.group] as Rec) : undefined;
  if (rec.nestedBy !== undefined && holder?.nestedBy !== undefined && rec.nestedBy !== holder.nestedBy) { diagnostics.push(diag("codec-nesting-ambiguous-relation", join(path, "nestedBy"), `occurrence ${key} selects two nesting relations: ${String(rec.nestedBy)} and ${String(holder.nestedBy)}`)); return { bad: true }; }
  if (rec.nestedBy !== undefined) return nonBlankField(rec.nestedBy, join(path, "nestedBy"), diagnostics) ? { key: rec.nestedBy, from: ["viewDocument", "entityOccurrences", key, "nestedBy"] } : { bad: true };
  if (holder?.nestedBy !== undefined) {
    const groupPath = join(join("viewDocument.groups", String(rec.group)), "nestedBy");
    return nonBlankField(holder.nestedBy, groupPath, diagnostics) ? { key: holder.nestedBy, from: ["viewDocument", "groups", String(rec.group), "nestedBy"] } : { bad: true };
  }
  return {};
}
/** Resolves the `nestedBy` key for one declared placement, or refuses it. */
export function resolveNestedBy(input: ProjectionInput, log: TraceLog, diagnostics: CodecDiagnostic[], at: readonly TraceSegment[], key: string, record: Rec, parentOcc: string): string | undefined {
  const path = occPath(key);
  if (parentOcc === key) return undefined; // checkNestingTree refuses the self-parent
  const parent = entityOf(input, parentOcc);
  if (parent === undefined) {
    if (!Object.hasOwn(input.entityOccurrences, parentOcc)) diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "parent"), `parent occurrence ${parentOcc} is not in the view; available occurrences: ${avail(input.entityOccurrences)}`));
    return undefined;
  }
  const child = entityOf(input, key); if (child === undefined) return undefined; // the node loop already refused its entity ref
  const explicit = explicitOf(input, key, record, diagnostics); if (explicit.bad) return undefined;
  let authored: string | undefined;
  if (record.nestingType !== undefined && nonBlankField(record.nestingType, join(path, "nestingType"), diagnostics)) authored = record.nestingType;
  const authoredConflict = (relKey: string, relType: unknown): boolean => {
    if (authored === undefined || authored === relType) return false; diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestingType"), `authored nestingType ${authored} conflicts with relation ${relKey} type ${String(relType)}`)); return true;
  };
  if (explicit.key !== undefined) {
    const relRec = input.relations[explicit.key];
    if (!isRecord(relRec)) { diagnostics.push(diag("codec-nesting-missing-relation", join(path, "nestedBy"), `relation ${explicit.key} is missing from the model; available relations: ${avail(input.relations)}`)); return undefined; }
    const rule = typeof relRec.type === "string" ? nestingRuleFor(relRec.type) : undefined;
    if (rule === undefined) { diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestedBy"), `relation ${explicit.key} has type ${String(relRec.type)}, which cannot carry formal nesting (${NESTING_ELIGIBLE_TYPES.join(", ")})`)); return undefined; }
    const problem = relationProblem(relRec, rule, parent.rec, child.rec, parent.ent, child.ent);
    if (problem !== null) { diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestedBy"), problem)); return undefined; }
    if (authoredConflict(explicit.key, relRec.type)) return undefined;
    return log.copy(at, explicit.from!, explicit.key);
  }
  const matching: { key: string; problem: string }[] = []; const eligible: string[] = [];
  for (const rk of sortedKeys(input.relations)) {
    const rr = input.relations[rk]; if (!isRecord(rr) || typeof rr.type !== "string") continue;
    const rule = nestingRuleFor(rr.type); if (rule === undefined) continue;
    const ends = rr.endpoints; if (!Array.isArray(ends) || ends.length !== 2 || !isRecord(ends[0]) || !isRecord(ends[1])) continue;
    if (![ends[0]!.target, ends[1]!.target].includes(parent.ent) || ![ends[0]!.target, ends[1]!.target].includes(child.ent)) continue;
    const problem = relationProblem(rr, rule, parent.rec, child.rec, parent.ent, child.ent);
    if (problem === null) eligible.push(rk); else matching.push({ key: rk, problem });
  }
  if (eligible.length > 1) { diagnostics.push(diag("codec-nesting-ambiguous-relation", join(path, "nestedBy"), `multiple eligible relations join ${parent.ent} to ${child.ent}: ${eligible.join(", ")}; select one with nestedBy`)); return undefined; }
  if (eligible.length === 1) { const relKey = eligible[0]!; if (authoredConflict(relKey, (input.relations[relKey] as Rec).type)) return undefined; return log.copy(at, ["semanticSubgraph", "relations", relKey, "id"], relKey); }
  if (matching.length > 0) { diagnostics.push(diag("codec-nesting-invalid-relation", join(path, "nestedBy"), matching[0]!.problem)); return undefined; }
  if (child.rec.profile === NESTING_PROFILE_ID || child.rec.profile === "archi@1") diagnostics.push(diag("codec-nesting-missing-relation", join(path, "nestedBy"), `no eligible model relation joins ${parent.ent} to ${child.ent}; available relations: ${avail(input.relations)}`));
  return undefined;
}
function declaredParents(input: ProjectionInput): Map<string, string> { const parents = new Map<string, string>();
  for (const key of sortedKeys(input.entityOccurrences)) {
    const rec = input.entityOccurrences[key]; if (!isRecord(rec)) continue;
    let parent: string | undefined;
    if (typeof rec.parent === "string" && rec.parent.trim() !== "") parent = rec.parent;
    else if (rec.parent === undefined && typeof rec.group === "string") { const holder = input.groups[rec.group]; if (isRecord(holder) && typeof holder.occurrence === "string" && holder.occurrence.trim() !== "") parent = holder.occurrence; }
    if (parent !== undefined) parents.set(key, parent);
  }
  return parents; }
/** Refuses self-parenting and cycles in the declared occurrence forest. */
export function checkNestingTree(input: ProjectionInput, diagnostics: CodecDiagnostic[]): void {
  const parents = declaredParents(input);
  for (const [key, parent] of parents) if (parent === key) diagnostics.push(diag("codec-nesting-invalid-tree", join(occPath(key), "parent"), `occurrence ${key} cannot parent itself; available occurrences: ${avail(input.entityOccurrences)}`));
  const reported = new Set<string>();
  for (const start of [...parents.keys()].sort()) {
    const chain: string[] = []; const at = new Map<string, number>(); let cur: string | undefined = start; let cycle: string[] = [];
    while (cur !== undefined && parents.has(cur)) {
      if (at.has(cur)) { cycle = chain.slice(at.get(cur)); break; }
      at.set(cur, chain.length); chain.push(cur); cur = parents.get(cur);
    }
    for (const member of cycle) { if (reported.has(member)) continue; reported.add(member); diagnostics.push(diag("codec-nesting-invalid-tree", join(occPath(member), "parent"), `parent forest contains a cycle through ${cycle.join(" to ")}`)); }
  }
}
/** Projects declared zones (presentation only; never formal parents). */
export function zonesOf(input: ProjectionInput, log: TraceLog, diagnostics: CodecDiagnostic[], at: readonly TraceSegment[]): readonly PivotZone[] | undefined {
  const raw = input.zones; if (raw === undefined) return undefined;
  const zones: PivotZone[] = []; const seenZones = new Set<string>();
  raw.forEach((zoneRec, i) => {
    const path = join("viewDocument.zones", String(i)); const from: TraceSegment[] = ["viewDocument", "zones", i];
    if (!isRecord(zoneRec)) { diagnostics.push(invalid(path, "a zone is an object")); return; }
    if (!nonBlankField(zoneRec.zone, join(path, "zone"), diagnostics)) return;
    const zoneId = zoneRec.zone; const zoneAt = [...at, zones.length];
    if (Object.hasOwn(input.entityOccurrences, zoneId)) diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "zone"), `zone id ${zoneId} collides with an occurrence key; available occurrences: ${avail(input.entityOccurrences)}`));
    if (seenZones.has(zoneId)) diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "zone"), `duplicate zone id ${zoneId}`));
    seenZones.add(zoneId);
    let label: string | undefined;
    if (zoneRec.label !== undefined) { if (typeof zoneRec.label === "string" && zoneRec.label.trim() !== "") label = zoneRec.label; else diagnostics.push(invalid(join(path, "label"), `${join(path, "label")} is a non-blank string when present`)); }
    if (!Array.isArray(zoneRec.members)) { diagnostics.push(invalid(join(path, "members"), `${join(path, "members")} is an array`)); return; }
    const members: string[] = []; const seenMembers = new Set<string>();
    zoneRec.members.forEach((member: unknown, j: number) => {
      const memberPath = join(join(path, "members"), String(j));
      if (!nonBlankField(member, memberPath, diagnostics)) return;
      if (!Object.hasOwn(input.entityOccurrences, member)) diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "members"), `zone ${zoneId} member ${member} is not an occurrence in the view; available occurrences: ${avail(input.entityOccurrences)}`));
      else if (seenMembers.has(member)) diagnostics.push(diag("codec-nesting-invalid-tree", join(path, "members"), `zone ${zoneId} repeats member ${member}`));
      seenMembers.add(member);
      members.push(log.copy([...zoneAt, "members", j], [...from, "members", j], member));
    });
    zones.push({ zone: log.copy([...zoneAt, "zone"], [...from, "zone"], zoneId), ...(label !== undefined ? { label: log.copy([...zoneAt, "label"], [...from, "label"], label) } : {}), members });
  });
  if (zones.length === 0 && raw.length === 0) log.empty(at, ["viewDocument", "zones"]);
  return zones;
}
