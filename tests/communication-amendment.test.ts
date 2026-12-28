import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadCommunicationProfile } from "../src/communication/profile.js";
import { validateCommunication } from "../src/communication/validate.js";
import type { GraphEdge, GraphNode } from "../src/types.js";
import { draft, fixture, repin } from "./helpers/communication-fixture.js";

const profile = loadCommunicationProfile(draft);
const attrs = (item: GraphNode | GraphEdge) => item.attributes as Record<string, unknown>;
function example() {
  const graph = fixture();
  const node = (key: string) => graph.nodes.find(item => attrs(item).localKey === key)!;
  const edge = (source: string, relation: string, target?: string) =>
    graph.edges.find(item => item.source === source && item.relation === relation && (target === undefined || item.target === target))!;
  const step = (index: number, cut = "film") => graph.nodes.find(item =>
    item.node_type === "DeliveryStep" && attrs(item).sequence === index && edge(node(cut).id, "hasStep", item.id))!;
  const shot = (index: number, sequence = 1) => graph.nodes.find(item =>
    item.node_type === "Shot" && attrs(item).sequence === sequence && edge(step(index).id, "hasShot", item.id))!;
  const use = (index: number, key: string, sequence = 1) => edge(shot(index, sequence).id, "shows", node(key).id);
  const states = (index = 5) => attrs(step(index)).states as { atMs: number; claimIds: string[]; transition?: string }[];
  const remove = (item: GraphEdge) => { graph.edges.splice(graph.edges.indexOf(item), 1); };
  const binding = (object: string, claim: string) => edge(node(object).id, "illustrates", node(claim).id);
  const points = () => attrs(edge(node("chart").id, "fedBy")).points as Record<string, unknown>[];
  const errors = () => validateCommunication(graph, profile).errors;
  return { graph, node, edge, step, shot, use, states, remove, binding, points, errors };
}

