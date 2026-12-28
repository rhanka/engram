import { describe, expect, it } from "vitest";
import type { Extraction, GraphEdge, GraphNode } from "../src/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { loadCommunicationProfile } from "../src/communication/profile.js";
import { validateCommunication } from "../src/communication/validate.js";
import { draft, fixture, isolatedCut, repin } from "./helpers/communication-fixture.js";

const profile = loadCommunicationProfile(draft);
const attributes = (item: GraphNode | GraphEdge) => item.attributes as Record<string, unknown>;
const find = (g: Extraction, key: string) => g.nodes.find(n => attributes(n).localKey === key)!;
const step = (g: Extraction, cut: string, key: string) => g.nodes.find(n => attributes(n).localKey === key &&
  g.edges.some(e => e.source === find(g, cut).id && e.relation === "hasStep" && e.target === n.id))!;
const edge = (g: Extraction, source: GraphNode, relation: string, target: GraphNode) =>
  g.edges.find(e => e.source === source.id && e.relation === relation && e.target === target.id)!;
const drop = (g: Extraction, target: GraphEdge) => { g.edges.splice(g.edges.indexOf(target), 1); };
const link = (g: Extraction, from: GraphNode, relation: string, to: GraphNode, attrs?: Record<string, unknown>) =>
  g.edges.push({ source: from.id, relation, target: to.id, source_file: from.source_file, confidence: "EXTRACTED", ...(attrs && { attributes: attrs }) });
const run = (g: Extraction) => validateCommunication(g, profile);
const errors = (g: Extraction) => run(g).errors;

