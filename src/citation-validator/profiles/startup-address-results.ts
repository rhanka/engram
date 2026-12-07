// Lot E6a2: startup-address results.ndjson into entity slots (row E6a2; E6a1 builder recomputes §4.2 digests per REVIEW-e5b2-r2 §1.3).
import { isRecord } from "../../model-schemas.js";
import { sha256Hex } from "../../ontology-guardian/canonical.js";
import { computeSlotVerdictState } from "../iterator.js";
import { createCitationResolver, directCaptureProvenance } from "../resolve.js";
import { makeStartupAiBuilder, type StartupBase, type StartupPacket } from "./startup-address-base.js";
import type { AnnotationOntologyContext, CitationRecord, EntityFieldSlot, FrozenSourceRef, SerializedOntologyStreamWire, Sha256Hex, ValidationEntityItem, ValidationMode } from "../types.js";
const fail = (msg: string): never => { throw Object.assign(new Error(`citation-validator: ${msg}`), { name: "SchemaFailure", exitCode: 2 as const }); };
const need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) fail(msg); };
// §2.2 per-entity subjectVersion (SHA-256 over { sourceShas, fieldSchemaPin }):
// E9 computes the recipe from packet page shas; this adapter only validates
// opaque 64-hex inputs (the mission digest MUST NOT be used as a subject version).
const svOf = (m: Readonly<Record<string, unknown>>, id: string): Sha256Hex =>
  { need(typeof m[id] === "string" && /^[0-9a-f]{64}$/.test(m[id] as string), "malformed subjectVersion"); return m[id] as Sha256Hex; };
export interface StartupResultsOptions { readonly ontology: AnnotationOntologyContext; readonly subjectVersions: Readonly<Record<string, Sha256Hex>>; readonly mode: ValidationMode; readonly modelLabel?: string; readonly runRef?: string; readonly captureDir: string; readonly resultsText: string }
const rowsById = (text: string): Map<string, Record<string, unknown>> => { const m = new Map<string, Record<string, unknown>>();
  for (const line of text.split("\n")) { if (!line.trim()) continue; let r: unknown; try { r = JSON.parse(line); } catch { fail("malformed results jsonl"); }
    need(isRecord(r), "malformed results row"); if (r.type === "summary") continue; need(typeof r.id === "string", "malformed results row"); need(!m.has(r.id), "duplicate results row"); m.set(r.id, r); } return m; };
const modelOf = (row: Record<string, unknown>, label?: string): { model: string; version: string | null } => { const mesh = isRecord(row.mesh) ? row.mesh : null; need(row.mesh === undefined || row.mesh === null || mesh !== null, "malformed mesh ref");
  need(mesh === null || (typeof mesh.provider === "string" && (mesh.provider as string).trim() !== "" && typeof mesh.model === "string" && (mesh.model as string).trim() !== ""), "malformed mesh ref");
  need(row.effort_declared === undefined || row.effort_declared === null || typeof row.effort_declared === "string", "malformed effort_declared"); const model = (mesh !== null ? mesh.model : undefined) ?? row.model_declared ?? label; need(typeof model === "string" && model.trim() !== "", "missing model label");
  return { model: model as string, version: mesh === null ? null : `${mesh.provider}/${mesh.model}` }; };
const subOf = (item: unknown, name: string) => { need(!isRecord(item) || !Object.hasOwn(item, name) || isRecord((item as Record<string, unknown>)[name]), "malformed results subfield"); const raw = isRecord(item) && isRecord((item as Record<string, unknown>)[name]) ? (item as Record<string, unknown>)[name] as Record<string, unknown> : ({} as Record<string, unknown>); const v = raw.value ?? null;
  need(v === null || (typeof v === "string" && v.trim() !== ""), "malformed results value"); need(!Object.hasOwn(raw, "quote") || raw.quote === null || raw.quote === undefined || typeof raw.quote === "string", "malformed results quote"); const q = typeof raw.quote === "string" && raw.quote.trim() !== "" ? raw.quote : null;
  const s = raw.sha256 ?? null; need(s === null || typeof s === "string", "malformed results sha256");
  return { value: v as string | null, quote: q, sha: s as string | null, bad: raw.reason === "unverified_quote" }; };
