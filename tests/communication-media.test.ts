import { expect, it } from "vitest";
import type { Extraction, GraphEdge, GraphNode } from "../src/types.js";
import { loadCommunicationProfile } from "../src/communication/profile.js";
import { validateCommunication } from "../src/communication/validate.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { draft, fixture, isolatedCut, repin } from "./helpers/communication-fixture.js";

const profile = loadCommunicationProfile(draft);
const attrs = (item: GraphNode | GraphEdge) => item.attributes as Record<string, unknown>;
const find = (g: Extraction, key: string) => g.nodes.find(n => attrs(n).localKey === key)!;
const errors = (g: Extraction) => validateCommunication(g, profile).errors;
const binding = (g: Extraction, key: string, relation: string) => g.edges.find(e => e.source === find(g, key).id && e.relation === relation)!;
const chartUse = (g: Extraction) => g.edges.find(e => e.target === find(g, "chart").id && e.relation === "shows")!;
const points = (g: Extraction) => attrs(binding(g, "chart", "fedBy")).points as Record<string, unknown>[];
const creditedShot = (g: Extraction) => g.nodes.find(n => n.node_type === "Shot" && attrs(n).creditLines)!;

it.each(["talk", "film"] as const)("validates media in the isolated %s", cut => {
  expect(errors(isolatedCut(cut))).toEqual([]);
});

it("accepts a freely reusable public-domain designation with no required credit", () => {
  const g = fixture();
  Object.assign(attrs(find(g, "trial-licence")), { licenceId: "PDM-1.0", creditRequired: false });
  delete attrs(creditedShot(g)).creditLines;
  expect(errors(g)).toEqual([]);
});

it.each(["source", "fallback"] as const)("requires the origin of the %s", field => {
  const g = fixture(), model = find(g, "model");
  delete (attrs(model)[field] as Record<string, unknown>).origin;
  expect(errors(g)).toContain(`${model.id}: ${field}.origin is required`);
});

it("checks capture metadata for recordings", () => {
  const g = fixture(), voice = find(g, "voice");
  delete (attrs(voice).source as Record<string, unknown>).capture;
  expect(errors(g)).toContain(`${voice.id}: source requires capture details`);
});

it("requires generation metadata and limits generated fallbacks to illustrating messages", () => {
  const g = fixture(), chart = find(g, "chart"), source = attrs(chart).source as Record<string, unknown>;
  attrs(chart).fallback = { ...source, digest: "sha256:" + "5".repeat(64), origin: "generated" };
  expect(errors(g)).toEqual(expect.arrayContaining([
    `${chart.id}: fallback requires generation details`,
    `${chart.id}: generated media, music and effects may illustrate only messages`,
  ]));
});

it("bars a generated fallback as evidence even when the object illustrates only messages", () => {
  const g = fixture(), model = find(g, "model"), proof = find(g, "e1");
  attrs(model).fallback = { ...(attrs(model).fallback as object), origin: "generated",
    generation: { service: "Example", termsRef: "terms", prompt: "a vessel" } };
  attrs(proof).digest = (attrs(model).fallback as Record<string, unknown>).digest;
  expect(errors(g)).toContain(`${proof.id}: evidence uses restricted media from ${model.id}`);
});

it("requires coverage for all declared components", () => {
  const g = fixture(), model = find(g, "model");
  attrs(binding(g, "model", "coveredBy")).covers = ["source", "model"];
  expect(errors(g)).toContain(`${model.id}: rights coverage must match components`);
});

it("requires coverage for borrowed captions", () => {
  const g = fixture(), p = g.nodes.find(n => n.node_type === "DeliveryStep" && attrs(n).captions)!;
  attrs(p).borrowed = ["translated-caption"];
  expect(errors(g)).toContain(`${p.id}: rights coverage must match borrowed text`);
});

it("requires an open licence or public-domain designation", () => {
  const g = fixture(), record = find(g, "trial-licence");
  delete attrs(record).licenceId;
  expect(errors(g)).toContain(`${record.id}: freely reusable rights require licenceId`);
});

it("requires a credit line when credit is mandatory", () => {
  const g = fixture(), record = find(g, "trial-licence");
  delete attrs(record).creditLine;
  expect(errors(g)).toContain(`${record.id}: mandatory credit requires creditLine`);
});

