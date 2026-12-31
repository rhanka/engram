import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { JsonValue } from "../json-value.js";
import type { FactIdentity } from "./conflict-decisions.js";
import { areasWithin, firstDay, matchesQualifiers } from "./decision-scope.js";
import { buildFactQuestion, factPartitions, readAnnotationFact, type FactContext } from "./facts.js";
import type { DecisionScope, Question } from "./questions.js";
import { areaAncestors } from "./scope.js";

type Offer = { id: string; scope: DecisionScope; values: [JsonValue, JsonValue] };

export function factWorkList(fact: FactIdentity, context: FactContext): Question[] {
  const { areas } = context.tables.snapshot;
  const { periods, qualifiers } = factPartitions(fact, context);
  const offers: Offer[] = [];
  const lastRuns = new Map<string, Offer>();
  for (const period of periods) {
    const current: Offer[] = [];
    const nextRuns = new Map<string, Offer>();
    for (const { id: area } of areasWithin(areas, context.profile.root.area)) {
      const chain = areaAncestors(areas, area);
      for (const point of qualifiers) {
        const read = readAnnotationFact({ ...fact, area, date: period.from ?? firstDay, qualifiers: point }, context, false);
        if (read.state === "none") continue;
        for (const pair of [...read.conflicts, ...read.withdrawn]) {
          if (!pair.pending) continue;
          if (current.some(offer => offer.id === pair.conflict.id && chain.includes(offer.scope.area)
            && matchesQualifiers(offer.scope.qualifiers, point)
            && (!pair.protectedBy || chain.indexOf(pair.protectedBy) >= chain.indexOf(offer.scope.area)
              || !chain.includes(pair.protectedBy)))) continue;
          const scope = { area, period, qualifiers: point };
          const key = canonicalBytes([pair.conflict.id, area, point]);
          const last = lastRuns.get(key);
          const offer = last ?? { id: pair.conflict.id, scope,
            values: [pair.conflict.sides[0].value, pair.conflict.sides[1].value] };
          if (last) last.scope.period = { ...last.scope.period, to: period.to };
          else offers.push(offer);
          current.push(offer);
          nextRuns.set(key, offer);
        }
      }
    }
    lastRuns.clear();
    for (const [key, offer] of nextRuns) lastRuns.set(key, offer);
  }
  return offers.map(offer => buildFactQuestion(fact, offer.values, offer.scope, context));
}
