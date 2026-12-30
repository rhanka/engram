import type { Answer } from "./decisions.js";
import type { readAnnotationFact } from "./facts.js";
import type { Question } from "./questions.js";

const context = Object.freeze({
  dcterms: "http://purl.org/dc/terms/",
  prov: "http://www.w3.org/ns/prov#",
  owl: "http://www.w3.org/2002/07/owl#",
  "@vocab": "urn:engram:annotation-authority:",
});
const urn = (type: string, value: string) => `urn:engram:${type}:${encodeURIComponent(value)}`;
const coverage = (area: string) => ({ "@id": urn("area", area), "@type": "dcterms:Jurisdiction" });

export function exportAuthorityQuestion(question: Question, answer: Answer) {
  const identity = question.kind === "identity" ? question.evidence as { records?: Array<{ id: string }> } | null : null;
  const a = identity?.records?.[0]?.id;
  const b = identity?.records?.[1]?.id;
  const identityLink = a && b && answer.state === "decided" && ["same", "distinct"].includes(answer.code) ? {
    "@id": urn("record", a), [answer.code === "same" ? "owl:sameAs" : "owl:differentFrom"]: { "@id": urn("record", b) },
  } : null;
  return {
    "@context": context,
    "@id": urn("question", question.stream.subjectRef), "@type": "Question",
    kind: question.kind, about: question.about, "dcterms:coverage": coverage(question.area),
    subjectVersion: question.subjectVersion, answers: [...question.answers], citations: question.citations,
    outcome: answer.state === "decided" ? answer : {
      ...answer, "prov:hadRole": answer.deciders.map(id => ({ "@id": urn("function", id), "@type": "prov:Role" })),
    },
    ...(question.scope ? { scope: question.scope } : {}),
    ...(identityLink ? { identity: identityLink } : {}),
  };
}

export function exportAuthorityFact(result: ReturnType<typeof readAnnotationFact>) {
  const questions = [...result.conflicts, ...result.withdrawn].map(({ question, answer, gone }) => {
    const { "@context": _context, ...node } = exportAuthorityQuestion(question, answer);
    return gone.length ? { ...node, gone } : node;
  });
  const sourceRanks = Object.entries(result.ranks).map(([source, result]) => ({
    source, rank: result.rank, grants: result.grants.map(grant => ({
      "@id": urn("grant", grant.id), "@type": "Grant", "dcterms:coverage": coverage(grant.area),
      "dcterms:valid": grant.period, ...(grant.basis ? { basis: grant.basis } : {}),
      ...(grant.replaces ? { "dcterms:replaces": { "@id": urn("grant", grant.replaces) } } : {}),
      ...(grant.via ? { "prov:qualifiedDelegation": {
        "@type": "prov:Delegation", "prov:agent": { "@id": urn("grant", grant.via) },
      } } : {}),
    })),
  }));
  return {
    "@context": context, "@type": "Fact", subject: result.subject, claimKind: result.kind,
    state: result.state, value: result.values, "dcterms:coverage": coverage(result.area),
    "dcterms:valid": result.date,
    positions: result.positions.map(position => ({
      "@id": urn("position", position.id), "@type": "Position", value: position.value,
      "dcterms:coverage": coverage(position.area), "dcterms:valid": position.period,
      citations: position.claims.flatMap(claim => claim.citations),
    })),
    questions,
    ...(sourceRanks.length ? { sourceRanks } : {}),
  };
}
