import { expect, it } from "vitest";
import type { Extraction, GraphEdge, GraphNode } from "../src/types.js";
import { loadCommunicationProfile } from "../src/communication/profile.js";
import { validateCommunication } from "../src/communication/validate.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { draft, fixture, isolatedCut } from "./helpers/communication-fixture.js";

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
  const g = fixture(), plan = find(g, "plan"), message = find(g, "m1");
  const use = g.edges.find(e => e.relation === "shows" && e.target === plan.id)!;
  g.edges = g.edges.filter(e => !(e.source === plan.id && e.relation === "illustrates" && e.target === message.id));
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
  attrs(g.edges.find(e => e.relation === "shows" && e.target === plan.id)!).intent = "animated";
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