it("requires the exact credit in each cut that uses the object", () => {
  const g = fixture(), cut = find(g, "film"), record = find(g, "trial-licence");
  delete attrs(creditedShot(g)).creditLines;
  expect(errors(g)).toEqual([`${cut.id}: missing credit for ${record.id}: Trial A data (CC BY 4.0)`]);
});

it("checks permission separately for the cut that plays a voice", () => {
  const g = fixture(), cut = find(g, "film"), voiceRights = binding(g, "voice", "coveredBy");
  const record = structuredClone(find(g, "owned"));
  Object.assign(attrs(record), { localKey: "voice-consent", status: "consent-needed" });
  record.id = "R:" + digestOfPreimage(["communication@0", "water-exhibit", "RightsRecord", ["voice-consent"]]).slice(0, 32);
  g.nodes.push(record);
  voiceRights.target = record.id;
  const result = errors(g);
  expect(result).toContain(`${cut.id}: rights ${record.id} do not permit public distribution`);
  expect(result).not.toContain(`${find(g, "talk").id}: rights ${record.id} do not permit public distribution`);
});

it("checks distribution and accepts rights that expire on the release date", () => {
  const g = fixture(), cut = find(g, "film"), record = find(g, "owned");
  attrs(record).expiry = attrs(cut).releaseDate;
  expect(errors(g)).toEqual([]);
  attrs(record).expiry = "2026-04-30";
  expect(errors(g)).toContain(`${cut.id}: rights ${record.id} expire before release 2026-05-01`);
  attrs(record).expiry = attrs(cut).releaseDate;
  attrs(cut).distribution = "private-link";
  expect(errors(g)).toContain(`${cut.id}: rights ${record.id} do not permit private-link distribution`);
});

it("requires a point to match its grounded claim and invalidates the earlier uses", () => {
  const g = fixture(), use = chartUse(g);
  points(g)[1]!.value = "13";
  expect(errors(g)).toEqual(expect.arrayContaining([
    `${use.target}: point retained does not match claim ${find(g, "c3").id} at ${find(g, "e2").id}`,
    `${use.source} shows ${use.target}: stale object version or digest`,
  ]));
});

it("requires exactly one binding for each numeric part", () => {
  const g = fixture();
  points(g).pop();
  expect(errors(g)).toContain(`${find(g, "chart").id}: chart requires one binding per part`);
});

it("requires the selected point's claim and evidence at the shot where it appears", () => {
  const g = fixture(), shot = creditedShot(g), parent = g.edges.find(e => e.target === shot.id && e.relation === "hasShot")!.source;
  const use = g.edges.find(e => e.source === shot.id && e.relation === "shows")!;
  const claim = find(g, "c3"), proof = find(g, "e2");
  g.edges = g.edges.filter(e => !(e.source === parent && e.relation === "conveys" && e.target === proof.id));
  expect(errors(g)).toContain(`${shot.id} shows ${use.target}: point retained requires ${claim.id} and ${proof.id} at this position`);
});

it("requires meaning at the position of use", () => {
  const g = fixture(), plan = find(g, "plan"), otherMessage = find(g, "m2");
  const use = g.edges.find(e => e.relation === "shows" && e.target === plan.id)!;
  g.edges = g.edges.filter(e => e.source !== plan.id || e.relation !== "illustrates" || e.target === otherMessage.id);
  repin(g, plan);
  expect(errors(g)).toContain(`${use.source} shows ${plan.id}: object illustrates nothing conveyed at this position`);
});

it("requires a static fallback and disallows a matching digest outside the static 2D exception", () => {
  const g = fixture(), model = find(g, "model");
  delete attrs(model).fallback;
  expect(errors(g)).toContain(`${model.id}: object requires a static fallback`);
  attrs(model).fallback = attrs(model).source;
  expect(errors(g)).toContain(`${model.id}: fallback must differ from source`);
});

it("disallows reusing an animated 2D source as its own fallback", () => {
  const g = fixture(), plan = find(g, "plan");
  attrs(plan).fallback = attrs(plan).source;
  for (const use of g.edges.filter(e => e.relation === "shows" && e.target === plan.id)) delete attrs(use).projection;
  attrs(g.edges.find(e => e.relation === "shows" && e.target === plan.id)!).intent = "animated";
  repin(g, plan);
  expect(errors(g)).toContain(`${plan.id}: fallback must differ from source`);
});

