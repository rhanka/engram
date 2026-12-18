import { check, compact, text } from "./check.js";

// Input is the result of Engram buildAnswerView, never the raw retrieval index.
export async function answerView(question, view, proof, citations) {
  if (!view) return { question, outcome: "unavailable", answer: null, topId: null, ranked: [], details: [] };
  check(text(proof.graphSignature) && text(proof.groundingSignature));
  check(Array.isArray(view.entities));
  check(view.top?.nodeId === view.entities[0]?.nodeId);
  check(view.graphSignature === proof.graphSignature && view.groundingSignature === proof.groundingSignature);
  const ranked = await Promise.all(view.entities.map(async (hit, index) => {
    const { nodeId, label, rank, score, quote, type, description, community } = hit;
    check(rank === index + 1 && Number.isFinite(score));
    const thread = await citations(nodeId);
    check(thread);
    const matches = thread.items.filter(c => c.quote === quote);
    const metrics = ["specificity", "ppr"].filter(k => Number.isFinite(hit[k])).map(label => ({ label, value: hit[label] }));
    return compact({ entityId: nodeId, label, rank, score, type, description, communityId: community?.toString(),
      metrics, evidenceIds: matches.length === 1 ? [matches[0].id] : [] });
  }));
  return { question, outcome: view.refused ? "refused" : ranked.length ? "results" : "empty",
    answer: view.mode === "offline" ? null : view.answer, topId: view.top?.nodeId ?? null,
    ranked: ranked.map((row, i) => ({ ...row, quote: view.entities[i].quote ?? null })),
    details: [...view.seeds.map(s => ({ label: "Seed", value: s.label })),
      ...view.communities.map(c => ({ label: "Community", value: c.label }))] };
}
