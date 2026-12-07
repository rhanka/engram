// Lot E6a1: startup-address capture/audit/mission loader + deterministic §3.2/§4.2 AI entry builder (row E6a1; supplies E5b2's BuildAiEntry with recomputed §4.2 digests).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntry } from "../../annotation-trust/parse.js";
import type { Entry } from "../../annotation-trust/types.js";
import { digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js";
import type { Pin } from "../../ontology-guardian/types.js";
import { isInstant } from "../../time-reference/format.js";
import { buildPrompt, loadMission, type FieldSpec, type LoadedMission } from "../../scrap/extract.js";
import { POLICY_REF, RECORDER_REF, requestIdOf } from "../seal-entry.js";
import type { BuildAiEntry } from "../resume.js";
import type { FieldSchemaItem } from "../types.js";
const fail = (msg: string): never => { throw Object.assign(new Error(`citation-validator: ${msg}`), { name: "SchemaFailure", exitCode: 2 as const }); };
const need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) fail(msg); };
const STATUSES = ["ok", "dns", "timeout", "http_4xx", "http_5xx", "robots_denied", "blocked_antibot", "empty_js_shell", "invalid_url", "invalid_input"] as const;
export type StartupPacketStatus = (typeof STATUSES)[number];
export interface StartupPacket { readonly id: string; readonly status: StartupPacketStatus; readonly capturedAt: string | null }
export interface StartupBase { readonly packets: readonly StartupPacket[]; readonly mission: LoadedMission; readonly fieldSchema: readonly FieldSchemaItem[]; readonly createdAt: string }
export interface StartupAiBuilderOptions { readonly mission: LoadedMission; readonly model: string; readonly modelVersion?: string | null; readonly runRef: string; readonly effort?: string; readonly packets?: readonly StartupPacket[] }
export const TERMINAL_AUDIT_FIELD: FieldSchemaItem = { name: "capture.__terminal_audit", kind: "scalar", maxValues: 1, label: "Terminal capture audit status", readOnly: true };
const SENTINEL = "1970-01-01T00:00:00.000Z";
const instantOrNull = (v: unknown): string | null => { if (v === undefined || v === null) return null; need(typeof v === "string" && isInstant(v), "malformed captured_at"); return new Date(v).toISOString(); };
const rowsOf = (path: string): Record<string, unknown>[] => readFileSync(path, "utf8").split("\n").filter((l) => l.trim()).map((line, i) => { let r: unknown; try { r = JSON.parse(line); } catch { fail(`malformed jsonl row ${i}`); } need(typeof r === "object" && r !== null, "malformed jsonl row"); return r as Record<string, unknown>; });
const packetOf = (r: Record<string, unknown>): StartupPacket => { need(typeof r.id === "string" && (r.id as string).trim() !== "", "malformed packet id"); const s = r.capture_status ?? r.status; need(typeof s === "string" && (STATUSES as readonly string[]).includes(s), "malformed packet status"); return { id: r.id as string, status: s as StartupPacketStatus, capturedAt: instantOrNull(r.captured_at) }; };
export function startupFieldSchema(specs: readonly FieldSpec[]): FieldSchemaItem[] { return [...specs.map((s) => ({ name: s.name, kind: s.kind, maxValues: s.maxValues, label: s.name, ...(s.subFields !== undefined && { subFields: s.subFields.map((f) => ({ name: f.name, label: f.name, ...(f.instruction !== undefined && { instruction: f.instruction }) })) }) })), TERMINAL_AUDIT_FIELD]; }
export function startupFieldSchemaPin(fieldSchema: readonly FieldSchemaItem[]): Pin { return { id: "startup-address", version: "1.0.0", contentDigest: digestOfPreimage(fieldSchema) }; }
export function loadStartupBase(captureDir: string, missionPath: string, terminalAuditPath?: string): StartupBase { const byId = new Map<string, StartupPacket>(); for (const r of rowsOf(join(captureDir, "state.jsonl"))) { const p = packetOf(r); byId.set(p.id, p); } if (terminalAuditPath !== undefined) for (const r of rowsOf(terminalAuditPath)) { const p = packetOf(r); byId.set(p.id, p); } const packets = [...byId.values()], mission = loadMission(missionPath), dated = packets.map((p) => p.capturedAt).filter((c): c is string => c !== null).sort(); return { packets, mission, fieldSchema: startupFieldSchema(mission.specs), createdAt: dated.at(-1) ?? SENTINEL }; }
export function makeStartupAiBuilder(o: StartupAiBuilderOptions): BuildAiEntry { need(typeof o.model === "string" && o.model.trim() !== "", "missing model");
  need(typeof o.runRef === "string" && o.runRef.trim() !== "", "missing runRef"); const promptId = `mission:${o.mission.digest.slice(0, 16)}`;
  const promptDigest = sha256Hex(buildPrompt(o.mission.mission, o.mission.names, "")); const at = new Map((o.packets ?? []).map((p) => [p.id, p.capturedAt]));
  return ({ bundle, entity, slot, expectedRevision, initialAiEntry }): Entry => { const proposed = slot.proposed;
  need(proposed !== null, "no fresh proposal to seal"); const ontology = bundle.ontology;
  const stream = { scopeRef: ontology.scopeRef, subjectRef: entity.entityId, slot: slot.slotKey }; const actor = { kind: "ai",
  actorRef: `pipeline:engram-scrap:${o.model}`, model: o.model, channel: "pipeline", modelVersion: o.modelVersion ?? null, promptDigest,
  runRef: o.runRef, promptId, inputDigest: entity.subjectVersion, ...(o.effort !== undefined && { effort: o.effort }) };
  const action = { kind: "assert", value: { kind: "field", schema: ontology.fieldSchemaPin, field: slot.fieldPath, value: proposed.value },
  ...(proposed.ambiguous ? { ambiguous: true } : {}) }; const resultDigest = digestOfPreimage(action);
  const pinsDigest = digestOfPreimage({ template: ontology.templateRef, profile: ontology.profilePin, ruleSheet: ontology.ruleSheetPin,
  fieldSchema: ontology.fieldSchemaPin }); const commandDigest = digestOfPreimage({ stream, subjectVersion: entity.subjectVersion,
  expectedRevision, replacesHuman: null, actor, action }); const recordedAt = at.get(entity.entityId) ?? initialAiEntry?.recordedAt ?? SENTINEL;
  const rest = { stream, template: ontology.templateRef, profile: ontology.profilePin, pinsDigest, resultDigest, revision: expectedRevision + 1,
  expectedRevision, replacesHuman: null, requestId: requestIdOf(commandDigest), commandDigest, recorderRef: RECORDER_REF, policyRef: POLICY_REF,
  authorityReceiptRef: `local-ai:${commandDigest}`, recordedAt, subjectVersion: entity.subjectVersion, actor, action,
  evidence: { citations: slot.citations.map((c) => c.ontologyCitation).filter((c) => c !== null), evidenceRefs: [] } };
  return parseEntry({ ...rest, contentDigest: digestOfPreimage(rest) }, { live: false }); }; }
