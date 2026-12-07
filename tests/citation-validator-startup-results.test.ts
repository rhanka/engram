// Lot E6a2: startup-address results.ndjson into entity slots (row E6a2 + REVIEW-e5b2-r2 §1.3 digest pins).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { digestOfPreimage, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { loadStartupBase, startupFieldSchemaPin } from "../src/citation-validator/profiles/startup-address-base.js";
import { buildStartupResultEntities } from "../src/citation-validator/profiles/startup-address-results.js";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";
import type { AnnotationOntologyContext } from "../src/citation-validator/types.js";

const sv = "3".repeat(64), sv2 = "4".repeat(64);
const MISSION = { instruction: "Extract office addresses.", fields: [{ name: "office", kind: "record", max_values: 3, fields: [{ name: "street" }, { name: "unit" }, { name: "city" }, { name: "province" }, { name: "postal_code" }, { name: "country" }, { name: "office_role" }] }, { name: "overflow_canadian_offices" }] };
const T1 = "Bureau 100 Rue Synthetique, Ville-Exemple QC H0H 0H0 Canada.";
const T1SHA = sha256Hex(`<html><body><p>${T1}</p></body></html>`);
const g = (v: string) => ({ value: v, quote: v, sha256: T1SHA });
const ontOf = (pin: AnnotationOntologyContext["fieldSchemaPin"]): AnnotationOntologyContext => ({ profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"], profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin: pin, scopeRef: "local:citation-validator:startup-address" });
const dirOf = (state: unknown[], audit: unknown[] | null, texts: string[]) => { const dir = mkdtempSync(join(tmpdir(), "e6a2-"));
  mkdirSync(join(dir, "snapshots"), { recursive: true });
  writeFileSync(join(dir, "state.jsonl"), state.map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(join(dir, "mission.json"), JSON.stringify(MISSION));
  const shas = texts.map((t) => { const raw = `<html><body><p>${t}</p></body></html>`, sha = sha256Hex(raw); writeFileSync(join(dir, "snapshots", `${sha}.html`), raw); return sha; });
  const auditPath = audit === null ? undefined : join(dir, "terminal-audit.jsonl");
  if (auditPath !== undefined) writeFileSync(auditPath, audit!.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { dir, missionPath: join(dir, "mission.json"), auditPath, shas }; };
type RunOver = Partial<{ mode: "review-proposed" | "blind-author"; modelLabel: string; runRef: string; subjectVersions?: Record<string, string> }>;
const runOf = (d: { dir: string; missionPath: string; auditPath?: string }, resultsText: string, over: RunOver = {}) => { const base = loadStartupBase(d.dir, d.missionPath, d.auditPath), ont = ontOf(startupFieldSchemaPin(base.fieldSchema));
  return { ont, ...buildStartupResultEntities(base, { ontology: ont, subjectVersions: Object.fromEntries(base.packets.map((p, i) => [p.id, i % 2 ? sv2 : sv])), mode: "review-proposed", captureDir: d.dir, resultsText, ...over }) }; };
const rowOf = (id: string, offices: unknown, extra: Record<string, unknown> = {}) => ({ id, url: `https://example.invalid/${id}`, fields: { office: { values: offices, unverified_dropped: 0, unverified_subfields: 0 }, overflow_canadian_offices: { value: null, quote: null, sha256: null } }, ...extra });
const textOf = (rows: unknown[]) => rows.map((r) => (typeof r === "string" ? r : JSON.stringify(r))).join("\n") + "\n";
const exitOf = (fn: () => unknown): unknown => { try { fn(); return "nothrow"; } catch (e) { return (e as { exitCode?: unknown }).exitCode; } };
const actorOf = (r: { streams: readonly { entries: readonly unknown[] }[] }, i: number) => (r.streams[i]!.entries[0] as { actor: Record<string, unknown> }).actor;
const digestOf = (r: { streams: readonly { entries: readonly unknown[] }[] }, i: number) => (r.streams[i]!.entries[0] as { contentDigest: string }).contentDigest;
const okState = (id: string) => ({ id, status: "ok", captured_at: `2026-11-28T${10 + (id.charCodeAt(id.length - 1) % 3)}:00:00.000Z` });

it("resolvesModelByMeshDeclaredCliPrecedenceWithRowEffortAndRunRef", () => { const d = dirOf(["pkt-1", "pkt-2", "pkt-3", "pkt-9"].map(okState), null, [T1]); try {
  const r1 = rowOf("pkt-1", [{ street: g("100 Rue Synthetique") }], { mesh: { provider: "prov-a", model: "mesh-a" }, model_declared: "decl-a", effort_declared: "eff-a" });
  const r2 = rowOf("pkt-2", [{ street: g("100 Rue Synthetique") }], { model_declared: "decl-b" });
  const r3 = rowOf("pkt-3", [{ street: g("100 Rue Synthetique") }]);
  const text = textOf([r1, r2, r3, rowOf("pkt-9", [{ street: g("100 Rue Synthetique") }], { model_declared: "decl-9" }), { type: "summary", mission_digest: "x" }]);
  const r = runOf(d, text, { modelLabel: "cli-c", runRef: "run-flag" });
  expect([actorOf(r, 0).model, actorOf(r, 0).modelVersion, actorOf(r, 0).effort, actorOf(r, 0).runRef]).toEqual(["mesh-a", "prov-a/mesh-a", "eff-a", "run-flag"]);
  expect([actorOf(r, 9).model, actorOf(r, 9).modelVersion, Object.hasOwn(actorOf(r, 9), "effort")]).toEqual(["decl-b", null, false]);
  expect([actorOf(r, 18).model, r.entities[0]!.subjectVersion, r.entities[1]!.subjectVersion, r.streams[0]!.subjectVersion, (r.streams[0]!.entries[0] as { subjectVersion: string }).subjectVersion, (r.streams[0]!.entries[0] as { actor: { inputDigest: string } }).actor.inputDigest, r.streams[0]!.stream.scopeRef]).toEqual(["cli-c", sv, sv2, sv, sv, sv, r.ont.scopeRef]);
  expect(exitOf(() => runOf(d, textOf([r1, r2, r3, rowOf("pkt-9", [{ street: g("100 Rue Synthetique") }])])))).toBe(2);
  expect(exitOf(() => runOf(d, textOf([r1, r2, r3]), { modelLabel: "cli" }))).toBe(2);
} finally { rmSync(d.dir, { recursive: true, force: true }); } });

it("emitsPresenceSlotsWithRev1DigestsAndEmptyPresenceWithoutAgreement", () => { const d = dirOf([okState("pkt-a"), okState("pkt-b")], null, [T1]); try {
  const text = textOf([rowOf("pkt-a", [{ street: g("100 Rue Synthetique"), city: g("Ville-Exemple") }, { street: g("100 Rue Synthetique") }]), rowOf("pkt-b", [])]);
  const r = runOf(d, text, { modelLabel: "cli" });
  const a = r.entities[0]!, b = r.entities[1]!;
  expect([r.entities.length, a.slots.length, b.slots.length, r.streams.length, a.subjectVersion, b.subjectVersion, (r.streams[0]!.entries[0] as { recordedAt: string }).recordedAt !== (r.streams[17]!.entries[0] as { recordedAt: string }).recordedAt]).toEqual([2, 17, 2, 19, sv, sv2, true]);
  expect(a.slots.filter((s) => s.groupRole === "presence").map((s) => [s.slotKey, s.proposed!.value])).toEqual([[`office[0].__presence`, "present"], [`office[1].__presence`, "present"]]);
  expect(b.slots.map((s) => [s.slotKey, s.proposed!.value, s.citations.length])).toEqual([[`office[0].__presence`, null, 0], ["overflow_canadian_offices", null, 0]]);
  for (const s of a.slots) { expect(s.proposed!.agreement).toBeUndefined(); expect(s.proposed!.valueRef.contentDigest).toBe(digestOf(r, a.slots.indexOf(s))); expect(s.currentState.allowedActions).toEqual(s.readOnly !== true && s.groupRole !== "presence" ? ["confirm", "correct", "reject", "uncertain", "needs-elicitation"] : ["confirm", "reject", "uncertain", "needs-elicitation"]); }
  const e0 = r.streams[0]!.entries[0] as unknown as Record<string, unknown>;
  expect(e0.pinsDigest).toBe(digestOfPreimage({ template: r.ont.templateRef, profile: r.ont.profilePin, ruleSheet: r.ont.ruleSheetPin, fieldSchema: r.ont.fieldSchemaPin }));
  expect(e0.contentDigest).toBe(digestOfPreimage(Object.fromEntries(Object.entries(e0).filter(([k]) => k !== "contentDigest"))));
  expect(actorOf(r, 0).runRef).toBe(`results:sha256:${sha256Hex(text).slice(0, 16)}`);
  for (const e of r.entities) parseValidationEntity(e);
} finally { rmSync(d.dir, { recursive: true, force: true }); } });

it("emitsReadOnlyTerminalAuditSlotAndBlindAuthorWithoutProposals", () => { const d = dirOf([okState("pkt-ok")], [{ id: "pkt-term-1", capture_status: "timeout", captured_at: "2026-11-28T12:00:00.000Z" }], [T1]); try {
  const text = textOf([rowOf("pkt-ok", [{ street: { value: "100 Rue Synthetique", quote: "100 Rue Synthetique", sha256: d.shas[0] } }], { mesh: { provider: "prov-a", model: "mesh-a" } })]);
  const r = runOf(d, text, { modelLabel: "cli" });
  const t = r.entities[1]!;
  expect([r.entities.length, t.slots.length, t.sources.length, t.sourceStatus]).toEqual([2, 1, 0, "timeout"]);
  expect([t.slots[0]!.slotKey, t.slots[0]!.fieldPath, t.slots[0]!.readOnly, t.slots[0]!.proposed!.value, t.slots[0]!.proposed!.aiRevision, t.slots[0]!.currentState.allowedActions]).toEqual(["capture.__terminal_audit", "capture.__terminal_audit", true, "timeout", 1, ["confirm", "reject", "uncertain", "needs-elicitation"]]);
  const rb = runOf(d, text, { mode: "blind-author", modelLabel: "cli" });
  expect(rb.entities.every((e) => e.slots.every((s) => s.proposed === null))).toBe(true);
  expect(rb.streams.every((s) => s.entries.length === 0)).toBe(true);
  expect([rb.entities[0]!.slots[1]!.currentState.allowedActions, rb.entities[1]!.slots[0]!.currentState.allowedActions]).toEqual([["assert"], ["assert"]]);
} finally { rmSync(d.dir, { recursive: true, force: true }); } });

it("handlesUnverifiedQuoteFieldsNullAndMalformedRows", () => { const d = dirOf([okState("pkt-u"), okState("pkt-f")], null, [T1]); try {
  const text = textOf([rowOf("pkt-u", [{ street: g("100 Rue Synthetique"), city: { value: null, quote: null, sha256: null, reason: "unverified_quote" } }]), { id: "pkt-f", url: "https://example.invalid/pkt-f", error: "llm_error", error_detail: "boom", fields: null }]);
  const r = runOf(d, text, { modelLabel: "cli" });
  const city = r.entities[0]!.slots.find((s) => s.slotKey === "office[0].city")!, street = r.entities[0]!.slots.find((s) => s.slotKey === "office[0].street")!;
  expect([city.proposed!.value, city.proposed!.ambiguous, city.citations.length, city.citations[0]!.groundingStatus, city.citations[0]!.ontologyCitation]).toEqual([null, true, 1, "unverified", null]);
  expect([street.proposed!.ambiguous, street.citations[0]!.sourceId, street.citations[0]!.ontologyCitation!.source_file]).toEqual([false, d.shas[0], `snapshots/${d.shas[0]}.html`]);
  const f = r.entities[1]!;
  expect([f.slots.length, f.slots[0]!.slotKey, f.slots[0]!.proposed!.value, f.slots[0]!.proposed!.ambiguous, f.slots[1]!.slotKey, f.slots[1]!.proposed!.ambiguous]).toEqual([2, "office[0].__presence", null, true, "overflow_canadian_offices", true]);
  expect([exitOf(() => runOf(d, textOf(["{bad json"]))), exitOf(() => runOf(d, text, { subjectVersions: { "pkt-u": "xyz", "pkt-f": sv } })), exitOf(() => runOf(d, text, { mode: "blind-author", subjectVersions: { "pkt-u": "xyz", "pkt-f": sv } }))].every((e) => e === 2)).toBe(true);
  expect([exitOf(() => runOf(d, textOf([rowOf("pkt-u", { values: {} }), rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([rowOf("pkt-u", [{ street: "100 Rue Synthetique" }], { model_declared: "m" }), rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([rowOf("pkt-u", [{ street: { value: "v", quote: 42, sha256: T1SHA } }], { model_declared: "m" }), rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([rowOf("pkt-u", [{ street: g("100 Rue Synthetique") }], { mesh: "mesh-a", model_declared: "m" }), rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([rowOf("pkt-u", [{ street: g("100 Rue Synthetique") }], { model_declared: "m", effort_declared: 42 }), rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([rowOf("pkt-u", [{ street: g("100 Rue Synthetique") }], { mesh: { provider: "  ", model: "mesh-a" }, model_declared: "m" }), rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([{ id: "pkt-u", fields: { office: { values: [{ street: g("100 Rue Synthetique") }] }, overflow_canadian_offices: "oops" }, model_declared: "m" }, rowOf("pkt-f", [])]), { modelLabel: "cli" })), exitOf(() => runOf(d, textOf([rowOf("pkt-u", [{ street: g("100 Rue Synthetique") }], { model_declared: "m" }), rowOf("pkt-u", [{ street: g("100 Rue Synthetique") }], { model_declared: "m" }), rowOf("pkt-f", [])]), { modelLabel: "cli" }))].every((e) => e === 2)).toBe(true);
} finally { rmSync(d.dir, { recursive: true, force: true }); } });