describe("communication semantics", () => {
  it.each(["talk", "film"] as const)("accepts the %s as an isolated cut", cut => {
    expect(run(isolatedCut(cut))).toEqual({ errors: [], warnings: [] });
  });

  it("accepts both cuts, the local motivation path and an ordered film shot selection", () => {
    const g = fixture();
    const p = step(g, "film", "p1");
    const shot = g.edges.find(e => e.source === p.id && e.relation === "hasShot")!.target;
    edge(g, p, "conveys", find(g, "e1")).attributes = { shotIds: [shot] };
    expect(run(g)).toEqual({ errors: [], warnings: [] });
  });

  it("accepts a live hypothesis explicitly posed as a question", () => {
    const g = fixture();
    const c = find(g, "c6");
    attributes(c).epistemicStatus = "hypothesis";
    edge(g, step(g, "talk", "p10"), "conveys", c).attributes = { asQuestion: true };
    expect(errors(g)).toEqual([]);
  });

  it("accepts a positive fractional audience rate and rejects a zero rate", () => {
    const g = fixture(), audience = find(g, "visitors");
    attributes(audience).listeningWpm = 144.5;
    expect(errors(g)).toEqual([]);
    attributes(audience).listeningWpm = 0;
    expect(errors(g)).toContain(`${audience.id}: listeningWpm must be positive`);
  });

  it("accepts equivalent decimal representations for distinct claims across cuts", () => {
    const g = agreementExample();
    expect(errors(g)).toEqual([]);
  });

  it("rejects a changed ID and a duplicate node", () => {
    const g = fixture();
    const n = find(g, "u1");
    const oldId = n.id;
    n.id = "U:" + "0".repeat(32);
    g.edges.filter(e => e.target === oldId).forEach(e => { e.target = n.id; });
    expect(errors(g)).toContain(`${n.id}: expected stable ID ${oldId}`);
    const duplicated = fixture(), u = find(duplicated, "u1");
    duplicated.nodes.push(structuredClone(u));
    expect(errors(duplicated)).toContain(`${u.id}: duplicate node ID`);
  });

  it("rejects duplicate edges", () => {
    const g = fixture();
    const m = find(g, "m1"), c = find(g, "c1");
    g.edges.push(structuredClone(edge(g, m, "backedByClaim", c)));
    expect(errors(g)).toContain(`${m.id} backedByClaim ${c.id}: duplicate edge`);
  });

  it("rejects a relation whose name is inherited from the object prototype", () => {
    const g = fixture(), m = find(g, "m1"), c = find(g, "c1");
    edge(g, m, "backedByClaim", c).relation = "constructor";
    expect(errors(g)).toContain(`${m.id} constructor ${c.id}: unknown communication relation`);
  });

  it("checks rank, type counts and file types", () => {
    const g = fixture();
    const m = find(g, "m1"), cut = find(g, "film");
    link(g, m, "presupposes", cut);
    expect(errors(g)).toContain(`${m.id} presupposes ${cut.id}: rank 2 cannot target rank 4`);
    g.edges.pop();
    const a = find(g, "water");
    g.nodes.push(structuredClone(a));
    expect(errors(g)).toContain("CommunicationArtifact: expected exactly one node");
    g.nodes.pop();
    m.file_type = "image";
    expect(errors(g)).toContain(`${m.id}: expected file_type rationale`);
  });

  it.each([
    ["wrong key", { subjectKey: "tank_a" }, "subjectKey must be a canonical key"],
    ["invalid day", { period: "2026-02-29" }, "period must be a valid ISO date or increasing date range"],
    ["reversed range", { period: "2026-04-02/2026-04-01" }, "period must be a valid ISO date or increasing date range"],
    ["invalid XOR", { truthValue: false }, "expected exactly one of truthValue and quantity"],
    ["open record", { quantity: { value: "20", unit: "L", extra: true } }, "comm-quantity quantity.extra is unknown"],
    ["invalid decimal", { quantity: { value: "2e1", unit: "L" } }, "comm-quantity quantity.value must be string"],
    ["blank nested field", { quantity: { value: "20", unit: " " } }, "comm-quantity quantity.unit has leading or trailing whitespace"],
  ] as const)("rejects %s", (_name, patch, message) => {
    const g = fixture(), c = find(g, "c2");
    Object.assign(attributes(c), patch);
    expect(errors(g)).toContain(`${c.id}: ${message}`);
  });

  it("rejects a local reference of the wrong type", () => {
    const g = fixture(), binding = g.edges.find(e => e.relation === "fedBy")!;
    (attributes(binding).points as Record<string, unknown>[])[0]!.claimId = find(g, "m2").id;
    expect(errors(g)).toContain(`${binding.source} fedBy ${binding.target}: points[0].claimId must be ref to Claim`);
  });

  it("names unsupported claims even when cardinality also fails, and detects unused evidence", () => {
    const g = fixture(), c = find(g, "c7"), m = find(g, "m2"), proof = find(g, "e3");
    drop(g, edge(g, c, "groundedIn", proof));
    expect(errors(g)).toEqual(expect.arrayContaining([
      `${m.id}: backing claim ${c.id} has no located, pinned evidence`,
      `${c.id}: serves-goal has no located, pinned evidence`,
      `${proof.id}: evidence is unreachable from any message`,
    ]));
  });

  it("requires a located source and warns separately when reachable evidence is never cited", () => {
    const g = fixture(), c = find(g, "c7"), m = find(g, "m2"), proof = find(g, "e3");
    delete attributes(proof).locator;
    expect(errors(g)).toContain(`${m.id}: backing claim ${c.id} has no located, pinned evidence`);
    attributes(proof).locator = "question 1 results";
    g.edges = g.edges.filter(e => !(e.target === proof.id && e.relation === "conveys"));
    expect(run(g).warnings).toContain(`${proof.id}: reachable evidence is never cited`);
  });

  it("checks the declared ArchiMate motivation type and authority pin", () => {
    const g = fixture(), c = find(g, "c7"), goal = find(g, "goal");
    attributes(goal).targetType = "driver";
    expect(errors(g)).toContain(`${c.id}: serves-goal requires an ArchiMate goal at ${goal.id}`);
    attributes(goal).targetType = "goal";
    (attributes(goal).profilePin as Record<string, unknown>).contentDigest = "sha256:" + "0".repeat(64);
    expect(errors(g)).toContain(`${c.id}: serves-goal requires an ArchiMate goal at ${goal.id}`);
  });

  it("rejects motivation on a message and invalid stakeholder types", () => {
    const g = fixture(), m = find(g, "m2"), b = find(g, "visitors"), d = find(g, "stakeholder");
    link(g, m, "aboutSubject", find(g, "goal"), { role: "serves-goal" });
    expect(errors(g)).toContain(`${m.id}: motivation role serves-goal requires a Claim`);
    attributes(d).targetKind = "view";
    g.edges.pop();
    expect(errors(g)).toContain(`${b.id}: representsStakeholder requires an ArchiMate stakeholder at ${d.id}`);
  });

  it("rejects hypotheses in films and unmarked live hypotheses", () => {
    const g = fixture(), c = find(g, "c2");
    attributes(c).epistemicStatus = "hypothesis";
    expect(errors(g)).toEqual(expect.arrayContaining([
      `${step(g, "film", "p5").id}: film conveys hypothesis ${c.id}`,
      `${step(g, "talk", "p5").id}: live hypothesis ${c.id} must be a question`,
    ]));
  });

  it("rejects an undeclared omission with the cut and message IDs", () => {
    const g = fixture(), cut = find(g, "film"), m = find(g, "m4");
    drop(g, edge(g, cut, "omits", m));
    expect(errors(g)).toContain(`${cut.id}: comm-message-unconveyed ${m.id}`);
  });

  it("rejects omission of a delivered or supporting message and a blank omission reason", () => {
    const g = fixture(), cut = find(g, "film"), supporting = find(g, "m3"), delivered = find(g, "m1");
    link(g, cut, "omits", supporting, { reason: "Shorter cut" });
    expect(errors(g)).toContain(`${cut.id}: invalid omission of ${supporting.id}`);
    g.edges.pop();
    link(g, cut, "omits", delivered, { reason: "Shorter cut" });
    expect(errors(g)).toContain(`${cut.id}: invalid omission of ${delivered.id}`);
    g.edges.pop();
    const omission = edge(g, cut, "omits", find(g, "m4"));
    attributes(omission).reason = " ";
    expect(errors(g)).toContain(`${cut.id} omits ${omission.target}: reason must be string`);
  });

  it("rejects prerequisite cycles with a participating element ID", () => {
    const g = fixture(), a = find(g, "m1"), b = find(g, "m2");
    link(g, a, "presupposes", b);
    expect(errors(g)).toContain(`${a.id}: presupposes cycle`);
  });

  it("requires the caveat even after a declared omission", () => {
    const g = fixture(), cut = find(g, "film"), caveat = find(g, "m3");
    drop(g, edge(g, step(g, "film", "p4"), "conveys", caveat));
    expect(errors(g)).toContain(`${cut.id}: cut closure is missing ${caveat.id}`);
  });

  it("rejects an unrelated claim in the film", () => {
    const g = fixture(), cut = find(g, "film"), claim = find(g, "c6");
    link(g, step(g, "film", "p9"), "conveys", claim);
    expect(errors(g)).toContain(`${cut.id}: cut closure has extra ${claim.id}`);
  });

  it("requires an ordered first appearance for prerequisites, terms and caveats", () => {
    const g = fixture(), cut = find(g, "film"), p = step(g, "film", "p1"), m1 = find(g, "m1"), m2 = find(g, "m2");
    link(g, p, "conveys", m2);
    expect(errors(g)).toEqual(expect.arrayContaining([
      `${cut.id}: ${m1.id} must appear before ${m2.id} (step 1, shot 1 vs step 1, shot 1)`,
      `${cut.id}: ${find(g, "m3").id} must appear no later than ${m2.id} (step 4, shot 1 vs step 1, shot 1)`,
    ]));
    g.edges.pop();
    const term = find(g, "overflow");
    edge(g, p, "conveys", term).source = step(g, "film", "p2").id;
    expect(errors(g)).toContain(`${cut.id}: ${term.id} must appear no later than ${m1.id} (step 2, shot 1 vs step 1, shot 1)`);
  });

  it("rejects foreign, repeated and talk shot selections", () => {
    const g = fixture(), message = find(g, "m1"), p = step(g, "film", "p1");
    const filmEdge = edge(g, p, "conveys", message);
    const other = g.edges.find(e => e.source === step(g, "film", "p2").id && e.relation === "hasShot")!.target;
    const own = g.edges.find(e => e.source === p.id && e.relation === "hasShot")!.target;
    filmEdge.attributes = { shotIds: [other] };
    expect(errors(g)).toContain(`${p.id}: invalid shot selection for ${message.id}`);
    filmEdge.attributes = { shotIds: [own, own] };
    expect(errors(g)).toContain(`${p.id}: invalid shot selection for ${message.id}`);
    delete filmEdge.attributes;
    const talk = step(g, "talk", "p1");
    edge(g, talk, "conveys", message).attributes = { shotIds: [own] };
    expect(errors(g)).toContain(`${talk.id}: invalid shot selection for ${message.id}`);
  });

  it("uses declared sequence and requires translations for the cut's language", () => {
    const g = fixture(), p = step(g, "film", "p1"), cut = find(g, "film"), message = find(g, "m1");
    attributes(p).sequence = 2;
    expect(errors(g)).toContain(`${cut.id}: steps must be numbered consecutively (found ${p.id} at 2)`);
    attributes(p).sequence = 1;
    attributes(message).statement = [{ lang: "fr", text: "Suivre la sortie." }];
    expect(errors(g)).toContain(`${message.id}: statement lacks en for cut ${cut.id}`);
  });

  it("rejects repeated languages in shared text and speech in the wrong cut language", () => {
    const g = fixture(), m = find(g, "m1"), cut = find(g, "film"), p = step(g, "film", "p1");
    (attributes(m).statement as unknown[]).push({ lang: "en", text: "Follow the pipe." });
    expect(errors(g)).toContain(`${m.id}: statement repeats a language`);
    (attributes(m).statement as unknown[]).pop();
    attributes(p).speech = [{ lang: "fr", text: "Suivre la sortie." }];
    expect(errors(g)).toContain(`${p.id}: speech lacks en for cut ${cut.id}`);
  });

  it("rejects an incompatible film support, a missing target and a shot without a visual", () => {
    const g = fixture(), cut = find(g, "film"), p = step(g, "film", "p1");
    attributes(cut).support = "live-screen";
    expect(errors(g)).toContain(`${cut.id}: support is incompatible with mode`);
    attributes(cut).support = "video-file";
    const target = attributes(cut).target;
    delete attributes(cut).target;
    expect(errors(g)).toContain(`${cut.id}: film requires target`);
    attributes(cut).target = target;
    const shot = g.edges.find(e => e.source === p.id && e.relation === "hasShot")!.target;
    drop(g, g.edges.find(e => e.source === shot && e.relation === "shows")!);
    expect(errors(g)).toContain(`${shot}: film shot must show a visual`);
  });

  it("rejects missing conditional object or entity attributes", () => {
    for (const [key, field, message] of [
      ["chart", "form", "chart requires form"],
      ["voice", "role", "audio requires role"],
      ["plan", "sourceAnimated", "visual requires sourceAnimated"],
      ["tank", "targetType", "entity requires targetType"],
    ] as const) {
      const g = fixture(), node = find(g, key);
      delete attributes(node)[field];
      expect(errors(g)).toContain(`${node.id}: ${message}`);
    }
  });

  it("rejects contradictory values within one cut", () => {
    const g = fixture(), earlier = find(g, "c3"), later = find(g, "c4");
    attributes(later).predicate = attributes(earlier).predicate;
    expect(errors(g)).toContain(`${later.id}: delivered value conflicts with ${earlier.id}`);
  });

  it.each([
    ["value", { value: "12", unit: "L" }],
    ["unit case", { value: "1", unit: "l" }],
    ["value kind", undefined],
  ] as const)("rejects disagreement by %s across cuts", (_name, quantity) => {
    const g = agreementExample();
    const first = find(g, "c6"), second = find(g, "agreement-claim");
    if (quantity) attributes(second).quantity = quantity;
    else {
      delete attributes(second).quantity;
      attributes(second).truthValue = true;
    }
    expect(errors(g)).toContain(`${second.id}: delivered value conflicts with ${first.id}`);
  });
});

