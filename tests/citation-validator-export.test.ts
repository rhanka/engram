// Lot E7a: per-half export & m1 lock tests (§4.3, §5.1, §6.3 row E7a).
import { readFileSync } from "node:fs"; import { expect, it } from "vitest"; import { parseEntry } from "../src/annotation-trust/parse.js";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js"; import type { Entry } from "../src/annotation-trust/types.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js"; import { exportLedger } from "../src/citation-validator/export.js";
import { bundleDigestOf } from "../src/citation-validator/schemas.js"; import { sealEntry } from "../src/citation-validator/seal-entry.js";
import { canonicalBytes, digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import type { AnnotationOntologyContext, AnnotationVerdictEvent, CitationValidatorBundleManifest, EntityFieldSlot, ValidationMode } from "../src/citation-validator/types.js";
const fx = JSON.parse(readFileSync(new URL("./fixtures/citation-validator/replay-base.v1.json", import.meta.url), "utf8")), [sv1, c] = ["1", "d"].map((x) => x.repeat(64)) as [string, string];
const ont: AnnotationOntologyContext = { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"], profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin: { id: "synth-schema", version: "1.0.0", contentDigest: c }, scopeRef: fx.scopeRef };
const stE = { scopeRef: ont.scopeRef, subjectRef: fx.entityId as string, slot: "office[0].street" }, stS = { scopeRef: ont.scopeRef, subjectRef: fx.sealedEntityId as string, slot: "office[0].street" };
const fails = (fn: () => unknown, re?: RegExp) => { let err: unknown; try { fn(); } catch (e) { err = e; } expect(err).toMatchObject({ name: "SchemaFailure", exitCode: 2 }); if (re) expect((err as Error).message).toMatch(re); return (err as Error).message; };
const aiOf = (value: string | null, stream = stE): Entry => { const r = { ...fx.aiRest, stream, template: ont.templateRef, profile: ont.profilePin, pinsDigest: digestOfPreimage({ template: ont.templateRef, profile: ont.profilePin, ruleSheet: ont.ruleSheetPin, fieldSchema: ont.fieldSchemaPin }), resultDigest: c, revision: 1, expectedRevision: 0, replacesHuman: null, commandDigest: c, authorityReceiptRef: `local-ai:${c}`, subjectVersion: sv1, actor: { ...fx.aiRest.actor, promptDigest: c }, action: { kind: "assert", value: { kind: "field", schema: ont.fieldSchemaPin, field: "office.street", value } } }; return parseEntry({ ...r, contentDigest: digestOfPreimage(r) }, { live: false }); };
const ev = (over: object = {}): AnnotationVerdictEvent => ({ ...fx.eventBase, stream: stE, subjectVersion: sv1, ...over }) as AnnotationVerdictEvent;
const mkSlot = (xs: readonly Entry[], id: string, stream: typeof stE, mode: ValidationMode = "review-proposed", readOnly?: boolean, groupRole: "member" | "presence" = "member"): EntityFieldSlot => { const ai = xs.filter((e) => e.actor.kind === "ai" && e.action.kind === "assert" && e.subjectVersion === sv1).at(-1); return { slotKey: stream.slot, groupKey: "office[0]", groupRole, fieldName: "office", subFieldName: "street", fieldPath: "office.street", label: stream.slot, ...(readOnly !== undefined && { readOnly }), citations: [], proposed: ai ? { aiRevision: ai.revision, valueRef: { revision: ai.revision, contentDigest: ai.contentDigest }, value: (ai.action as { value: { value: string | null } }).value.value, ambiguous: false } : null, currentState: computeSlotVerdictState(xs, { fieldPath: "office.street", readOnly, groupRole }, { stream, subjectVersion: sv1, fieldSchema: ont.fieldSchemaPin, mode }) }; };
const mkBundle = (eXs: readonly Entry[], sXs: readonly Entry[], o: Partial<{ readOnly: boolean; groupRole: "member" | "presence"; scope: string }> = {}): CitationValidatorBundleManifest => { const ents = [{ entityId: fx.entityId, displayLabel: "Item 001", partition: "eval", subjectVersion: sv1, sources: [], slots: [mkSlot(eXs, fx.entityId, stE, "review-proposed", o.readOnly, o.groupRole)] }, { entityId: fx.sealedEntityId, displayLabel: "Item 002", partition: "sealed", subjectVersion: sv1, sources: [], slots: [mkSlot(sXs, fx.sealedEntityId, stS)] }]; const core = { ...fx.bundleBase, mode: "review-proposed" as const, partitionScope: o.scope ?? "all", ontology: ont, entities: ents, streams: [{ stream: stE, subjectVersion: sv1, partition: "eval", entries: eXs as unknown as Record<string, unknown>[] }, { stream: stS, subjectVersion: sv1, partition: "sealed", entries: sXs as unknown as Record<string, unknown>[] }] }; return { ...core, bundleDigest: bundleDigestOf(core) }; };
const mkLedger = (b: CitationValidatorBundleManifest, body: object, over: object = {}) => ({ schema: "engram.citation-validator.verdicts/v1", bundleDigest: b.bundleDigest, authorRef: "reviewer:synth", partitionScope: b.partitionScope, profile: { id: b.profile.id, version: b.profile.version }, ontology: { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateDigestSha256: b.ontology.templateRef.templateDigestSha256 }, ...body, ...over });
const seal = (b: CitationValidatorBundleManifest, xs: readonly Entry[], over: object = {}, seq = 1) => sealEntry(ev(over), { bundleDigest: b.bundleDigest, ontology: b.ontology, entries: xs }, seq);
const unlock = { allowSealed: true, receipt: ["finalist-a"], sealedSlate: { model_aliases: ["finalist-a"] } };
it("sealsEventsCountsUntouchedPacketsAndStaysByteIdentical", () => { const aiE = aiOf("100 Rue Synthétique", stE), aiS = aiOf("200 Rue Synthétique", stS), b = mkBundle([aiE], [aiS]); const out = exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap }); const v = out.data as { streams: { entries: unknown[] }[]; verdictsDigest: string }; expect([v.streams.length, ("effective" in (out.data as object)), out.untouchedSlots, out.untouchedPackets, v.verdictsDigest === digestOfPreimage(v.streams)]).toEqual([2, false, 1, 1, true]); expect(canonicalBytes(exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap }).data)).toBe(canonicalBytes(out.data)); });
it("filtersVerdictsJsonldAndSummaryCleanlyByHalf", () => { const b = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)]); const e = exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { half: "eval", halfMap: fx.halfMap }); expect([(e.data as { streams: unknown[] }).streams.length, e.untouchedSlots]).toEqual([1, 0]); const s = exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { ...unlock, half: "sealed", halfMap: fx.halfMap }); expect([(s.data as { streams: unknown[] }).streams.length, s.untouchedSlots]).toEqual([1, 1]); const jE = exportLedger(b, mkLedger(b, { events: [ev()] }), "jsonld", { half: "eval", halfMap: fx.halfMap }); expect([(jE.data as unknown[]).length, (exportLedger(b, mkLedger(b, { events: [ev()] }), "summary", { half: "eval", halfMap: fx.halfMap }).data as { totalSlots: number }).totalSlots]).toEqual([1, 1]); });
it("enforcesM1SealedLockOnSplitAndOmittedScopes", () => { const bAll = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)], { scope: "all" }), bSealed = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)], { scope: "sealed" }); fails(() => exportLedger(bAll, mkLedger(bAll, { events: [ev()] }), "verdicts", { half: "sealed", halfMap: fx.halfMap })); fails(() => exportLedger(bAll, mkLedger(bAll, { events: [ev()] }), "verdicts", { half: "split", halfMap: fx.halfMap })); for (const b of [bAll, bSealed]) fails(() => exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { halfMap: fx.halfMap })); expect((exportLedger(bAll, mkLedger(bAll, { events: [ev()] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap }).data as { partitionScope: string }).partitionScope).toBe("all"); });
it("failsOnMissingBaseAndDisallowedAppendsWhileKeepingHistoryValid", () => { const aiE = aiOf("100 Rue Synthétique", stE), aiS = aiOf("200 Rue Synthétique", stS), b = mkBundle([aiE], [aiS]); fails(() => exportLedger(b, mkLedger(b, { events: [ev()] }, { bundleDigest: c }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap })); const bRo = mkBundle([aiE], [aiS], { readOnly: true }); fails(() => exportLedger(bRo, mkLedger(bRo, { events: [ev({ intent: { kind: "correct", judgedRevision: 1, value: "9 Rue Synthétique" }, channel: "ui-select" })] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap }), /disallowed/); const bPres = mkBundle([aiE], [aiS], { groupRole: "presence" }); fails(() => exportLedger(bPres, mkLedger(bPres, { events: [ev({ intent: { kind: "correct", judgedRevision: 1, value: "9 Rue Synthétique" }, channel: "ui-select" })] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap })); const h = seal(b, [aiE]); const kept = exportLedger(mkBundle([aiE, h], [aiS]), mkLedger(mkBundle([aiE, h], [aiS]), { events: [] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap }).data as { streams: unknown[]; verdictsDigest: string } & Record<string, unknown>; expect([kept.streams.length, ("effective" in kept), kept.verdictsDigest === digestOfPreimage(kept.streams)]).toEqual([2, false, true]); });
it("emitsValueRedactedSummaryWithZeroIdsValuesOrQuotes", () => { const b = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)]); const s = exportLedger(b, mkLedger(b, { events: [ev()] }), "summary", { ...unlock, half: "split", halfMap: fx.halfMap }).data as Record<string, unknown>; const raw = JSON.stringify(s); expect([raw.includes(fx.entityId), raw.includes("100 Rue Synth"), raw.includes("quote"), "confusions" in s, "confusionCount" in (s.evaluation as Record<string, unknown>[])[0]!]).toEqual([false, false, false, false, true]); expect(s).toMatchObject({ totalSlots: 2, decidedSlots: 1, untouchedSlots: 1 }); });
const mkEvalBundle = (scope: string): CitationValidatorBundleManifest => {
  const xs = [aiOf("100 Rue Synthétique", stE)];
  const ents = [{ entityId: fx.entityId, displayLabel: "Item 001", partition: "eval",
    subjectVersion: sv1, sources: [], slots: [mkSlot(xs, fx.entityId, stE)] }];
  const streams = [{ stream: stE, subjectVersion: sv1, partition: "eval",
    entries: xs as unknown as Record<string, unknown>[] }];
  const core = { ...fx.bundleBase, mode: "review-proposed" as const, partitionScope: scope,
    ontology: ont, entities: ents, streams };
  return { ...core, bundleDigest: bundleDigestOf(core) };
};
it("locksOmittedHalfOnScopeAlone", () => {
  for (const scope of ["sealed", "all"]) {
    const b = mkEvalBundle(scope);
    fails(() => exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { halfMap: fx.halfMap }));
  }
  const bEval = mkEvalBundle("eval");
  const split = exportLedger(bEval, mkLedger(bEval, { events: [ev()] }), "verdicts", { half: "split", halfMap: fx.halfMap });
  expect((split.data as { partitionScope: string }).partitionScope).toBe("eval");
});
it("locksSplitOnHalfMapSealedAssignmentAlone", () => {
  const seeded = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)], { scope: "eval" });
  const core: any = JSON.parse(JSON.stringify(seeded));
  for (const e of core.entities) delete e.partition;
  for (const s of core.streams) delete s.partition;
  core.bundleDigest = bundleDigestOf(core);
  fails(() => exportLedger(core, mkLedger(core, { events: [ev()] }), "verdicts", { half: "split", halfMap: fx.halfMap }));
});
it("redactsSummaryValuesAndCountsDuplicateConfusions", () => {
  const aiE = aiOf("100 Rue Synthétique", stE), aiS = aiOf("100 Rue Synthétique", stS);
  const b = mkBundle([aiE], [aiS]);
  const fix = { intent: { kind: "correct", judgedRevision: 1, value: "9 Rue Synthétique" },
    channel: "ui-select" };
  const led = mkLedger(b, { events: [ev(fix), ev({ ...fix, stream: stS })] });
  const s = exportLedger(b, led, "summary", { ...unlock, half: "split", halfMap: fx.halfMap }).data as Record<string, unknown>;
  const raw = JSON.stringify(s);
  for (const leak of [fx.entityId, fx.sealedEntityId, "100 Rue", "9 Rue", "quote"]) {
    expect(raw.includes(leak)).toBe(false);
  }
  expect(s.partitionScope).toBe("all");
  const g = (s.evaluation as Record<string, unknown>[])[0]!;
  expect([g.knownErrors, g.confusionCount, "confusions" in g]).toEqual([2, 2, false]);
});
it("filtersSummaryEvaluationPairsByHalf", () => {
  const b = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)]);
  const led = mkLedger(b, { events: [ev(), ev({ stream: stS })] });
  const full = exportLedger(b, led, "summary", { ...unlock, half: "split", halfMap: fx.halfMap }).data as { evaluation: { anchored: number }[] };
  const evalHalf = exportLedger(b, led, "summary", { half: "eval", halfMap: fx.halfMap }).data as { evaluation: { anchored: number }[] };
  expect([full.evaluation[0]!.anchored, evalHalf.evaluation[0]!.anchored]).toEqual([2, 1]);
});
it("pinsStreamOrderAndOmitsEffective", () => {
  const b = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)]);
  const out = exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap });
  const v = out.data as { streams: { stream: { subjectRef: string } }[] } & Record<string, unknown>;
  expect(v.streams.map((s) => s.stream.subjectRef)).toEqual([fx.entityId, fx.sealedEntityId]);
  expect("effective" in v).toBe(false);
});
it("rejectsUnknownFormatsAndDigestMismatchesClosed", () => {
  const b = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)]);
  fails(() => exportLedger(b, mkLedger(b, { events: [ev()] }), "overrides" as never,
    { ...unlock, half: "split", halfMap: fx.halfMap }), /unknown export format/);
  fails(() => exportLedger(b, mkLedger(b, { events: [ev()] }), "verdicts",
    { ...unlock, half: "split", halfMap: fx.halfMap, expectedBundleDigest: c }));
});
it("countsUntouchedIdenticallyAcrossWireEncodings", () => {
  const b = mkBundle([aiOf("100 Rue Synthétique", stE)], [aiOf("200 Rue Synthétique", stS)]);
  const viaEvents = exportLedger(b, mkLedger(b, { events: [] }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap });
  const viaStreams = exportLedger(b, mkLedger(b, { streams: b.streams }), "verdicts", { ...unlock, half: "split", halfMap: fx.halfMap });
  expect([viaEvents.untouchedSlots, viaEvents.untouchedPackets,
    viaStreams.untouchedSlots, viaStreams.untouchedPackets]).toEqual([2, 2, 2, 2]);
});
it("resolvesUnstampedViaHalfMapAndFailsClosed",()=>{const s=mkBundle([aiOf("1 Rue",stE)],[aiOf("2 Rue",stS)],{scope:"eval"});
  const c:any=JSON.parse(JSON.stringify(s));c.entities.forEach((e:any)=>delete e.partition);
  c.streams.forEach((x:any)=>delete x.partition);c.bundleDigest=bundleDigestOf(c);
  const e=exportLedger(c,mkLedger(c,{events:[ev()]}),"verdicts",{half:"eval",halfMap:fx.halfMap});
  const d=exportLedger(c,mkLedger(c,{events:[ev()]}),"verdicts",{...unlock,half:"sealed",halfMap:fx.halfMap});
  expect([(e.data as any).streams.length,(e.data as any).streams[0].partition,(d.data as any).streams.length]).toEqual([1,"eval",1]);
  fails(()=>exportLedger(c,mkLedger(c,{events:[ev()]}),"verdicts",{half:"eval"}));});
