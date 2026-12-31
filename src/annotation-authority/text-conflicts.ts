import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { evaluateReality, type Evidence } from "../status-confidence/reality-rules.js";
import { CANONICAL } from "../status-confidence/vocabulary.js";
import type { OntologyCitation } from "../types.js";
import { compareIds } from "./positions.js";
import { BOTH_HOLD_REASONS } from "./profile.js";
import { makeQuestion, type Question } from "./questions.js";

export type TextConflictScope = { scopeRef: string; area: string; about: string; subject: string };

export function textConflictQuestion(scope: TextConflictScope,
  citations: readonly [OntologyCitation, OntologyCitation]): Question {
  if (citations.some(citation => !citation.source_file?.trim() || !citation.quote?.trim())) {
    throw new Error("Each conflicting passage requires its file and a quoted text");
  }
  const sides = citations.map(citation => ({ id: digestOfPreimage(citation), citation })).sort(compareIds);
  if (sides[0]!.id === sides[1]!.id) throw new Error("Supply two distinct passages");
  return makeQuestion({
    ...scope, kind: "conflict", key: [scope.subject, scope.about, ...sides.map(side => side.id)],
    scope: { area: scope.area, period: { from: null, to: null }, qualifiers: {} },
    inputs: sides, answers: [...sides.map(side => `prevails/${side.id}`),
      ...BOTH_HOLD_REASONS.map(reason => `both-hold/${reason}`), "none-holds"],
    evidence: { subject: scope.subject, passages: sides }, citations: sides.map(side => side.citation),
  });
}

export function realityArbitrationQuestions(scope: TextConflictScope,
  candidate: Parameters<typeof evaluateReality>[0], evidence: readonly (Evidence & { citation: OntologyCitation })[],
  assertedCitation?: OntologyCitation) {
  const result = evaluateReality(candidate, evidence);
  const questions: Question[] = [];
  if (result.ok && result.value.arbitration) {
    const sides = evidence.filter(item => {
      const basis = CANONICAL.reality.basis[item.supports][0];
      const alone = evaluateReality({ ...candidate, value: { axis: "reality", value: item.supports, basis } }, [item]);
      return alone.ok && alone.value.value.value === item.supports && item.supports !== "unknown";
    });
    for (const [index, left] of sides.entries()) {
      if (assertedCitation && left.supports !== candidate.value.value
        && digestOfPreimage(assertedCitation) !== digestOfPreimage(left.citation)) {
        questions.push(textConflictQuestion(scope, [assertedCitation, left.citation]));
      }
      for (const right of sides.slice(index + 1)) {
        if (left.supports !== right.supports && digestOfPreimage(left.citation) !== digestOfPreimage(right.citation)) {
          questions.push(textConflictQuestion(scope, [left.citation, right.citation]));
        }
      }
    }
  }
  return { result, questions };
}