function agreementExample(): Extraction {
  const g = fixture(), c6 = find(g, "c6");
  delete attributes(c6).truthValue;
  attributes(c6).quantity = { value: "1.0", unit: "L" };
  const clone = (original: GraphNode, localKey: string, prefix: string, patch: Record<string, unknown>) => {
    const node = structuredClone(original);
    node.id = prefix + ":" + digestOfPreimage(["communication@0", "water-exhibit", node.node_type, [localKey]]).slice(0, 32);
    node.attributes = { ...attributes(node), localKey, ...patch };
    g.nodes.push(node);
    return node;
  };
  const comparison = clone(c6, "agreement-claim", "C", { quantity: { value: "01.00", unit: "L" } });
  const m5 = clone(find(g, "m3"), "m5", "M", { order: 5 });
  link(g, m5, "belongsToArtifact", find(g, "water"));
  link(g, m5, "backedByClaim", comparison);
  link(g, comparison, "groundedIn", find(g, "e1"));
  link(g, step(g, "film", "p4"), "conveys", m5);
  link(g, step(g, "film", "p4"), "conveys", comparison);
  return g;
}

const shotsOf = (g: Extraction, p: GraphNode) => g.edges.filter(e => e.source === p.id && e.relation === "hasShot")
  .map(e => g.nodes.find(n => n.id === e.target)!);