it("checks selection, highlight and subject binding keys", () => {
  const g = fixture(), use = chartUse(g), plan = find(g, "plan");
  attrs(use).selection = ["made-up"];
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: unknown selection part made-up`);
  attrs(use).selection = ["input"];
  attrs(use).highlight = ["retained"];
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: highlight part retained is not selected`);
  const subject = binding(g, "plan", "targetsSubject");
  subject.attributes = { parts: ["made-up"] };
  expect(errors(g)).toContain(`${plan.id} targetsSubject ${subject.target}: unknown binding part made-up`);
});

it("requires entity targets for the named parts of a model", () => {
  const g = fixture(), model = find(g, "model");
  attrs(find(g, "tank")).targetKind = "document";
  expect(errors(g)).toContain(`${model.id}: object-3d requires named parts and entity targets`);
});

it("requires an interactive object's static result in a film", () => {
  const g = fixture(), model = find(g, "model");
  Object.assign(attrs(model), {
    kind: "interactive", action: [{ lang: "en", text: "Turn the tank." }],
    staticResult: [{ lang: "en", text: "View of the tank." }],
  });
  const use = g.edges.find(e => e.target === model.id && e.relation === "shows" && e.source.startsWith("H:"))!;
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: film interactive use requires static intent`);
});

it("rejects a stale version on a single show edge", () => {
  const g = fixture(), use = chartUse(g);
  attrs(use).version = "0.9.0";
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: stale object version or digest`);
});

it("includes outgoing binding attributes in the digest even if the figure value is unchanged", () => {
  const g = fixture(), use = chartUse(g);
  points(g)[1]!.value = "12.00";
  const result = errors(g);
  expect(result).toContain(`${use.source} shows ${use.target}: stale object version or digest`);
  expect(result.some(message => message.includes("does not match claim"))).toBe(false);
});