describe("communication amendment", () => {
  it("pins the dedicated front-section still and declares only the current quantities", () => {
    const { node, step, states, use, errors } = example();
    const { uri, digest } = attrs(node("plan")).fallback as { uri: string; digest: string };
    expect(digest).toBe("sha256:" + createHash("sha256").update(readFileSync(uri)).digest("hex"));
    expect(attrs(use(3, "plan", 2))).toMatchObject({
      version: "1.1.0", projection: "front-section", selection: ["outlet"], visibleParts: ["tank", "outlet", "cup"],
    });
    expect(states(1)[0]?.claimIds).toEqual(["c2", "c3", "c4"].map(key => node(key).id));
    const emptying = attrs(step(10, "talk")).states as unknown[];
    expect(emptying).toEqual([
      { atMs: 0, claimIds: [node("c16").id] },
      { atMs: 6000, claimIds: [node("c17").id], transition: "interpolate" },
    ]);
    expect(errors()).toEqual([]);
  });

  it("keeps the physical and chart correspondence after relabeling and reordering", () => {
    const { graph, node, points, binding, errors } = example();
    const chart = node("chart");
    chart.label = "Bilan de l’essai";
    attrs(chart).alternative = [{ lang: "en", text: "Trial balance." }, { lang: "fr", text: "Bilan de l’essai." }];
    points().reverse();
    repin(graph, chart);
    for (const key of ["plan", "model"]) {
      const link = binding(key, "c4");
      expect(attrs(link).parts).toContain("cup");
      expect(points().find(point => point.claimId === link.target)?.part).toBe("overflow");
    }
    expect(errors()).toEqual([]);
  });

  it.each([[undefined], [[]], [["Gobelet"]], [["cup", "cup"]]])("rejects physical part binding %j", parts => {
    const { graph, node, binding, errors } = example(), link = binding("model", "c4");
    link.attributes = parts === undefined ? {} : { parts };
    repin(graph, node("model"));
    expect(errors().join("\n")).toContain(`${link.source} illustrates ${link.target}: comm-part-binding`);
  });

  it.each([["chart", "c4", "overflow"], ["model", "c6", "cup"]])("forbids parts on %s → %s", (object, claim, part) => {
    const { graph, node, binding, errors } = example();
    const link = binding(object, claim) ?? { ...binding(object, "c4"), target: node(claim).id };
    if (!graph.edges.includes(link)) graph.edges.push(link);
    link.attributes = { parts: [part] };
    repin(graph, node(object));
    expect(errors()).toContain(`${link.source} illustrates ${link.target}: comm-part-binding parts are permitted only for physical quantities`);
  });

  it("refuses stale versions and stale outgoing bindings", () => {
    const { use, binding, errors } = example();
    const planUse = use(3, "plan");
    attrs(planUse).version = "1.0.0";
    expect(errors()).toContain(`${planUse.source} shows ${planUse.target}: stale object version or digest`);
    attrs(planUse).version = "1.1.0";
    attrs(binding("plan", "c4")).parts = ["cup", "outlet"];
    expect(errors()).toContain(`${planUse.source} shows ${planUse.target}: stale object version or digest`);
  });

  it.each(["c9", "c5"])("rejects unsourced reported claim %s", key => {
    const { node, edge, remove, errors } = example(), claim = node(key);
    attrs(claim).epistemicStatus = "reported";
    if (key === "c5") remove(edge(claim.id, "groundedIn", node("e1").id));
    expect(errors()).toContain(`${claim.id}: comm-quantity-provenance requires located, pinned evidence`);
    if (key === "c5") expect(errors()).toContain(`${node("m3").id}: comm-unsupported-message requires a grounded backing claim`);
  });

  it("requires evidence even for an illustrative boolean", () => {
    const { node, edge, remove, errors } = example(), claim = node("c5");
    attrs(claim).epistemicStatus = "illustrative";
    remove(edge(claim.id, "groundedIn", node("e1").id));
    expect(errors()).toContain(`${claim.id}: comm-quantity-provenance requires located, pinned evidence`);
  });

  it.each(["proof", "value", "unit"])("requires the point's matching %s", field => {
    const { graph, node, edge, remove, points, errors } = example(), chart = node("chart");
    if (field === "proof") remove(edge(node("c4").id, "groundedIn", node("e2").id));
    if (field === "value") points()[1]!.value = "13";
    if (field === "unit") points()[1]!.unit = "l";
    repin(graph, chart);
    const point = field === "proof" ? "overflow" : "retained";
    expect(errors().join("\n")).toContain(`${chart.id}: point ${point} does not match claim`);
  });

  it.each(["c2", "e2"])("requires %s on visible context outside selection", key => {
    const { node, step, shot, use, edge, remove, errors } = example();
    const frame = use(8, "chart");
    attrs(frame).selection = ["retained"];
    remove(edge(step(8).id, "conveys", node(key).id));
    const message = `${shot(8).id} shows ${node("chart").id}: point input requires ${node("c2").id} and ${node("e2").id} at this position`;
    expect(errors()).toContain(message);
    attrs(frame).visibleParts = ["retained"];
    expect(errors()).not.toContain(message);
  });

  it("diagnoses whitespace on both unit fields", () => {
    const { graph, node, points, edge, errors } = example(), chart = node("chart"), claim = node("c2");
    (attrs(claim).quantity as Record<string, unknown>).unit = " L ";
    points()[0]!.unit = " L ";
    repin(graph, chart);
    expect(errors()).toEqual(expect.arrayContaining([
      `${claim.id}: comm-quantity quantity.unit has leading or trailing whitespace`,
      `${chart.id} fedBy ${edge(chart.id, "fedBy").target}: comm-quantity points[0].unit has leading or trailing whitespace`,
    ]));
  });

  it("refuses contradictory claims independently of IDs and elapsed time", () => {
    const { node, errors } = example();
    attrs(node("c13")).scope = "trial-a";
    expect(errors().join("\n")).toMatch(/delivered value conflicts with/);
  });
});