it("mapsSplitLedgerScopeToAll",()=>{const b=mkBundle([aiOf("1 Rue",stE)],[aiOf("2 Rue",stS)]);
  const o=exportLedger(b,mkLedger(b,{events:[ev()]},{partitionScope:"split"}),"verdicts",{...unlock,half:"split",halfMap:fx.halfMap});
  const s=exportLedger(b,mkLedger(b,{events:[ev()]},{partitionScope:"split"}),"summary",{...unlock,half:"split",halfMap:fx.halfMap});
  expect([(o.data as any).partitionScope,(s.data as any).partitionScope]).toEqual(["all","all"]);});
it("omitsEffectiveKeyEntirely",()=>{const b=mkBundle([aiOf("100 Rue Synthétique",stE)],[aiOf("200 Rue Synthétique",stS)]);
  const v=exportLedger(b,mkLedger(b,{events:[ev()]}),"verdicts",{...unlock,half:"split",halfMap:fx.halfMap}).data as Record<string,unknown>;
  const w=exportLedger(b,mkLedger(b,{streams:b.streams}),"verdicts",{...unlock,half:"split",halfMap:fx.halfMap}).data as Record<string,unknown>;
  for(const o of [v,w]){expect("effective" in o).toBe(false);expect((o as {streams:unknown[]}).streams.length).toBe(2);expect((o as {verdictsDigest:string}).verdictsDigest).toBe(digestOfPreimage((o as {streams:unknown[]}).streams));}});