it("includes the source file digest in the object use digest", () => {
  const g = fixture(), use = chartUse(g);
  (attrs(find(g, "chart")).source as Record<string, unknown>).digest = "sha256:" + "4".repeat(64);
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: stale object version or digest`);
});

it.each([["source", "model"], ["fallback", "model"], ["source", "voice"]])(
  "requires the reserved %s component for %s even when coverage matches the list",
  (key, objectKey) => {
    const g = fixture(), object = find(g, objectKey);
    const components = (attrs(object).components as string[]).filter(component => component !== key);
    if (!components.length) components.push("track");
    attrs(object).components = components;
    attrs(binding(g, objectKey, "coveredBy")).covers = components;
    repin(g, object);
    expect(errors(g)).toEqual([`${object.id}: components must include ${key}`]);
  },
);

it("reserves the fallback key for a declared file", () => {
  const g = fixture(), chart = find(g, "chart");
  (attrs(chart).components as string[]).push("fallback");
  (attrs(binding(g, "chart", "coveredBy")).covers as string[]).push("fallback");
  repin(g, chart);
  expect(errors(g)).toEqual([`${chart.id}: fallback component requires a fallback file`]);
});

it("requires declared map layers to name a covered component and use a valid date", () => {
  const g = fixture(), plan = find(g, "plan");
  const layer = { component: "survey-layer", source: "Field survey", date: "2026-02-29", credit: "Example surveyors" };
  attrs(plan).layers = [layer];
  repin(g, plan);
  expect(errors(g)).toEqual([
    `${plan.id}: layers[0].date must be a valid ISO date`,
    `${plan.id}: layers[0].component survey-layer must be listed in components`,
  ]);
  layer.date = "2024-02-29";
  (attrs(plan).components as string[]).push(layer.component);
  repin(g, plan);
  expect(errors(g)).toEqual([`${plan.id}: rights coverage must match components`]);
  (attrs(binding(g, "plan", "coveredBy")).covers as string[]).push(layer.component);
  repin(g, plan);
  expect(errors(g)).toEqual([]);
  layer.component = "source";
  repin(g, plan);
  expect(errors(g)).toEqual([`${plan.id}: layers[0].component must use a nonreserved component key`]);
});

it("rejects duplicate component, borrowed and coverage keys", () => {
  const g = fixture(), object = find(g, "model"), cover = binding(g, "model", "coveredBy");
  const step = g.nodes.find(n => n.node_type === "DeliveryStep" && attrs(n).captions)!;
  (attrs(object).components as string[]).push("source");
  (attrs(cover).covers as string[]).push("source");
  attrs(step).borrowed = ["caption", "caption"];
  g.edges.push({ ...cover, source: step.id, attributes: { covers: ["caption"] } });
  repin(g, object);
  expect(errors(g)).toEqual(expect.arrayContaining([
    `${object.id}: duplicate components key`,
    `${cover.source} coveredBy ${cover.target}: duplicate covers key`,
    `${step.id}: duplicate borrowed key`,
  ]));
});

it("does not match a missing restricted file digest against missing evidence digests", () => {
  const g = fixture(), voice = find(g, "voice"), proof = find(g, "e1");
  attrs(voice).role = "music";
  delete (attrs(voice).source as Record<string, unknown>).digest;
  delete attrs(proof).digest;
  const result = errors(g);
  expect(result).toContain(`${voice.id}: source.digest is required`);
  expect(result).not.toContain(`${proof.id}: evidence uses restricted media from ${voice.id}`);
});

it.each(["video/mp4", "image/gif", "image/apng"])("rejects %s as a static fallback", mediaType => {
  const g = fixture(), model = find(g, "model");
  (attrs(model).fallback as Record<string, unknown>).mediaType = mediaType;
  repin(g, model);
  expect(errors(g)).toEqual([`${model.id}: fallback.mediaType must be a static image type`]);
});

it.each(["http://example.invalid/file", "https://example.invalid/file", "../assets/file"])(
  "accepts %s for file and evidence locations", location => {
    const g = fixture(), model = find(g, "model");
    (attrs(model).source as Record<string, unknown>).uri = location;
    (attrs(model).fallback as Record<string, unknown>).uri = location;
    attrs(find(g, "e1")).sourceUri = location;
    repin(g, model);
    expect(errors(g)).toEqual([]);
  },
);

it.each(["javascript:alert(1)", "file:///asset", "a:b", "with space.png", "https://"])(
  "rejects %s for file and evidence locations", location => {
    const g = fixture(), model = find(g, "model"), proof = find(g, "e1");
    (attrs(model).source as Record<string, unknown>).uri = location;
    attrs(proof).sourceUri = location;
    repin(g, model);
    const result = errors(g);
    expect(result).toContain(`${model.id}: source.uri must be a URI`);
    expect(result.some(message => message.endsWith(`invalid evidence binding ${proof.id}`))).toBe(true);
  },
);

it("requires a diagram to target exactly one view or document", () => {
  const g = fixture(), chart = find(g, "chart");
  const subject = { ...binding(g, "model", "targetsSubject"), source: chart.id };
  g.edges.push(subject);
  attrs(chart).kind = "diagram";
  delete attrs(chart).form;
  repin(g, chart);
  expect(errors(g)).toEqual([`${chart.id}: diagram requires one view or document target`]);
  const view = structuredClone(find(g, "tank"));
  Object.assign(attrs(view), { localKey: "tank-view", targetKind: "view" });
  view.id = "D:" + digestOfPreimage(["communication@0", "water-exhibit", "DomainSubjectRef", ["tank-view"]]).slice(0, 32);
  g.nodes.push(view);
  subject.target = view.id;
  repin(g, chart);
  expect(errors(g)).toEqual([]);
});

it("binds each table cell and refuses chart form on tables", () => {
  const g = fixture(), chart = find(g, "chart");
  Object.assign(attrs(chart), { kind: "table", form: "callout" });
  repin(g, chart);
  expect(errors(g)).toEqual([`${chart.id}: form is not allowed for this kind`]);
  delete attrs(chart).form;
  repin(g, chart);
  expect(errors(g)).toEqual([]);
  points(g).pop();
  repin(g, chart);
  expect(errors(g)).toEqual([`${chart.id}: table requires one binding per part`]);
});

it("requires a chart callout to have exactly one point", () => {
  const g = fixture(), chart = find(g, "chart");
  attrs(chart).form = "callout";
  repin(g, chart);
  expect(errors(g)).toEqual([`${chart.id}: chart requires one binding per part and exactly one callout point`]);
  points(g).splice(2, 1);
  points(g).splice(0, 1);
  attrs(chart).parts = ["retained"];
  repin(g, chart);
  expect(errors(g)).toEqual([]);
});

it("rejects duplicate object, selection, highlight, subject and point parts", () => {
  const g = fixture(), chart = find(g, "chart"), plan = find(g, "plan"), use = chartUse(g);
  const subject = binding(g, "plan", "targetsSubject");
  attrs(chart).parts = ["input", "retained", "overflow", "input"];
  attrs(use).selection = ["retained", "retained"];
  attrs(use).highlight = ["retained", "retained"];
  subject.attributes = { parts: ["inlet", "inlet"] };
  points(g).push(points(g)[0]!);
  expect(errors(g)).toEqual(expect.arrayContaining([
    `${chart.id}: duplicate object part`,
    `${use.source} shows ${chart.id}: duplicate selection part`,
    `${use.source} shows ${chart.id}: duplicate highlight part`,
    `${plan.id} targetsSubject ${subject.target}: duplicate binding part`,
    `${chart.id}: duplicate point part`,
  ]));
});

it.each(["music", "effect"])("bars %s from illustrating claims or serving as evidence", role => {
  const g = fixture(), voice = find(g, "voice"), proof = find(g, "e1");
  attrs(voice).role = role;
  binding(g, "voice", "illustrates").target = find(g, "c1").id;
  attrs(proof).digest = (attrs(voice).source as Record<string, unknown>).digest;
  repin(g, voice);
  expect(errors(g)).toEqual(expect.arrayContaining([
    `${proof.id}: evidence uses restricted media from ${voice.id}`,
    `${voice.id}: generated media, music and effects may illustrate only messages`,
  ]));
});

it.each(["refused", "unknown"])("rejects a right with %s status even for a listed distribution", status => {
  const g = fixture(), record = find(g, "owned");
  attrs(record).status = status;
  expect(errors(g)).toContain(`${find(g, "film").id}: rights ${record.id} do not permit public distribution`);
});

it("checks expiry of rights used only for borrowed material on a delivery step", () => {
  const g = fixture(), film = find(g, "film"), record = structuredClone(find(g, "owned"));
  const cover = binding(g, "model", "coveredBy");
  const step = g.nodes.find(n => n.node_type === "DeliveryStep" && attrs(n).captions)!;
  Object.assign(attrs(record), { localKey: "caption-rights", expiry: "2026-04-30" });
  record.id = "R:" + digestOfPreimage(["communication@0", "water-exhibit", "RightsRecord", ["caption-rights"]]).slice(0, 32);
  attrs(step).borrowed = ["translated-caption"];
  g.nodes.push(record);
  g.edges.push({ ...cover, source: step.id, target: record.id, attributes: { covers: ["translated-caption"] } });
  expect(errors(g)).toEqual([`${film.id}: rights ${record.id} expire before release 2026-05-01`]);
});

it("rejects an unbound physical quantity with a stable part binding code", () => {
  const g = fixture(), plan = find(g, "plan"), claim = find(g, "c2");
  g.edges.find(e => e.source === plan.id && e.relation === "illustrates" && e.target === claim.id)!.attributes = {};
  repin(g, plan);
  expect(errors(g)).toContain(`${plan.id} illustrates ${claim.id}: comm-part-binding requires parts for a physical quantity`);
});

it("requires an explicit target for a restricted frame", () => {
  const g = fixture(), use = chartUse(g);
  delete attrs(use).selection;
  attrs(use).visibleParts = ["input"];
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: comm-framing restricted visibleParts require selection`);
});