describe("state refusal cases", () => {
  it.each([
    ["missing", undefined], ["late start", [1, 9000]], ["repeat", [0, 0]], ["overrun", [0, 10001]],
    ["fraction", [0, 9000.5]], ["decrease", [0, 9000, 8000]],
  ] as const)("refuses %s state offsets", (_name, offsets) => {
    const { step, states, errors } = example(), p = step(5);
    if (!offsets) delete attrs(p).states;
    else {
      const [first, second] = states();
      attrs(p).states = offsets.map((atMs, index) => ({ ...(index === 0 ? first : second), atMs }));
    }
    expect(errors().join("\n")).toContain(`${p.id}: comm-state-sequence`);
  });

  it.each(["missing measure", "boolean", "unit", "missing binding", "shot coverage", "repeat measure"])(
    "refuses %s in a sequence", problem => {
      const { graph, node, step, shot, states, binding, remove, edge, errors } = example();
      const p = step(problem === "missing binding" ? 7 : 5);
      const destination = states(Number(attrs(p).sequence))[1]!;
      switch (problem) {
        case "missing measure": destination.claimIds = destination.claimIds.filter(id => id !== node("c15").id); break;
        case "boolean": destination.claimIds.push(node("c7").id); break;
        case "unit": (attrs(node("c13")).quantity as Record<string, unknown>).unit = "mL"; break;
        case "missing binding": remove(binding("model", "c4")); repin(graph, node("model")); break;
        case "shot coverage": edge(p.id, "conveys", node("c13").id).attributes = { shotIds: [shot(5).id] }; break;
        case "repeat measure": destination.claimIds.push(node("c2").id); break;
      }
      expect(errors().join("\n")).toContain(`${p.id}: comm-state-sequence states[1].claimIds`);
    },
  );

  it.each(["initial", "destination", "grounded destination"])("enforces the transition rule for %s", which => {
    const { graph, node, step, states, edge, errors } = example(), p = step(5);
    if (which === "initial") states()[0]!.transition = "cut";
    else delete states()[1]!.transition;
    if (which === "grounded destination") {
      const proof = node("e2"), sample = edge(node("c2").id, "groundedIn", proof.id);
      for (const key of ["c10", "c13"]) {
        attrs(node(key)).epistemicStatus = "reported";
        graph.edges.push({ ...sample, source: node(key).id });
      }
    }
    expect(errors().join("\n")).toContain(`${p.id}: comm-state-sequence states[${which === "initial" ? 0 : 1}].transition`);
  });

  it("requires motion across the U5 shot boundary", () => {
    const { step, use, errors } = example(), frame = use(5, "plan", 2);
    attrs(frame).intent = "static";
    expect(errors().join("\n")).toMatch(new RegExp(
      `${step(5).id}: comm-state-sequence states\\[1\\]\\.transition requires animated intent.*${frame.source} shows ${frame.target}`,
    ));
  });

  it("keeps changing quantities bound to the same parts", () => {
    const { graph, node, binding, step, errors } = example();
    attrs(binding("plan", "c13")).parts = ["tank"];
    repin(graph, node("plan"));
    expect(errors().join("\n")).toContain(`${step(5).id}: comm-state-sequence states[1].claimIds changes bound parts`);
  });

  it("treats canonically equal quantities as constant during an interpolation", () => {
    const { node, use, errors } = example();
    (attrs(node("c3")).quantity as Record<string, unknown>).value = "12.0";
    Object.assign(attrs(use(7, "model")), { visibleParts: ["tank"], selection: ["tank"], intent: "static" });
    expect(errors()).toEqual([]);
  });

  it.each([8, 9])("refuses states on chart-only U%s", index => {
    const { step, states, errors } = example();
    attrs(step(index)).states = states(7);
    expect(errors()).toContain(`${step(index).id}: comm-state-sequence states require depicted quantities`);
  });
});

