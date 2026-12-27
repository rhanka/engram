import { canonDecimal, compareDecimal } from "../decimal.js";
import { isRecord } from "../profile-validate.js";
import { fields, nonblank } from "./attributes.js";
import type { CommunicationGraph } from "./validate.js";

const sharedText = new Map([
  ["CommunicationArtifact", ["title", "purpose", "request", "stakes"]],
  ["Message", ["statement"]], ["Claim", ["statement"]], ["GlossaryTerm", ["term", "definition"]],
  ["DiscourseUnit", ["title"]], ["PresentationObject", ["alternative", "action", "staticResult"]],
]);

type Appearance = { index: number; step: number; shot?: number };
type DeliveredValue = { id: string; value: boolean } | { id: string; value: string; unit: string };

function localized(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function dependencies(graph: CommunicationGraph, id: string) {
  return {
    backing: graph.targets(id, "backedByClaim"),
    prerequisites: graph.targets(id, "presupposes"),
    caveatsAndTerms: [
      ...graph.incoming(id, "qualifies").map(edge => edge.source),
      ...graph.targets(id, "usesTerm"),
    ],
    sources: graph.targets(id, "groundedIn"),
  };
}

function checkCycles(graph: CommunicationGraph, errors: string[]) {
  const complete = new Set<string>();
  for (const id of graph.byId.keys()) {
    if (complete.has(id)) continue;
    const active = new Set([id]);
    const stack = [{ id, edges: graph.targets(id, "presupposes").values() }];
    while (stack.length) {
      const frame = stack.at(-1)!;
      const next = frame.edges.next();
      if (next.done) {
        active.delete(frame.id);
        complete.add(frame.id);
        stack.pop();
      } else if (active.has(next.value)) {
        errors.push(`${next.value}: presupposes cycle`);
      } else if (!complete.has(next.value)) {
        active.add(next.value);
        stack.push({ id: next.value, edges: graph.targets(next.value, "presupposes").values() });
      }
    }
  }
}

function checkAgreement(graph: CommunicationGraph, cuts: Map<string, Appearance>[], errors: string[]) {
  const values = new Map<string, DeliveredValue>();
  const delivered = new Set(cuts.flatMap(cut => [...cut.keys()]));
  for (const id of delivered) {
    if (graph.byId.get(id)?.node_type !== "Claim") continue;
    const claim = graph.attrs(id);
    const { truthValue, quantity } = claim;
    let current: DeliveredValue;
    if (typeof truthValue === "boolean") current = { id, value: truthValue };
    else {
      if (!isRecord(quantity) || typeof quantity.value !== "string" || typeof quantity.unit !== "string") continue;
      const value = canonDecimal(quantity.value, true);
      if (value === null) continue;
      current = { id, value, unit: quantity.unit };
    }
    const coordinate = [claim.subjectKey, claim.predicate, claim.scope, claim.period];
    if (!coordinate.every(nonblank)) continue;
    const key = JSON.stringify(coordinate);
    const first = values.get(key);
    if (!first) values.set(key, current);
    else {
      const matches = "unit" in first && "unit" in current
        ? first.unit === current.unit && compareDecimal(first.value, current.value) === 0
        : first.value === current.value;
      if (!matches) errors.push(`${id}: delivered value conflicts with ${first.id}`);
    }
  }
}

function checkTranslations(graph: CommunicationGraph, cutId: string, first: Map<string, Appearance>, errors: string[]) {
  const language = graph.attrs(cutId).language;
  const shared = new Set([...first.keys(), ...graph.targets(cutId, "forArtifact")]);
  for (const step of graph.targets(cutId, "hasStep")) {
    for (const key of ["text", "speech", "captions"]) {
      const value = graph.attrs(step)[key];
      if (value !== undefined && localized(value).some(record => record.lang !== language)) errors.push(`${step}: ${key} must use the language of cut ${cutId}`);
    }
    graph.targets(step, "usesUnit").forEach(id => shared.add(id));
    for (const position of [step, ...graph.targets(step, "hasShot")]) {
      graph.targets(position, "shows").forEach(id => shared.add(id));
    }
  }
  for (const id of shared) {
    const node = graph.byId.get(id);
    if (!node) continue;
    for (const key of sharedText.get(node.node_type ?? "") ?? []) {
      const value = fields(node)[key];
      if (value !== undefined && !localized(value).some(record => record.lang === language)) {
        errors.push(`${id}: ${key} lacks ${typeof language === "string" ? language : "the language"} for cut ${cutId}`);
      }
    }
  }
}

function checkClosure(graph: CommunicationGraph, cutId: string, first: Map<string, Appearance>, messages: string[], errors: string[]) {
  // Iteration also visits newly added dependencies, once each.
  const expected = new Set(messages);
  for (const id of expected) {
    const { backing, prerequisites, caveatsAndTerms, sources } = dependencies(graph, id);
    for (const dependency of [...backing, ...prerequisites, ...caveatsAndTerms, ...sources]) expected.add(dependency);
  }
  for (const id of expected) if (!first.has(id)) errors.push(`${cutId}: cut closure is missing ${id}`);
  for (const [id, at] of first) {
    if (!expected.has(id)) errors.push(`${cutId}: cut closure has extra ${id}`);
    const { prerequisites, caveatsAndTerms } = dependencies(graph, id);
    for (const [related, strict] of [[prerequisites, true], [caveatsAndTerms, false]] as const) {
      for (const dependency of related) {
        const prior = first.get(dependency);
        if (prior && (prior.index > at.index || (strict && prior.index === at.index))) {
          const position = (point: Appearance) => `step ${point.step}${point.shot === undefined ? "" : `, shot ${point.shot}`}`;
          errors.push(`${cutId}: ${dependency} must appear ${strict ? "before" : "no later than"} ${id} (${position(prior)} vs ${position(at)})`);
        }
      }
    }
  }
}

function sequenceOf(graph: CommunicationGraph, id: string) {
  const sequence = graph.attrs(id).sequence;
  return typeof sequence === "number" ? sequence : 0;
}

function ordered(graph: CommunicationGraph, owner: string, relation: string, kind: string, errors: string[]) {
  const ids = graph.targets(owner, relation).sort((a, b) => sequenceOf(graph, a) - sequenceOf(graph, b));
  ids.forEach((id, index) => {
    const sequence = sequenceOf(graph, id);
    if (sequence !== index + 1) errors.push(`${owner}: ${kind} must be numbered consecutively (found ${id} at ${sequence})`);
  });
  return ids;
}

function cutAppearances(graph: CommunicationGraph, cutId: string, film: boolean, errors: string[]) {
  const first = new Map<string, Appearance>();
  let index = 0;
  for (const step of ordered(graph, cutId, "hasStep", "steps", errors)) {
    const shots = ordered(graph, step, "hasShot", "shots", errors);
    if (film && !shots.length) errors.push(`${step}: film step must have a shot`);
    if (!film && shots.length) errors.push(`${step}: talk step cannot have shots`);
    const positions = film ? shots : [step];
    if (film) for (const shot of shots) {
      if (!graph.targets(shot, "shows").some(id => graph.byId.get(id)?.node_type === "PresentationObject" && graph.attrs(id).kind !== "audio")) {
        errors.push(`${shot}: film shot must show a visual`);
      }
    }

    let conveysMessage = false;
    for (const edge of graph.out(step, "conveys")) {
      const { target } = edge;
      const { shotIds, asQuestion } = fields(edge);
      const selected = shotIds === undefined ? positions : shotIds;
      if (shotIds !== undefined && (!film || !Array.isArray(shotIds) || !shotIds.length ||
          new Set(shotIds).size !== shotIds.length || shotIds.some(id => !shots.includes(id)))) {
        errors.push(`${step}: invalid shot selection for ${target}`);
        continue;
      }
      if (!Array.isArray(selected) || selected.length === 0) continue;
      const applicable = new Set(selected);
      const offset = positions.findIndex(id => applicable.has(id));
      const at: Appearance = { index: index + offset, step: sequenceOf(graph, step),
        ...(film && { shot: sequenceOf(graph, positions[offset]!) }) };
      if (at.index < (first.get(target)?.index ?? Infinity)) first.set(target, at);
      conveysMessage ||= graph.byId.get(target)?.node_type === "Message";
      if (graph.attrs(target).epistemicStatus === "hypothesis") {
        if (film) errors.push(`${step}: film conveys hypothesis ${target}`);
        else if (asQuestion !== true) errors.push(`${step}: live hypothesis ${target} must be a question`);
      }
    }
    if (!conveysMessage) errors.push(`${step}: step must convey a message`);
    index += positions.length;
  }
  return first;
}

export function validateCuts(graph: CommunicationGraph, errors: string[]) {
  checkCycles(graph, errors);
  const core = graph.ofType("Message").filter(node => fields(node).priority === "core").map(node => node.id);
  const cuts = graph.ofType("Scenario").map(({ id }) => {
    const { mode, support, language, target } = graph.attrs(id);
    const film = mode === "recorded-video";
    if (support !== "browser" && support !== (film ? "video-file" : "live-screen")) errors.push(`${id}: support is incompatible with mode`);
    if (film && target === undefined) errors.push(`${id}: film requires target`);
    const artifact = graph.targets(id, "forArtifact")[0];
    const audience = graph.targets(id, "targetsAudience")[0];
    const languages = artifact && graph.attrs(artifact).languages;
    if (!Array.isArray(languages) || !languages.includes(language)) errors.push(`${id}: cut language is outside artifact languages`);
    if (artifact && audience && !graph.targets(artifact, "addressesAudience").includes(audience)) {
      errors.push(`${id}: audience ${audience} is outside the artifact's intended audiences`);
    }
    const first = cutAppearances(graph, id, film, errors);
    const omissions = new Set<string>();
    for (const edge of graph.out(id, "omits")) {
      if (!core.includes(edge.target) || first.has(edge.target)) errors.push(`${id}: invalid omission of ${edge.target}`);
      else if (nonblank(fields(edge).reason)) omissions.add(edge.target);
    }
    if (!core.some(message => first.has(message))) errors.push(`${id}: cut must convey a core message`);
    for (const message of core) {
      if (!first.has(message) && !omissions.has(message)) errors.push(`${id}: comm-message-unconveyed ${message}`);
    }
    checkClosure(graph, id, first, [...first.keys()].filter(target => graph.byId.get(target)?.node_type === "Message"), errors);
    checkTranslations(graph, id, first, errors);
    return first;
  });
  checkAgreement(graph, cuts, errors);
  return new Set(cuts.flatMap(cut => [...cut.keys()]));
}