export function buildStartupResultEntities(base: StartupBase, opts: StartupResultsOptions): { entities: ValidationEntityItem[]; streams: SerializedOntologyStreamWire[] } {
  const blind = opts.mode === "blind-author", rows = blind ? new Map<string, Record<string, unknown>>() : rowsById(opts.resultsText);
  const resolve = createCitationResolver(opts.captureDir);
  const office = base.mission.specs.find((s) => s.name === "office"); need(office !== undefined && office.kind === "record", "mission lacks office record");
  const subs = (office.subFields ?? []).map((s) => s.name), over = base.mission.specs.some((s) => s.name === "overflow_canadian_offices"), runRef = opts.runRef ?? `results:sha256:${sha256Hex(opts.resultsText).slice(0, 16)}`;
  const entities: ValidationEntityItem[] = [], streams: SerializedOntologyStreamWire[] = [];
  const cite = blind ? () => [] as CitationRecord[] : (u: { quote: string | null; sha: string | null; bad: boolean }) => (u.quote === null && u.sha === null && !u.bad ? [] : [resolve({ sha256: u.sha, quote: u.quote })]);
  const seal = (id: string, key: string, path: string, value: string | null, bad: boolean, cites: readonly CitationRecord[], f: { groupKey: string | null; fieldName: string; subFieldName: string | null; groupRole?: "presence" | "member"; readOnly?: boolean }, build: null | ReturnType<typeof makeStartupAiBuilder>): { slot: EntityFieldSlot; entries: { revision: number; contentDigest: string }[] } => {
    const stream = { scopeRef: opts.ontology.scopeRef, subjectRef: id, slot: key }, at = { stream, subjectVersion: svOf(opts.subjectVersions, id), fieldSchema: opts.ontology.fieldSchemaPin, mode: opts.mode };
    const shape = { slotKey: key, groupKey: f.groupKey, ...(f.groupRole !== undefined && { groupRole: f.groupRole }), fieldName: f.fieldName, subFieldName: f.subFieldName, fieldPath: path, label: key, ...(f.readOnly === true && { readOnly: true as const }), citations: cites };
    const meta = { fieldPath: path, ...(f.readOnly === true && { readOnly: true as const }), ...(f.groupRole !== undefined && { groupRole: f.groupRole }) };
    if (build === null) return { slot: { ...shape, proposed: null, currentState: computeSlotVerdictState([], meta, at) }, entries: [] };
    const entry = build({ bundle: { ontology: opts.ontology } as never, entity: { entityId: id, subjectVersion: svOf(opts.subjectVersions, id) } as never, slot: { slotKey: key, citations: cites, fieldPath: path, proposed: { value, ambiguous: bad } } as never, expectedRevision: 0 });
    return { slot: { ...shape, proposed: { aiRevision: entry.revision, valueRef: { revision: entry.revision, contentDigest: entry.contentDigest }, value, ambiguous: bad }, currentState: computeSlotVerdictState([entry], meta, at) }, entries: [entry] }; };
  const emit = (packet: StartupPacket, outs: { slot: EntityFieldSlot; entries: { revision: number; contentDigest: string }[] }[]): void => { const seen = new Map<string, FrozenSourceRef>();
    for (const { slot } of outs) for (const c of slot.citations) if (c.sourceId !== null && !seen.has(c.sourceId)) seen.set(c.sourceId, { sourceId: c.sourceId, sha256: c.sourceId, modality: "html", displayLabel: `Document ${seen.size + 1} (sha256:${c.sourceId.slice(0, 8)})`, provenance: directCaptureProvenance(c.sourceId) });
    entities.push({ entityId: packet.id, displayLabel: packet.id, subjectVersion: svOf(opts.subjectVersions, packet.id), ...(packet.status !== "ok" && { sourceStatus: packet.status }), sources: [...seen.values()], slots: outs.map((s) => s.slot) }); for (const { slot, entries } of outs) streams.push({ stream: { scopeRef: opts.ontology.scopeRef, subjectRef: packet.id, slot: slot.slotKey }, subjectVersion: svOf(opts.subjectVersions, packet.id), entries: entries as unknown as Record<string, unknown>[] }); };
  for (const packet of base.packets) {
    if (packet.status !== "ok") { need(blind || typeof opts.modelLabel === "string", "missing model label");
      emit(packet, [seal(packet.id, "capture.__terminal_audit", "capture.__terminal_audit", packet.status, false, [], { groupKey: null, fieldName: "capture.__terminal_audit", subFieldName: null, readOnly: true }, blind ? null : makeStartupAiBuilder({ mission: base.mission, model: opts.modelLabel as string, runRef, packets: base.packets }))]); continue; }
    const row = rows.get(packet.id);
    if (row === undefined) { if (!blind) fail("missing results row");
      const outs = [seal(packet.id, "office[0].__presence", "office", null, false, [], { groupKey: "office[0]", groupRole: "presence", fieldName: "office", subFieldName: null }, null)];
      for (const sub of subs) outs.push(seal(packet.id, `office[0].${sub}`, `office.${sub}`, null, false, [], { groupKey: "office[0]", groupRole: "member", fieldName: "office", subFieldName: sub }, null));
      if (over) outs.push(seal(packet.id, "overflow_canadian_offices", "overflow_canadian_offices", null, false, [], { groupKey: null, fieldName: "overflow_canadian_offices", subFieldName: null }, null)); emit(packet, outs); continue; }
    const { model, version } = modelOf(row, opts.modelLabel);
    const build = makeStartupAiBuilder({ mission: base.mission, model, ...(version !== null && { modelVersion: version }), runRef, ...(typeof row.effort_declared === "string" && row.effort_declared !== "" ? { effort: row.effort_declared } : {}), packets: base.packets });
    const f = row.fields; need(isRecord(f) || f === null, "malformed results fields");
    const off = f === null ? [] : (need(isRecord(f.office) && Array.isArray(f.office.values), "malformed office values"), (f.office.values as unknown[]).slice(0, office.maxValues)), outs: { slot: EntityFieldSlot; entries: { revision: number; contentDigest: string }[] }[] = [];
    if (off.length === 0) outs.push(seal(packet.id, "office[0].__presence", "office", null, f === null, [], { groupKey: "office[0]", groupRole: "presence", fieldName: "office", subFieldName: null }, build));
    off.forEach((item, i) => { need(isRecord(item), "malformed office item");
      outs.push(seal(packet.id, `office[${i}].__presence`, "office", "present", false, [], { groupKey: `office[${i}]`, groupRole: "presence", fieldName: "office", subFieldName: null }, build));
      for (const sub of subs) { const u = subOf(item, sub); outs.push(seal(packet.id, `office[${i}].${sub}`, `office.${sub}`, u.value, u.bad, cite(u), { groupKey: `office[${i}]`, groupRole: "member", fieldName: "office", subFieldName: sub }, build)); } });
    if (over) { const u = f === null ? { value: null as string | null, quote: null as string | null, sha: null as string | null, bad: true } : subOf(f, "overflow_canadian_offices");
      outs.push(seal(packet.id, "overflow_canadian_offices", "overflow_canadian_offices", u.value, u.bad, cite(u), { groupKey: null, fieldName: "overflow_canadian_offices", subFieldName: null }, build)); }
    emit(packet, outs); }
  return { entities, streams }; }
