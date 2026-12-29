// Lot E5c2: pinned validator-contract.v1.json (+ .sha256) replay, ancestry, immutability & R3-07 mutation probes (§2.5, §6.3 row E5c2).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";
import type { AnnotationVerdictEvent } from "../src/citation-validator/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { MANDATORY_CATEGORIES, verifyValidatorContractCorpus, type IntentVector, type SlotStateVector, type ValidatorContract } from "./citation-validator-contract-harness.js";
import { commitInThisHistory } from "./helpers/rewritten-commit.js";

type ContractDoc = ValidatorContract & Readonly<{ schema: string; spec: string; generatedFrom: string }>;
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FIXTURE = join(ROOT, "tests/fixtures/citation-validator/validator-contract.v1.json"), SIDECAR = `${FIXTURE}.sha256`;
// Authoritative v1 SHA-256; DS must independently verify its copy against Engram origin/main (§2.5.2, R3-08).
const PINNED_V1_SHA256 = "c5a129ceb73a92f9dcdbbc6a64dbf7db699859df791c854934df09ff7ab43a7a";
const loadDoc = (): ContractDoc => JSON.parse(readFileSync(FIXTURE, "utf8")) as ContractDoc;
const cleanGitEnv = (): NodeJS.ProcessEnv => (({ GITHUB_EVENT_NAME: _e, GITHUB_BASE_REF: _r, PR_BASE_SHA: _p, PUSH_BEFORE: _b, ...rest }) => ({ ...rest, GIT_NO_LAZY_FETCH: "1" }))(process.env);
const keys = (o: unknown, req: string, opt = "") => { expect(o !== null && typeof o === "object" && !Array.isArray(o)).toBe(true);
  const r = req.split(" "), a = new Set([...r, ...(opt ? opt.split(" ") : [])]);
  expect({ missing: r.filter((k) => !Object.hasOwn(o as object, k)), extra: Object.keys(o as object).filter((k) => !a.has(k)) }).toEqual({ missing: [], extra: [] }); };

it("pinsTheAuthoritativeV1DigestSidecarHeaderAndOntologyPins", () => {
  const raw = readFileSync(FIXTURE), sidecar = readFileSync(SIDECAR), sidecarText = sidecar.toString("latin1");
  const digest = createHash("sha256").update(raw).digest("hex");
  expect([sidecar.byteLength, /^[0-9a-f]{64}\n$/.test(sidecarText)]).toEqual([65, true]);
  expect([digest, sidecarText]).toEqual([PINNED_V1_SHA256, `${PINNED_V1_SHA256}\n`]);
  const doc = JSON.parse(raw.toString("utf8")) as ContractDoc;
  keys(doc, "schema spec generatedFrom context slotStates intents iteration"); keys(doc.context, "bundleDigest ontology");
  expect([doc.schema, doc.spec]).toEqual(["sentropic.validator-contract/1", "citation-validator v0.3.4"]);
  expect(doc.context.ontology).toStrictEqual({ profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF,
    profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin: { id: "synthetic-field-schema", version: "1.0.0", contentDigest: "2".repeat(64) }, scopeRef: "local:citation-validator:generic-register" });
});

it("enforcesClosedShapesAcrossVectorAndWrapperObjects", () => {
  const doc = loadDoc(), checkIn = (x: (SlotStateVector | IntentVector)["input"], entOpt = "") => { keys(x.entity, "entityId subjectVersion", entOpt);
    keys(x.slot, "slotKey fieldPath", "readOnly groupRole"); if (x.proposed !== null) { keys(x.proposed, "aiRevision valueRef value ambiguous"); keys(x.proposed.valueRef, "revision", "contentDigest"); } };
  for (const v of doc.slotStates) { keys(v, "id scope input expected"); keys(v.input, "mode entity slot proposed baseEntryCount initialState entries events");
    checkIn(v.input, "priorityTag"); for (const s of v.input.events) keys(s, "seq event expectedState"); keys(v.expected, "state replacesHuman"); }
  for (const v of doc.intents) { keys(v, "id scope input expected"); keys(v.input, "mode entity slot proposed entries prevState seq event", "baseEntryCount initialState priorEvents");
    checkIn(v.input); for (const s of v.input.priorEvents ?? []) keys(s, "seq event expectedState"); keys(v.expected, v.expected.accepted === true ? "accepted state replacesHuman" : "accepted"); }
  for (const v of doc.iteration) { keys(v, "id scope sort entities expected", "orderedEntities pullIndices");
    if (v.expected.ok === true) { keys(v.expected, "ok orderedEntityIds initialCursor summaries", "pulls"); for (const p of v.expected.pulls ?? []) keys(p, "index entityId cursor"); }
    else { keys(v.expected, "ok error"); expect([v.expected.ok, v.expected.error]).toEqual([false, "SchemaFailure"]); } }
});

it("verifiesGeneratedFromAncestryAndRunsTheImmutabilityGate", () => {
  const doc = loadDoc();
  expect(doc.generatedFrom).toMatch(/^[0-9a-f]{40}$/);
  if (!existsSync(join(ROOT, ".git"))) return;
  const env = cleanGitEnv();
  if (execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: ROOT, env, encoding: "utf8" }).trim() === "true") return;
  execFileSync("git", ["merge-base", "--is-ancestor", commitInThisHistory(doc.generatedFrom, ROOT), "HEAD"], { cwd: ROOT, env, stdio: "pipe" });
  execFileSync(process.execPath, [join(ROOT, "scripts/check-validator-contract-immutability.mjs")], { cwd: ROOT, env, stdio: "pipe" });
});

