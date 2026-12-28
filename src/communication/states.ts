import { canonDecimal, compareDecimal } from "../decimal.js";
import { isRecord } from "../profile-validate.js";
import { fields, isPhysical, nonblank, strings, visibleParts } from "./attributes.js";
import type { CommunicationGraph } from "./validate.js";

export function checkStates(
  graph: CommunicationGraph, step: string, positions: string[], conveyed: Map<string, Set<string>>, errors: string[],
) {
  const { attrs, out, targets } = graph;
  const { duration, states } = attrs(step);
  const fail = (message: string) => errors.push(`${step}: comm-state-sequence ${message}`);
  let time = 0;
  const positionsInStep = positions.map(id => {
    const start = time, length = attrs(id).duration;
    time += typeof length === "number" ? length : 0;
    const uses = out(id, "shows").filter(use => isPhysical(attrs(use.target).kind));
    return { id, start, end: time, uses };
  });
  const bindings = new Map<string, Map<string, string[]>>();
  for (const { uses } of positionsInStep) for (const { target } of uses) {
    if (bindings.has(target)) continue;
    bindings.set(target, new Map(out(target, "illustrates").map(edge => [edge.target, strings(fields(edge).parts)])));
  }
  const allowed = new Map<string, { measure: string; value: string; unit: string }>();
  for (const id of targets(step, "conveys")) {
    const claim = attrs(id), quantity = claim.quantity;
    if (![...bindings.values()].some(parts => parts.get(id)?.length) || !isRecord(quantity) ||
        !nonblank(quantity.value) || !nonblank(quantity.unit)) continue;
    const value = canonDecimal(quantity.value, true);
    if (value === null) continue;
    allowed.set(id, { measure: JSON.stringify([claim.subjectKey, claim.predicate]), value, unit: quantity.unit });
  }
  const measures = new Set([...allowed.values()].map(claim => claim.measure));
  if (!measures.size) {
    if (states !== undefined) fail("states require depicted quantities");
    return;
  }
  if (!Array.isArray(states) || !states.length) {
    fail("requires states for the depicted quantities");
    return;
  }

  let previousOffset = 0;
  let previous = new Map<string, string>();
  for (const [index, snapshot] of states.entries()) {
    if (!isRecord(snapshot)) continue;
    const { atMs, transition } = snapshot;
    const path = `states[${index}]`;
    const validOffset = typeof atMs === "number" && Number.isSafeInteger(atMs) &&
      typeof duration === "number" && atMs <= duration && (index === 0 ? atMs === 0 : atMs > previousOffset);
    if (!validOffset) fail(`${path}.atMs must start at zero and increase within the step duration`);
    if (index === 0 ? transition !== undefined : transition !== "cut" && transition !== "interpolate") {
      fail(`${path}.transition is forbidden initially and required on each destination`);
    }
    const current = new Map<string, string>();
    for (const id of strings(snapshot.claimIds)) {
      const claim = allowed.get(id);
      if (!claim) {
        fail(`${path}.claimIds includes ${id} without a conveyed physical quantity binding`);
        continue;
      }
      if (current.has(claim.measure)) fail(`${path}.claimIds repeats the measure of ${id}`);
      current.set(claim.measure, id);
      for (const position of positionsInStep) {
        const present = conveyed.get(position.id);
        if (!present?.has(id) || targets(id, "groundedIn").some(proof => !present.has(proof)) ||
            !position.uses.some(use => bindings.get(use.target)?.get(id)?.length)) {
          fail(`${path}.claimIds requires ${id}, its evidence and a bound object at ${position.id}`);
        }
      }
      const previousId = previous.get(claim.measure);
      if (previousId === undefined) continue;
      const from = allowed.get(previousId)!;
      if (claim.unit !== from.unit) fail(`${path}.claimIds changes the unit of ${id}`);
      if (compareDecimal(claim.value, from.value) === 0) continue;
      for (const [object, claims] of bindings) {
        const start = claims.get(previousId) ?? [], end = claims.get(id) ?? [];
        if (start.length !== end.length || start.some(part => !end.includes(part))) {
          fail(`${path}.claimIds changes bound parts between ${previousId} and ${id} on ${object}`);
        }
      }
      if (transition !== "interpolate" || !validOffset) continue;
      for (const position of positionsInStep) {
        if (position.start >= atMs || position.end <= previousOffset) continue;
        for (const use of position.uses) {
          const pin = fields(use), visible = visibleParts(attrs(use.target), pin);
          if (pin.intent !== "animated" && bindings.get(use.target)?.get(id)?.some(part => visible.includes(part))) {
            fail(`${path}.transition requires animated intent for ${id} at ${position.id} shows ${use.target}`);
          }
        }
      }
    }
    if (current.size !== measures.size) fail(`${path}.claimIds must cover every depicted measure`);
    if (typeof atMs === "number") previousOffset = atMs;
    previous = current;
  }
}
