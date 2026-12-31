import type { QuestionKind } from "./profile.js";
import { areaAncestors, containsDay, coversList, type Right, type RightsSnapshot } from "./scope.js";

export type QuestionScope = { kind: QuestionKind; about: string; area: string };

function ancestors(snapshot: RightsSnapshot, area: string): string[] {
  const root = snapshot.rights.find(right => right.id === "root")!;
  return areaAncestors(snapshot.areas, snapshot.areas.some(candidate => candidate.id === area) ? area : root.area);
}

export function wideEnough(right: Right, previous: Right, snapshot: RightsSnapshot): boolean {
  return right.id === "root" || previous.id !== "root"
    && snapshot.areas.some(area => area.id === previous.area)
    && areaAncestors(snapshot.areas, previous.area).includes(right.area)
    && coversList(right.questions, previous.questions)
    && coversList(right.about, previous.about);
}

export function coveringRights(question: QuestionScope, snapshot: RightsSnapshot, date: string,
  previous?: Right): Right[] {
  const chain = ancestors(snapshot, question.area);
  const byId = new Map(snapshot.rights.map(right => [right.id, right]));
  return snapshot.rights.filter(right => {
    if (!chain.includes(right.area) || !coversList(right.questions, [question.kind])
      || !coversList(right.about, [question.about]) || previous && !wideEnough(right, previous, snapshot)) return false;
    let active: Right | undefined = right;
    const visited = new Set<string>();
    while (active && !visited.has(active.id) && containsDay(active.period, date)) {
      if (!active.via) return true;
      visited.add(active.id);
      active = byId.get(active.via);
    }
    return false;
  }).sort((a, b) => chain.indexOf(a.area) - chain.indexOf(b.area) || Number(a.id === "root") - Number(b.id === "root")
    || (a.questions === "all" ? Infinity : a.questions.length) - (b.questions === "all" ? Infinity : b.questions.length)
    || (a.about === "all" ? Infinity : a.about.length) - (b.about === "all" ? Infinity : b.about.length)
    || (a.id < b.id ? -1 : 1));
}

export function listDeciders(question: QuestionScope, snapshot: RightsSnapshot, date: string, previous?: Right): string[] {
  return [...new Set(coveringRights(question, snapshot, date, previous).map(right => right.function))];
}

export function coveringRight(question: QuestionScope, snapshot: RightsSnapshot, date: string,
  functions: readonly string[], previous?: Right): Right | null {
  return coveringRights(question, snapshot, date, previous).find(right => functions.includes(right.function)) ?? null;
}
