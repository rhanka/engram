// Lot E6a1: startup-address capture/audit/mission loader + deterministic AI envelope (row E6a1 + REVIEW-e5b2-r2 §1.3).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { parseEntry } from "../src/annotation-trust/parse.js";
import type { Entry } from "../src/annotation-trust/types.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js";
import { resumeBundle } from "../src/citation-validator/resume.js";
import { bundleDigestOf } from "../src/citation-validator/schemas.js";
import { digestOfPreimage, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { POLICY_REF, RECORDER_REF, requestIdOf } from "../src/citation-validator/seal-entry.js";
import { buildPrompt, loadMission } from "../src/scrap/extract.js";
import { loadStartupBase, makeStartupAiBuilder, startupFieldSchemaPin } from "../src/citation-validator/profiles/startup-address-base.js";
import type { AnnotationOntologyContext, CitationValidatorBundleManifest, EntityFieldSlot } from "../src/citation-validator/types.js";

const sv1 = "1".repeat(64), sv2 = "2".repeat(64), c = "d".repeat(64);
const MISSION = { instruction: "Extract office addresses.", fields: [{ name: "office", kind: "record", max_values: 3, fields: [{ name: "street", instruction: "House number and street" }, { name: "unit" }, { name: "city" }, { name: "province" }, { name: "postal_code" }, { name: "country" }, { name: "office_role" }] }, { name: "overflow_canadian_offices" }] };
const STATE = [{ id: "pkt-html-1", status: "ok", captured_at: "2026-11-28T10:00:00.000Z" }, { id: "pkt-html-2", status: "ok", captured_at: "2026-11-28T11:00:00.000Z" }];
const AUDIT = [{ id: "pkt-term-1", capture_status: "timeout", captured_at: "2026-11-28T12:00:00.000Z", stratum_id: "S3_TERM_X" }, { id: "pkt-term-2", status: "dns", stratum_id: "S3_TERM_Y" }];
const ontOf = (fieldSchemaPin: AnnotationOntologyContext["fieldSchemaPin"]): AnnotationOntologyContext => ({ profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"], profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin, scopeRef: "local:citation-validator:startup-address" });
const aiOf = (ont: AnnotationOntologyContext, value: string | null, sv: string): Entry => { const action = { kind: "assert", value: { kind: "field", schema: ont.fieldSchemaPin, field: "office.street", value } }, actor = { kind: "ai", actorRef: "pipeline:engram-scrap:synth", model: "synth", channel: "pipeline", modelVersion: null, promptDigest: c, runRef: "run-1", promptId: "mission:0", inputDigest: sv }, stream = { scopeRef: ont.scopeRef, subjectRef: "pkt-html-1", slot: "office[0].street" }, rest = { stream, template: ont.templateRef, profile: ont.profilePin, pinsDigest: digestOfPreimage({ template: ont.templateRef, profile: ont.profilePin, ruleSheet: ont.ruleSheetPin, fieldSchema: ont.fieldSchemaPin }), resultDigest: c, revision: 1, expectedRevision: 0, replacesHuman: null, requestId: "77777777-7777-4777-8777-000000000001", commandDigest: c, recorderRef: RECORDER_REF, policyRef: POLICY_REF, authorityReceiptRef: "local-ai:0", recordedAt: "2026-11-28T10:00:00.000Z", subjectVersion: sv, actor, action, evidence: { citations: [], evidenceRefs: [] } }; return parseEntry({ ...rest, contentDigest: digestOfPreimage(rest) }, { live: false }); };
const slotOf = (ont: AnnotationOntologyContext, xs: readonly Entry[], sv: string): EntityFieldSlot => { const ai = xs.at(-1)!, v = ((ai.action as { value: { value: string | null } }).value).value, stream = { scopeRef: ont.scopeRef, subjectRef: "pkt-html-1", slot: "office[0].street" }; return { slotKey: stream.slot, groupKey: "office[0]", groupRole: "member", fieldName: "office", subFieldName: "street", fieldPath: "office.street", label: stream.slot, citations: [], proposed: { aiRevision: ai.revision, valueRef: { revision: ai.revision, contentDigest: ai.contentDigest }, value: v, ambiguous: false }, currentState: computeSlotVerdictState(xs, { fieldPath: "office.street", groupRole: "member" }, { stream, subjectVersion: sv, fieldSchema: ont.fieldSchemaPin, mode: "review-proposed" }) }; };
const bundleOf = (ont: AnnotationOntologyContext, xs: readonly Entry[], sv: string, createdAt: string): CitationValidatorBundleManifest => { const mode = "review-proposed" as const, stream = { scopeRef: ont.scopeRef, subjectRef: "pkt-html-1", slot: "office[0].street" }, core = { schema: "engram.citation-validator.bundle/v1" as const, createdAt, profile: { id: "startup-address", version: "1.0.0", label: "Startup" }, mode, partitionScope: "eval", ontology: ont, fieldSchema: [], rejectReasons: [], sources: {}, entities: [{ entityId: "pkt-html-1", displayLabel: "pkt-html-1", partition: "eval", subjectVersion: sv, sources: [], slots: [slotOf(ont, xs, sv)] }], streams: [{ stream, subjectVersion: sv, partition: "eval", entries: xs as unknown as Record<string, unknown>[] }] }; return { ...core, bundleDigest: bundleDigestOf(core) }; };

it("loadsCaptureAuditAndMissionWithSyntheticTerminalAuditFieldAndRawMissionDigest", () => { const d = dirOf(STATE, AUDIT); try {
    const raw = readFileSync(d.missionPath, "utf8");
    const a = loadStartupBase(d.dir, d.missionPath, d.auditPath), b = loadStartupBase(d.dir, d.missionPath, d.auditPath);
    expect(a.packets.map((p) => [p.id, p.status, p.capturedAt])).toEqual([["pkt-html-1", "ok", "2026-11-28T10:00:00.000Z"], ["pkt-html-2", "ok", "2026-11-28T11:00:00.000Z"], ["pkt-term-1", "timeout", "2026-11-28T12:00:00.000Z"], ["pkt-term-2", "dns", null]]);
    expect(JSON.stringify(a.packets)).not.toContain("stratum_id");
    expect(a.fieldSchema.at(-1)).toStrictEqual({ name: "capture.__terminal_audit", kind: "scalar", maxValues: 1, label: "Terminal capture audit status", readOnly: true }); expect(a.fieldSchema[1]).toStrictEqual({ name: "overflow_canadian_offices", kind: "scalar", maxValues: 1, label: "overflow_canadian_offices" });
    expect(a.fieldSchema[0]).toStrictEqual({ name: "office", kind: "record", maxValues: 3, label: "office",
    subFields: ["street", "unit", "city", "province", "postal_code", "country", "office_role"].map((n) => (n === "street" ? { name: n, label: n, instruction: "House number and street" } : { name: n, label: n })) });
    expect(startupFieldSchemaPin(a.fieldSchema)).toStrictEqual({ id: "startup-address", version: "1.0.0",
    contentDigest: digestOfPreimage(a.fieldSchema) });
    expect(a.mission.digest).toBe(sha256Hex(raw));
    expect(a.createdAt).toBe("2026-11-28T12:00:00.000Z");
    expect([b.createdAt, JSON.stringify(b.packets), JSON.stringify(b.fieldSchema)]).toEqual([a.createdAt, JSON.stringify(a.packets), JSON.stringify(a.fieldSchema)]);
  } finally { rmSync(d.dir, { recursive: true, force: true }); }
});

it("buildsKPlusOneAiEnvelopeWithRecomputedDigestsAndDatedRecordedAt", () => { const { dir, missionPath, auditPath } = setupOf(); try {
    const loaded = loadMission(missionPath), promptDigest = sha256Hex(buildPrompt(loaded.mission, loaded.names, ""));
    const run = () => { const base = loadStartupBase(dir, missionPath, auditPath), ont = ontOf(startupFieldSchemaPin(base.fieldSchema));
      const ai1 = aiOf(ont, "100 Rue Synthetique", sv1), b1 = bundleOf(ont, [ai1], sv1, base.createdAt);
      const target = bundleOf(ont, [aiOf(ont, "200 Rue Synthetique", sv2)], sv2, base.createdAt);
      const ledger = { schema: "engram.citation-validator.verdicts/v1", bundleDigest: b1.bundleDigest, authorRef: "reviewer:synth", partitionScope: "eval", profile: { id: "startup-address", version: "1.0.0" }, ontology: { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateDigestSha256: ont.templateRef.templateDigestSha256 }, streams: [{ stream: { scopeRef: ont.scopeRef, subjectRef: "pkt-html-1", slot: "office[0].street" }, subjectVersion: sv1, partition: "eval", entries: [ai1] }] };
      return resumeBundle(target, ledger, { originatingBundles: [b1], buildAiEntry: makeStartupAiBuilder({ mission: base.mission, model: "synth-model", modelVersion: "prov/synth", runRef: "run-e6a1", packets: base.packets }) }); };
    const r1 = run(), r2 = run(), k1 = r1.bundle.streams![0]!.entries[1]!, o = r1.bundle.ontology, action = (k1 as unknown as { action: unknown }).action;
    expect(k1.pinsDigest).toBe(digestOfPreimage({ template: o.templateRef, profile: o.profilePin, ruleSheet: o.ruleSheetPin, fieldSchema: o.fieldSchemaPin }));
    expect([k1.resultDigest, k1.commandDigest]).toEqual([digestOfPreimage(action), digestOfPreimage({ stream: k1.stream, subjectVersion: sv2, expectedRevision: 1, replacesHuman: null, actor: k1.actor, action })]);
    expect(k1.contentDigest).toBe(digestOfPreimage(Object.fromEntries(Object.entries(k1).filter(([k]) => k !== "contentDigest"))));
    expect(k1.actor).toMatchObject({ model: "synth-model", modelVersion: "prov/synth", runRef: "run-e6a1", promptDigest });
    expect(k1.recordedAt).toBe("2026-11-28T10:00:00.000Z");
    expect(r1.bundle.entities![0]!.slots[0]!.proposed!.valueRef.contentDigest).toBe(k1.contentDigest);
    expect(JSON.stringify(r1.bundle.streams)).toBe(JSON.stringify(r2.bundle.streams));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const dirOf = (state: unknown[], audit?: unknown[] | null) => { const dir = mkdtempSync(join(tmpdir(), "e6a1-"));
  writeFileSync(join(dir, "state.jsonl"), state.map((r) => typeof r === "string" ? r : JSON.stringify(r)).join("\n") + "\n");
  const missionPath = join(dir, "mission.json"); writeFileSync(missionPath, JSON.stringify(MISSION));
  const auditPath = audit == null ? undefined : join(dir, "terminal-audit.jsonl");
  if (auditPath !== undefined) writeFileSync(auditPath, audit!.map((r) => typeof r === "string" ? r : JSON.stringify(r)).join("\n") + "\n");
  return { dir, missionPath, auditPath }; };
const exitOf = (fn: () => unknown): unknown => { try { fn(); return "nothrow"; } catch (e) { return (e as { exitCode?: unknown }).exitCode; } };
const setupOf = (state: unknown[] = STATE, audit: unknown[] | null | undefined = AUDIT) => { const d = dirOf(state, audit);
  const base = loadStartupBase(d.dir, d.missionPath, d.auditPath), ont = ontOf(startupFieldSchemaPin(base.fieldSchema));
  const build = (slot: unknown, over: { entityId?: string; effort?: string; init?: unknown } = {}) =>
  makeStartupAiBuilder({ mission: base.mission, model: "synth-model", runRef: "run-e6a1", packets: base.packets,
  ...(over.effort !== undefined ? { effort: over.effort } : {}) } as never)({ bundle: { ontology: ont, createdAt: base.createdAt },
  ...(over.init !== undefined ? { initialAiEntry: over.init } : {}), entity: { entityId: over.entityId ?? "pkt-html-1",
  subjectVersion: sv2 }, slot, expectedRevision: 1 } as never); return { ...d, base, ont, build }; };

it("sealsSlotCitationsAndFreezesUndatedRecordedAt", () => { const s = setupOf(); try {
  const cite = { source_file: `snapshots/${sv2}.html`, docSha: sv2, quote: "Synthetic quote" }; const cite2 = { source_file: `snapshots/${sv1}.html`, docSha: sv1, quote: "Second synthetic quote" };
  const slot = { slotKey: "office[0].street", fieldPath: "office.street",
  citations: [{ ontologyCitation: cite }, { ontologyCitation: null }, { ontologyCitation: cite2 }], proposed: { value: "x", ambiguous: false } };
  expect(s.build(slot).evidence).toStrictEqual({ citations: [cite, cite2], evidenceRefs: [] });
  expect(s.build({ ...slot, citations: [] }, { entityId: "pkt-term-2" }).recordedAt).toBe("1970-01-01T00:00:00.000Z");
  expect(s.build({ ...slot, citations: [] }, { entityId: "pkt-term-2", init: s.build(slot) }).recordedAt).toBe("2026-11-28T10:00:00.000Z"); expect(s.build({ ...slot, citations: [] }, { entityId: "pkt-html-1", init: s.build({ ...slot, citations: [] }, { entityId: "pkt-html-2" }) }).recordedAt).toBe("2026-11-28T10:00:00.000Z");
  const u = setupOf([{ id: "p1", status: "ok" }], null); try { expect(u.base.createdAt).toBe("1970-01-01T00:00:00.000Z");
  } finally { rmSync(u.dir, { recursive: true, force: true }); }
  } finally { rmSync(s.dir, { recursive: true, force: true }); } });

it("rejectsMalformedCaptureRows", () => { const bad: unknown[][] = [[{ id: "p1", status: "bogus" }],
  [{ id: "p1", status: "ok", captured_at: "not-a-date" }], [{ id: "p1", status: "ok", captured_at: 42 }], [{ status: "ok" }],
  [{ id: "  ", status: "ok" }], ["{bad json"], [{ id: "p1", capture_status: "bogus", status: "ok" }]];
  for (const st of bad) { const d = dirOf(st); try { expect(exitOf(() => loadStartupBase(d.dir, d.missionPath))).toBe(2);
  } finally { rmSync(d.dir, { recursive: true, force: true }); } } });

it("pinsExactEnvelopeIdentityForAmbiguousNullEffort", () => { const s = setupOf(); try {
  const pd = sha256Hex(buildPrompt(s.base.mission.mission, s.base.mission.names, ""));
  const slot = { slotKey: "office[0].street", fieldPath: "office.street", citations: [], proposed: { value: null, ambiguous: true } };
  const e = s.build(slot, { effort: "synth-effort" }); expect(e.actor).toStrictEqual({ kind: "ai", actorRef: "pipeline:engram-scrap:synth-model",
  model: "synth-model", channel: "pipeline", modelVersion: null, promptDigest: pd, runRef: "run-e6a1", effort: "synth-effort",
  promptId: `mission:${s.base.mission.digest.slice(0, 16)}`, inputDigest: sv2 });
  expect(e.action).toStrictEqual({ kind: "assert", value: { kind: "field", schema: s.ont.fieldSchemaPin,
  field: "office.street", value: null }, ambiguous: true });
  expect([e.template, e.profile, e.recorderRef, e.policyRef]).toEqual([s.ont.templateRef, s.ont.profilePin, RECORDER_REF, POLICY_REF]);
  expect([e.authorityReceiptRef, e.requestId]).toEqual([`local-ai:${e.commandDigest}`, requestIdOf(e.commandDigest)]);
  } finally { rmSync(s.dir, { recursive: true, force: true }); } });
