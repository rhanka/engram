import type { AnnotationMentionCandidate, AnnotationMentionReason, OntologyCitation, RegistryRecord } from "../types.js";
import { makeQuestion } from "./questions.js";
import { areaAncestors, containsDay, day, type Area } from "./scope.js";

type Reason = AnnotationMentionReason;
type MentionCandidate = AnnotationMentionCandidate;
type MentionContext = {
  raw: string; paragraph: string; proposed?: string; normalize: (text: string) => string;
  paragraphOffset?: number;
  recordColumns?: { title?: string; area?: string; from?: string; to?: string };
  area?: string; date?: string; areas?: readonly Area[];
  citation?: OntologyCitation; neighbours?: ReadonlyMap<string, string>;
};

function includesTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !!term && new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, "u").test(text);
}

function column(record: RegistryRecord, key?: string): string | null {
  const value = key && record.raw[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function describeCandidates(records: readonly RegistryRecord[], context: MentionContext): MentionCandidate[] {
  const { paragraph, normalize, recordColumns: columns, citation } = context;
  const normalized = normalize(context.raw);
  const passage = normalize(paragraph);
  const start = context.paragraphOffset ?? paragraph.indexOf(context.raw);
  const unambiguousSpan = start >= 0 && (context.paragraphOffset !== undefined
    || paragraph.indexOf(context.raw, start + 1) === -1);
  const suffix = unambiguousSpan ? paragraph.slice(start + context.raw.length) : "";
  const qualifier = /^\s*(?:\[([^\]\r\n]+)\]|\(([^)\r\n]+)\))/.exec(suffix);
  const quotedId = qualifier?.[1]?.trim() ?? qualifier?.[2]?.trim();
  const literalId = records.some(record => record.id === context.raw);
  const citedId = literalId ? context.raw : records.some(record => record.id === quotedId) ? quotedId : undefined;
  const titles = new Set(records.flatMap(record => {
    const title = column(record, columns?.title);
    return title && includesTerm(passage, normalize(title)) ? [normalize(title)] : [];
  }));
  return records.flatMap(record => {
    const label = !literalId && normalize(record.label) === normalized;
    const alias = !literalId && record.aliases.some(value => normalize(value) === normalized);
    const id = record.id === citedId;
    const model = record.id === context.proposed;
    if (!label && !alias && !id && !model) return [];
    const supports: Reason[] = [];
    const against: Reason[] = [];
    const add = (code: Reason["code"], applies: boolean, ref?: string) => (applies ? supports : against)
      .push({ code, ...(citation ? { citation } : {}), ...(ref ? { ref } : {}) });
    if (id) add("id", true);
    else if (citedId) add("id", false, citedId);
    if (label) add("label", true);
    if (alias) add("alias", true);
    const title = column(record, columns?.title);
    if (title && titles.size) add("title", titles.has(normalize(title)));
    const neighbour = context.neighbours?.get(record.id);
    if (neighbour) add("neighbour", true, neighbour);
    const area = column(record, columns?.area);
    if (area && context.area && context.areas) {
      const id = context.areas.find(candidate => candidate.id === area || candidate.name === area)?.id;
      if (id) add("area", areaAncestors(context.areas, context.area).includes(id));
    }
    const from = column(record, columns?.from);
    const to = column(record, columns?.to);
    const setAside = context.date && from && day(from) && context.date < from ? "starts-after-document" as const : null;
    if (!setAside && context.date && (from || to) && (!from || day(from)) && (!to || day(to))) {
      add("period", containsDay({ from, to }, context.date));
    }
    if (model) add("model", true);
    return [{ record: record.id, registry: record.registryId, partition: record.partition ?? null, supports, against, setAside }];
  }).sort((a, b) => a.record < b.record ? -1 : 1);
}

export function chooseMention(candidates: readonly MentionCandidate[], answer?: string) {
  const possible = candidates.filter(candidate => !candidate.setAside);
  const ids = candidates.filter(item => item.supports.some(reason => reason.code === "id"));
  const named = candidates.filter(item => item.supports.some(reason => reason.code === "label" || reason.code === "alias"));
  const names = named.filter(item => !item.setAside);
  const cited = ids.length === 1 ? ids[0] : undefined;
  const conflictingId = ids.length > 1 || !!cited && (cited.setAside !== null
    || named.length > 0 && !named.includes(cited));
  const chosen = answer === "none-of-these" ? undefined
    : answer?.startsWith("record/") ? possible.find(item => item.record === answer.slice(7))
    : conflictingId ? undefined : cited ?? (names.length === 1 ? names[0] : undefined);
  return {
    resolution: chosen ? "linked" as const : answer === "none-of-these" ? "unlinked" as const
      : names.length > 1 || conflictingId ? "ambiguous" as const : "unlinked" as const,
    registryRecordId: chosen?.record, candidateIds: candidates.map(candidate => candidate.record),
  };
}

export function mentionQuestion(input: { scopeRef: string; about: string; area: string; docSha: string;
  offsets: { start: number; end: number }; candidates: readonly MentionCandidate[];
  citation: OntologyCitation; paragraph: string; quote: string; proposed?: string; model?: string }) {
  const eligible = input.candidates.filter(candidate => candidate.setAside === null);
  const inputs = eligible.map(candidate => ({
    record: candidate.record, registry: candidate.registry, partition: candidate.partition,
    supports: candidate.supports.map(({ code, ref }) => ({ code, ref: ref ?? null })),
    against: candidate.against.map(({ code, ref }) => ({ code, ref: ref ?? null })),
  }));
  return makeQuestion({
    kind: "mention", scopeRef: input.scopeRef, key: [input.docSha, input.offsets.start, input.offsets.end, input.about],
    about: input.about, area: input.area, answers: [...eligible.map(candidate => `record/${candidate.record}`), "none-of-these"],
    inputs, evidence: { candidates: input.candidates, paragraph: input.paragraph, quote: input.quote,
      ...(input.proposed && eligible.some(item => item.record === input.proposed) ? {
        proposal: { code: `record/${input.proposed}`, model: input.model ?? "unreported-span-proposer" },
      } : {}) },
    citations: [input.citation],
  });
}