describe("communication timing and voice", () => {
  it.each(["talk", "film"] as const)("accepts the authored %s timing and language", cut => {
    expect(errors(isolatedCut(cut))).toEqual([]);
  });

  it("rejects a 91 s film against a 90 s target", () => {
    const g = fixture(), cut = find(g, "film"), p = step(g, "film", "p9");
    attributes(p).duration = 11000;
    expect(errors(g)).toContain(`${cut.id}: film duration 91000 ms is outside 90000 ± 0 ms`);
  });

  it("accepts the tolerance boundary", () => {
    const g = fixture(), cut = find(g, "film");
    attributes(cut).target = 89000;
    expect(errors(g)).toContain(`${cut.id}: film duration 90000 ms is outside 89000 ± 0 ms`);
    attributes(cut).tolerance = 1000;
    expect(errors(g)).toEqual([]);
  });

  it("includes question time in the talk budget", () => {
    const g = fixture(), cut = find(g, "talk");
    attributes(cut).questionReserve = 1000;
    expect(errors(g)).toContain(`${cut.id}: duration 151000 ms including questions exceeds budget 150000 ms`);
  });

  it("rejects a film question reserve", () => {
    const g = fixture(), cut = find(g, "film");
    attributes(cut).questionReserve = 1;
    expect(errors(g)).toContain(`${cut.id}: film question reserve must be zero`);
  });

  it("rejects a film step whose shot lengths do not add up", () => {
    const g = fixture(), p = step(g, "film", "p1");
    attributes(shotsOf(g, p)[0]!).duration = 3999;
    expect(errors(g)).toContain(`${p.id}: shots total 9999 ms for step duration 10000 ms`);
  });

  it("rejects manually advanced film steps", () => {
    const g = fixture(), p = step(g, "film", "p1");
    attributes(p).advance = "user";
    expect(errors(g)).toContain(`${p.id}: film step must advance by clock`);
  });

  it.each([
    ["text", 31, "reading pace exceeded (37 words in 10000 ms at 180 wpm)"],
    ["speech", 25, "listening pace exceeded (25 words in 10000 ms at 145 wpm)"],
  ] as const)("checks the %s word count against the audience pace", (field, words, message) => {
    const g = fixture(), p = step(g, "film", "p1");
    attributes(p)[field] = [{ lang: "en", text: "word\t".repeat(words) }];
    expect(errors(g)).toContain(`${p.id}: ${message}`);
  });

  it("counts repeated credits once per step and checks individual shot credits", () => {
    const g = fixture(), p = step(g, "film", "p1"), [a, b] = shotsOf(g, p);
    const line = "credit ".repeat(12).trim();
    attributes(a!).creditLines = [line];
    attributes(b!).creditLines = [line];
    attributes(p).creditLines = [line];
    expect(errors(g)).toEqual([]);
    attributes(a!).creditLines = ["credit ".repeat(13).trim()];
    expect(errors(g)).toEqual(expect.arrayContaining([
      `${a!.id}: reading pace exceeded (13 words in 4000 ms at 180 wpm)`,
      `${p.id}: reading pace exceeded (43 words in 10000 ms at 180 wpm)`,
    ]));
  });

  it("uses the declared audience rate", () => {
    const g = fixture(), p = step(g, "film", "p1");
    attributes(find(g, "visitors")).listeningWpm = 35;
    expect(errors(g)).toContain(`${p.id}: listening pace exceeded (6 words in 10000 ms at 35 wpm)`);
  });

  it("requires voice on a spoken film step", () => {
    const g = fixture(), p = step(g, "film", "p1");
    drop(g, edge(g, p, "shows", find(g, "voice")));
    expect(errors(g)).toContain(`${p.id}: spoken film step requires voice`);
  });

  it("requires a transcript for a voice use", () => {
    const g = fixture(), p = step(g, "film", "p1"), voice = find(g, "voice");
    delete attributes(p).speech;
    expect(errors(g)).toContain(`${p.id}: voice ${voice.id} requires a step transcript`);
  });

  it("requires captions on a spoken film step", () => {
    const g = fixture(), p = step(g, "film", "p1");
    delete attributes(p).captions;
    expect(errors(g)).toContain(`${p.id}: spoken film step requires captions`);
  });

  it("checks the language of captions and voice against the cut", () => {
    const g = fixture(), p = step(g, "film", "p1"), cut = find(g, "film"), voice = find(g, "voice");
    attributes(p).captions = [{ lang: "fr", text: "Le trop-plein." }];
    expect(errors(g)).toContain(`${p.id}: captions lacks en for cut ${cut.id}`);
    attributes(voice).language = "fr";
    expect(errors(g)).toContain(`${p.id}: voice ${voice.id} must use the language of cut ${cut.id}`);
  });
});