describe("language, framing and location refusal cases", () => {
  it.each(["title", "alternative"])("requires cut language in shared %s", field => {
    const { graph, node, errors } = example(), owner = node(field === "title" ? "water" : "plan");
    attrs(owner)[field] = [{ lang: "fr", text: "Le trop-plein." }];
    if (field === "alternative") repin(graph, owner);
    expect(errors().join("\n")).toContain(`${owner.id}: ${field} lacks en`);
  });

  it("refuses blank text and duplicate tags", () => {
    const { step, errors } = example(), p = step(5);
    attrs(p).text = [{ lang: "en", text: " " }, { lang: "en", text: "Fill." }];
    expect(errors()).toEqual(expect.arrayContaining([
      `${p.id}: text[0].text must be string`, `${p.id}: text repeats a language`,
    ]));
  });

  it("refuses 31 words on film U9 and checks the film credit independently", () => {
    const { step, shot, node, errors } = example(), p = step(9);
    const line = (attrs(p).text as { text: string }[])[0]!;
    line.text += " one two three four five";
    expect(errors()).toContain(`${p.id}: reading pace exceeded (31 words in 10000 ms at 180 wpm)`);
    delete attrs(shot(9)).creditLines;
    expect(errors()).toContain(`${node("film").id}: missing credit for ${node("trial-licence").id}: Trial A data (CC BY 4.0)`);
  });

  it.each([
    ["visibleParts", ["tank", "cup"], "comm-framing selected part outlet is outside visibleParts"],
    ["highlight", ["cup"], "highlight part cup is not selected"],
    ["selection", undefined, "comm-framing restricted visibleParts require selection"],
    ["visibleParts", ["tank", "tank"], "comm-framing: duplicate visibleParts part"],
    ["visibleParts", [], "comm-framing visibleParts must be collection"],
    ["selection", [], "comm-framing selection must be collection"],
    ["highlight", [], "comm-framing highlight must be collection"],
    ["projection", "Top view", "comm-framing projection must be enum"],
    ["projection", "outlet", "comm-framing projection must be enum"],
    ["crop", "outlet", "comm-framing crop is unknown"],
    ["view", "outlet", "comm-framing view is unknown"],
  ] as const)("refuses framing field %s = %j", (field, value, diagnostic) => {
    const { use, errors } = example(), frame = use(3, "plan");
    if (value === undefined) delete attrs(frame)[field];
    else attrs(frame)[field] = value;
    expect(errors()).toContain(`${frame.source} shows ${frame.target}: ${diagnostic}`);
  });

  it.each([["visibleParts", ["u5"]], ["highlight", ["u5"]], ["intent", "static"], ["projection", "plan"]] as const)(
    "forbids %s on audio uses", (field, value) => {
      const { node, step, edge, errors } = example();
      const voiceUse = edge(step(5).id, "shows", node("voice").id);
      attrs(voiceUse)[field] = value;
      const diagnostic = field === "projection" ? "projection requires an oriented physical object" : `${field} is not allowed on audio`;
      expect(errors()).toContain(`${voiceUse.source} shows ${voiceUse.target}: comm-framing ${diagnostic}`);
    },
  );

  it.each(["chart", "diagram", "image"])("forbids projection on %s", kind => {
    const { graph, node, use, errors } = example(), chart = node("chart"), frame = use(8, "chart");
    attrs(chart).kind = kind;
    repin(graph, chart);
    attrs(frame).projection = "front";
    expect(errors()).toContain(`${frame.source} shows ${frame.target}: comm-framing projection requires an oriented physical object`);
  });

  it("requires source orientation for projection and disallows reusing the source as its fallback", () => {
    const { graph, node, use, errors } = example(), plan = node("plan"), frame = use(3, "plan");
    delete attrs(plan).orientation;
    repin(graph, plan);
    expect(errors()).toContain(`${frame.source} shows ${frame.target}: comm-framing projection requires an oriented physical object`);
    attrs(plan).orientation = "Front section";
    attrs(plan).fallback = attrs(plan).source;
    for (const use of graph.edges.filter(edge => edge.target === plan.id && edge.relation === "shows")) delete attrs(use).intent;
    repin(graph, plan);
    expect(errors()).toContain(`${plan.id}: fallback must differ from source`);
  });

  it.each(["talk", "film"])("refuses a script-fidelity exemption in the %s", cut => {
    const { node, step, errors } = example();
    attrs(node(cut)).reviews = [{ kind: "script-fidelity", status: "not-applicable", reason: "No change." }];
    expect(errors()).toContain(`${node(cut).id}: comm-script-fidelity review is required for ${step(5, cut).id}`);
  });

  it.each([
    "//host/file", "#row", "/", ".", "..", "a/..", "?query", "ftp://host/file", "https://example.invalid",
    "with space.svg", "bad\u0001file.svg", "path\\file.svg",
  ])("rejects %j for source, fallback and evidence", uri => {
    const { graph, node, errors } = example(), plan = node("plan"), proof = node("e1");
    (attrs(plan).source as Record<string, unknown>).uri = uri;
    (attrs(plan).fallback as Record<string, unknown>).uri = uri;
    attrs(proof).sourceUri = uri;
    repin(graph, plan);
    expect(errors()).toEqual(expect.arrayContaining([
      `${plan.id}: source.uri must be a URI`, `${plan.id}: fallback.uri must be a URI`, `${proof.id}: sourceUri must be a URI with a path`,
    ]));
  });

  it.each(["source", "fallback"])("rejects outer whitespace in %s media type", field => {
    const { graph, node, errors } = example(), plan = node("plan");
    (attrs(plan)[field] as Record<string, unknown>).mediaType = " image/svg+xml";
    repin(graph, plan);
    expect(errors()).toContain(`${plan.id}: ${field}.mediaType has leading or trailing whitespace`);
  });

  it.each([
    ["chart", "role", "voice"], ["chart", "scale", "1:10"], ["chart", "orientation", "Front"],
    ["chart", "action", [{ lang: "en", text: "Open." }]], ["chart", "staticResult", [{ lang: "en", text: "Open." }]],
    ["voice", "sourceAnimated", false],
  ] as const)("refuses %s.%s", (object, field, value) => {
    const { graph, node, errors } = example(), owner = node(object);
    attrs(owner)[field] = value;
    repin(graph, owner);
    expect(errors()).toContain(`${owner.id}: ${field} is not allowed for this kind`);
  });

  it("refuses repeated layer components and layers on a model", () => {
    const { graph, node, edge, errors } = example(), plan = node("plan"), model = node("model");
    const layer = { component: "base", source: "base.svg", date: "2026-04-01", credit: "Water Exhibit" };
    attrs(plan).layers = [layer, { ...layer }];
    (attrs(plan).components as string[]).push("base");
    (attrs(edge(plan.id, "coveredBy")).covers as string[]).push("base");
    attrs(model).layers = [layer];
    repin(graph, plan);
    repin(graph, model);
    expect(errors()).toEqual(expect.arrayContaining([
      `${plan.id}: layers[1].component repeats base`, `${model.id}: layers is not allowed for this kind`,
    ]));
  });
});
