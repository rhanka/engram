import { canonDecimal, compareDecimal } from "../decimal.js";
import { isRecord } from "../profile-validate.js";
import { fields, nonblank, strings } from "./attributes.js";
import { validateMedia } from "./media.js";
import { checkStates } from "./states.js";
import type { CommunicationGraph } from "./validate.js";

const sharedText = new Map([
  ["CommunicationArtifact", ["title", "purpose", "request", "stakes"]],
  ["Message", ["statement"]], ["Claim", ["statement"]], ["GlossaryTerm", ["term", "definition"]],
  ["DiscourseUnit", ["title"]], ["PresentationObject", ["alternative", "action", "staticResult"]],
  ["DeliveryStep", ["text", "speech", "captions", "direction"]],
]);

type Appearance = { index: number; step: number; shot?: number };
type DeliveredValue = { id: string; value: boolean } | { id: string; value: string; unit: string };

function localized(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function selectText(value: unknown, language: unknown) {
  return localized(value).filter(entry => entry.lang === language).map(entry => entry.text).find(nonblank);
}

const numberOr = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const countWords = (lines: string[]) => lines.reduce((total, line) => total + (line.trim().match(/\S+/gu)?.length ?? 0), 0);

function checkTiming(graph: CommunicationGraph, cutId: string, steps: string[], film: boolean, audience: string | undefined, errors: string[]) {
  const { language, budget, target, tolerance, questionReserve } = graph.attrs(cutId);
  const rates = graph.attrs(audience ?? "");
  const reading = numberOr(rates.readingWpm, 180), listening = numberOr(rates.listeningWpm, 145);
  const durationOf = (id: string) => numberOr(graph.attrs(id).duration);
  const pace = (id: string, lines: string[], kind: string, rate: number) => {
    const words = countWords(lines), duration = durationOf(id);
    if (words * 60_000 > duration * rate) errors.push(`${id}: ${kind} pace exceeded (${words} words in ${duration} ms at ${rate} wpm)`);
  };
  const total = steps.reduce((sum, step) => sum + durationOf(step), 0);
  const reserve = numberOr(questionReserve), margin = numberOr(tolerance);
  if (typeof budget === "number" && total + reserve > budget) {
    errors.push(`${cutId}: duration ${total + reserve} ms including questions exceeds budget ${budget} ms`);
  }
  if (film && reserve !== 0) errors.push(`${cutId}: film question reserve must be zero`);
  if (film && typeof target === "number" && Math.abs(total - target) > margin) {
    errors.push(`${cutId}: film duration ${total} ms is outside ${target} ± ${margin} ms`);
  }
  for (const step of steps) {
    const { text, speech, captions, creditLines, advance } = graph.attrs(step);
    const shots = graph.targets(step, "hasShot");
    const credits = new Set(strings(creditLines));
    if (film) {
      if (advance !== "clock") errors.push(`${step}: film step must advance by clock`);
      const sum = shots.reduce((time, shot) => time + durationOf(shot), 0);
      if (sum !== durationOf(step)) errors.push(`${step}: shots total ${sum} ms for step duration ${durationOf(step)} ms`);
    }
    for (const shot of shots) {
      const lines = strings(graph.attrs(shot).creditLines);
      lines.forEach(line => credits.add(line));
      pace(shot, lines, "reading", reading);
    }
    const transcript = selectText(speech, language);
    const subtitles = selectText(captions, language);
    const voices = graph.targets(step, "shows").filter(id => graph.attrs(id).kind === "audio" && graph.attrs(id).role === "voice");
    if (film && transcript && !voices.length) errors.push(`${step}: spoken film step requires voice`);
    if (film && transcript && !subtitles) errors.push(`${step}: spoken film step requires captions`);
    for (const voice of voices) {
      if (!transcript) errors.push(`${step}: voice ${voice} requires a step transcript`);
      if (graph.attrs(voice).language !== language) errors.push(`${step}: voice ${voice} must use the language of cut ${cutId}`);
    }
    pace(step, [transcript].filter(nonblank), "listening", listening);
    pace(step, [selectText(text, language), subtitles, ...credits].filter(nonblank), "reading", reading);
  }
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

function checkAgreement(graph: CommunicationGraph, delivered: Set<string>, errors: string[]) {
  const values = new Map<string, DeliveredValue>();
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
    shared.add(step);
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
      if (value !== undefined && !selectText(value, language)) {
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

function cutAppearances(graph: CommunicationGraph, steps: string[], film: boolean, errors: string[]) {
  const first = new Map<string, Appearance>();
  const conveyed = new Map<string, Set<string>>();
  let index = 0;
  for (const step of steps) {
    const shots = ordered(graph, step, "hasShot", "shots", errors);
    if (film && !shots.length) errors.push(`${step}: film step must have a shot`);
    if (!film && shots.length) errors.push(`${step}: talk step cannot have shots`);
    const positions = film ? shots : [step];
    for (const position of positions) conveyed.set(position, new Set());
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
      for (const position of applicable) conveyed.get(position)?.add(target);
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
    checkStates(graph, step, positions, conveyed, errors);
    index += positions.length;
  }
  return { first, conveyed };
}

export function validateCuts(graph: CommunicationGraph, errors: string[]) {
  checkCycles(graph, errors);
  const checkMediaUses = validateMedia(graph, errors);
  const artifact = graph.ofType("CommunicationArtifact")[0];
  const artifactLanguages = strings(graph.attrs(artifact?.id ?? "").languages);
  for (const node of graph.byId.values()) {
    for (const key of sharedText.get(node.node_type ?? "") ?? []) {
      const value = fields(node)[key];
      if (!Array.isArray(value)) continue;
      value.forEach((entry, index) => {
        if (isRecord(entry) && nonblank(entry.lang) && !artifactLanguages.includes(entry.lang)) {
          errors.push(`${node.id}: ${key}[${index}].lang is outside artifact languages`);
        }
      });
    }
  }
  const core = graph.ofType("Message").filter(node => fields(node).priority === "core").map(node => node.id);
  const cuts = graph.ofType("Scenario").map(({ id }) => {
    const { mode, support, language, target, reviews } = graph.attrs(id);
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
    const steps = ordered(graph, id, "hasStep", "steps", errors);
    const { first, conveyed } = cutAppearances(graph, steps, film, errors);
    if (Array.isArray(reviews) && reviews.filter(isRecord).some(review =>
      review.kind === "script-fidelity" && review.status === "not-applicable")) {
      for (const step of steps) {
        const declared = graph.attrs(step).states;
        const interpolates = Array.isArray(declared) && declared.filter(isRecord).some(state => state.transition === "interpolate");
        const illustrative = graph.targets(step, "conveys").some(target => graph.attrs(target).epistemicStatus === "illustrative");
        const projection = [step, ...graph.targets(step, "hasShot")].some(at =>
          graph.out(at, "shows").some(use => Object.hasOwn(fields(use), "projection")));
        if (interpolates || illustrative || projection) errors.push(`${id}: comm-script-fidelity review is required for ${step}`);
      }
    }
    checkTiming(graph, id, steps, film, audience, errors);
    checkMediaUses(id, steps, film, conveyed);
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
  const delivered = new Set(cuts.flatMap(cut => [...cut.keys()]));
  checkAgreement(graph, delivered, errors);
  return delivered;
}