it("rejects leading and trailing spaces in keys and language tags without trimming prose", () => {
  const g = fixture(), artifact = g.nodes.find(n => n.node_type === "CommunicationArtifact")!;
  const message = find(g, "m1"), chart = find(g, "chart");
  attributes(artifact).languages = ["en", "en "];
  attributes(message).localKey = " m1 ";
  attributes(message).statement = [{ lang: "en", text: " Text. " }, { lang: " en", text: "Text." }];
  attributes(chart).parts = ["input ", "retained", "overflow"];
  const result = errors(g);
  expect(result).toEqual(expect.arrayContaining([
    `${artifact.id}: languages[1] has leading or trailing whitespace`,
    `${message.id}: localKey has leading or trailing whitespace`,
    `${message.id}: statement[1].lang has leading or trailing whitespace`,
    `${chart.id}: parts[0] has leading or trailing whitespace`,
  ]));
  expect(result).not.toContain(`${message.id}: statement[0].text must be string`);
});

it.each(["reported", "derived", "hypothesis", "illustrative"])("checks invented quantity provenance as %s", status => {
  const g = fixture(), claim = find(g, "c5");
  delete attributes(claim).truthValue;
  Object.assign(attributes(claim), { epistemicStatus: status, quantity: { value: "0", unit: "L" } });
  drop(g, edge(g, claim, "groundedIn", find(g, "e1")));
  const result = errors(g);
  const missingEvidence = `${claim.id}: comm-quantity-provenance requires located, pinned evidence`;
  if (status === "illustrative") expect(result).not.toContain(missingEvidence);
  else expect(result).toContain(missingEvidence);
  expect(result).toContain(`${find(g, "m3").id}: comm-unsupported-message requires a grounded backing claim`);
});