it("replaysEveryV1VectorAndPinsMandatoryR301AndR302Coverage", () => {
  const doc = loadDoc();
  expect(verifyValidatorContractCorpus(doc)).toEqual([...new Set([...MANDATORY_CATEGORIES, "slot:initial"])].sort());
  for (const fam of [doc.slotStates, doc.intents, doc.iteration]) expect(new Set(fam.map((v) => v.id)).size).toBe(fam.length);
  for (const v of doc.iteration) for (const e of [...v.entities, ...(v.orderedEntities ?? [])]) parseValidationEntity(e);
  expect(doc.slotStates.map((v) => v.id)).toEqual(expect.arrayContaining([
    "slot-tx-confirm-omitted-digest", "slot-tx-offline-unsealed-correct-chain", "slot-tx-stale-confirm-to-fresh-confirm-equal-text",
    "slot-init-old-ai-only-changed-sv", "slot-tx-human-only-review-proposed-chain",
  ]));
  const r301 = doc.intents.find((v) => v.id === "intent-refuse-b23-eventual-sealed-digest-on-unsealed")!;
  const r301Ev = r301.input.event as AnnotationVerdictEvent, judged = (r301Ev.intent as { judgedRevision: number }).judgedRevision;
  expect([r301.scope, r301.expected, judged > r301.input.baseEntryCount!]).toEqual(["shared", { accepted: false }, true]);
  expect(r301Ev.valueRef?.contentDigest).toBe(r301.input.entries[judged - 1]!.contentDigest);
  expect(doc.intents.map((v) => v.id)).toEqual(expect.arrayContaining([
    "intent-refuse-b22-correct-readonly-open-ai", "intent-refuse-b22-correct-presence-open-ai", "intent-refuse-b22-correct-readonly-post-inquiry",
    "intent-refuse-b22-correct-presence-post-confirm", "intent-refuse-b22-correct-readonly-stale-fresh-ai",
    "intent-refuse-b22-correct-readonly-human-only-post-assert", "intent-refuse-b22-non-stale-reconfirm",
    "intent-refuse-b23-judged-revision-mismatch-open", "intent-refuse-b3-jcs-lone-surrogate-rationale",
  ]));
});

it("detectsMutationsAcrossClonedV1VectorsUnderR307", () => {
  const doc = loadDoc();
  const fails = (mutate: (c: any) => void, re: RegExp) => { const clone = structuredClone(doc); mutate(clone); expect(() => verifyValidatorContractCorpus(clone)).toThrow(re); };
  const tx = doc.slotStates.findIndex((v) => v.id === "slot-tx-confirm-with-digest"), ok = doc.intents.findIndex((v) => v.id === "intent-accept-confirm-with-digest");
  const b1 = doc.intents.findIndex((v) => v.id === "intent-refuse-b1-blank-rationale"), r301 = doc.intents.findIndex((v) => v.id === "intent-refuse-b23-eventual-sealed-digest-on-unsealed");
  const b3 = doc.intents.findIndex((v) => v.id === "intent-refuse-b3-jcs-lone-surrogate-rationale"), nav = doc.iteration.findIndex((v) => v.scope === "shared");
  fails((c) => { c.slotStates[tx].input.events[0].expectedState.trust = "provisional"; }, /step 0 expectedState differs/);
  fails((c) => { c.slotStates[tx].expected.state.effectiveValue = null; }, /expected\.state differs/);
  fails((c) => { c.slotStates[tx].expected.replacesHuman = null; }, /replacesHuman/);
  fails((c) => { const { contentDigest: _, ...r } = c.slotStates[tx].input.entries[1]; r.rationale = "Tampered"; c.slotStates[tx].input.entries[1] = { ...r, contentDigest: digestOfPreimage(r) }; }, /canonical bytes differ/);
  fails((c) => { c.intents[ok].expected.state.allowedActions = ["assert"]; }, /expected\.state differs/);
  fails((c) => { c.intents[r301].input.prevState.allowedActions = ["assert"]; }, /prevState differs/);
  fails((c) => { c.slotStates[tx].scope = "engram-only"; }, /relabelled: slot:transition/);
  fails((c) => { c.intents[ok].scope = "engram-only"; }, /relabelled: accept:confirm/);
  fails((c) => { c.intents[b1].scope = "engram-only"; }, /relabelled: refuse:B1/);
  fails((c) => { c.intents[r301].scope = "engram-only"; }, /relabelled: refuse:B2\.3/);
  fails((c) => { c.iteration[nav].scope = "engram-only"; }, /relabelled: iter:navigation/);
  fails((c) => { c.intents[b3].scope = "shared"; }, /relabelled: refuse:B3/);
  fails((c) => { c.intents[ok].scope = "both"; }, /scope must be/);
  fails((c) => { c.intents[ok].expected = { accepted: false }; }, /accepted/);
  fails((c) => { c.intents[b1].expected = c.intents[ok].expected; }, /accepted/);
  fails((c) => { c.intents[r301].expected = c.intents[ok].expected; }, /accepted/);
});