it("refuses a projection on a chart with a stable diagnostic", () => {
  const g = fixture(), use = chartUse(g);
  attrs(use).projection = "plan";
  expect(errors(g)).toContain(`${use.source} shows ${use.target}: comm-framing projection requires an oriented physical object`);
});

it("accepts an optional voice still with its own metadata, component and coverage", () => {
  const g = fixture(), voice = find(g, "voice"), plan = find(g, "plan");
  attrs(voice).fallback = structuredClone(attrs(plan).fallback);
  repin(g, voice);
  expect(errors(g)).toContain(`${voice.id}: components must include fallback`);
  (attrs(voice).components as string[]).push("fallback");
  (attrs(binding(g, "voice", "coveredBy")).covers as string[]).push("fallback");
  repin(g, voice);
  expect(errors(g)).toEqual([]);
});

it("accepts overlapping coverage and enforces each record's permission", () => {
  const g = fixture(), chart = find(g, "chart"), owned = find(g, "owned"), trial = find(g, "trial-licence");
  const cover = binding(g, "chart", "coveredBy");
  g.edges.push({ ...cover, target: owned.id, attributes: { covers: ["source"] } });
  repin(g, chart);
  expect(errors(g)).toEqual([]);
  attrs(trial).status = "refused";
  expect(errors(g)).toEqual(expect.arrayContaining([
    `${find(g, "talk").id}: rights ${trial.id} do not permit public distribution`,
    `${find(g, "film").id}: rights ${trial.id} do not permit public distribution`,
  ]));
});