it("requires state snapshots for a conveyed quantity bound to a physical object", () => {
  const g = fixture(), p = step(g, "film", "p5");
  delete attributes(p).states;
  expect(errors(g)).toContain(`${p.id}: comm-state-sequence requires states for the depicted quantities`);
});

it("refuses a script-fidelity exemption for a projection alone", () => {
  const g = fixture(), cut = find(g, "film"), plan = find(g, "plan");
  const p = step(g, "film", "p1");
  for (const key of ["c2", "c3", "c4"]) drop(g, edge(g, p, "conveys", find(g, key)));
  delete attributes(p).states;
  const frames = shotsOf(g, p).map(shot => edge(g, shot, "shows", plan));
  for (const frame of frames) delete attributes(frame).projection;
  attributes(cut).reviews = [{ kind: "script-fidelity", status: "not-applicable", reason: "No change" }];
  const diagnostic = `${cut.id}: comm-script-fidelity review is required for ${p.id}`;
  expect(errors(g)).not.toContain(diagnostic);
  attributes(frames[0]!).projection = "plan";
  expect(errors(g)).toContain(diagnostic);
});

it("counts the cut language independently and never counts direction", () => {
  const g = fixture(), p = step(g, "film", "p5");
  attributes(find(g, "water")).languages = ["en", "fr"];
  const longText = "word ".repeat(100).trim();
  for (const channel of ["text", "speech", "captions"]) {
    attributes(p)[channel] = [{ lang: "en", text: "Fill." }, { lang: "fr", text: longText }];
  }
  attributes(p).direction = [{ lang: "en", text: longText }];
  expect(errors(g).filter(error => error.startsWith(p.id))).toEqual([]);
  attributes(p).text = [{ lang: "en", text: longText }, { lang: "fr", text: "Court." }];
  expect(errors(g)).toContain(`${p.id}: reading pace exceeded (101 words in 10000 ms at 180 wpm)`);
});

it.each(["text", "speech", "captions", "direction"])("requires the selected language in supplied %s", channel => {
  const g = fixture(), cut = find(g, "film"), p = step(g, "film", "p5");
  attributes(find(g, "water")).languages = ["en", "fr"];
  attributes(p)[channel] = [{ lang: "fr", text: "Remplir." }];
  expect(errors(g)).toContain(`${p.id}: ${channel} lacks en for cut ${cut.id}`);
});

it("refuses an undeclared tag even on shared text outside the cut language", () => {
  const g = fixture(), plan = find(g, "plan");
  (attributes(plan).alternative as unknown[]).push({ lang: "de", text: "Überlauf." });
  expect(errors(g)).toContain(`${plan.id}: alternative[1].lang is outside artifact languages`);
});

it("applies the audience pace when French is the selected language", () => {
  const g = fixture(), p = step(g, "film", "p9");
  for (const node of g.nodes) {
    if (attributes(node).language === "en") attributes(node).language = "fr";
    for (const value of Object.values(attributes(node))) {
      if (!Array.isArray(value)) continue;
      for (const entry of value) {
        if (entry?.lang === "en") entry.lang = "fr";
        else if (entry?.lang === "fr") entry.lang = "en";
      }
    }
    if (node.node_type === "PresentationObject") repin(g, node);
  }
  const lines = attributes(p).text as { lang: string; text: string }[];
  lines.push({ lang: "en", text: "word ".repeat(100).trim() });
  expect(errors(g)).toEqual([]);
  attributes(find(g, "visitors")).readingWpm = 150;
  expect(errors(g)).toContain(`${p.id}: reading pace exceeded (26 words in 10000 ms at 150 wpm)`);
});
