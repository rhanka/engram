import { figureLabel, type Issue, type Passage } from "./body.js";
import type { Part, Reader, Source, Statement, Trace } from "./schema.js";

const readership: Record<Reader, number> = { public: 0, partenaire: 1, interne: 2 };

export function checkSource(
  id: string, sourceId: string, reader: Reader, sources: ReadonlyMap<string, Source>, issue: Issue,
): void {
  const source = sources.get(sourceId);
  if (!source) issue(id, "source.unknown", "Source is not declared");
  else if (readership[reader] < readership[source.diffusion]) {
    issue(id, "reader.source", "Source is restricted to a narrower readership");
  }
}

interface ProvenanceData {
  reader: Reader;
  sources: ReadonlyMap<string, Source>;
  values: ReadonlySet<string>;
  originals: ReadonlyMap<string, readonly Statement[]>;
  fullTrace: boolean;
}

interface Original {
  statement: Statement;
  covered: Array<[number, number]>;
}

function comparable(text: string, partNumber?: string | null): string {
  if (partNumber && text.startsWith(partNumber + ".")) text = partNumber + text.slice(partNumber.length + 1);
  return text.replace(/[\s|]/gu, "");
}

function quotationText(passage: Passage, citations: NonNullable<Trace["origine"]>): string {
  const text = citations.map(({ quote }) => quote).join(" ");
  if (passage.kind !== "figure" || !passage.number) return text;
  const caption = text.match(figureLabel);
  return caption?.[1] === passage.number ? text.slice(caption[0].length) : text;
}

const nonContent = /^(?:traits? (?:de |du )?(?:figure|dessin)|en[- ]tête de page|pied de page|table des matières)$/iu;

export function traceChecker(data: ProvenanceData, issue: Issue) {
  const originals = new Map([...data.originals].map(([file, records]) => [
    file, records.map((statement): Original => ({ statement, covered: [] })),
  ]));
  const byParagraph = new Map([...originals].map(([file, originals]) => [
    file, new Map(originals.map((entry) => [entry.statement.id, entry])),
  ]));
  const sourceFiles = new Map<string, Source>();
  for (const source of data.sources.values()) {
    sourceFiles.set(source.id, source);
    if (source.fichier) sourceFiles.set(source.fichier, source);
  }

  function checkCitation(trace: Trace, citation: NonNullable<Trace["origine"]>[number]): void {
    const source = sourceFiles.get(citation.source_file);
    if (source) checkSource(trace.bloc, source.id, trace.diffusion ?? data.reader, data.sources, issue);
    else if (data.fullTrace && !originals.has(citation.source_file)) {
      issue(trace.bloc, "source.unknown", "Citation source file is not declared");
    }
    const { page, section, paragraph_id, quote, quoteSpan } = citation;
    if (page == null && section == null) {
      issue(trace.bloc, "trace.locator", "Citation must identify a page or section");
    }
    if (quoteSpan && quoteSpan[1] <= quoteSpan[0]) issue(trace.bloc, "trace.quote", "Quote span is empty or reversed");
    const fileName = source?.fichier ?? source?.id ?? citation.source_file;
    const file = originals.get(fileName);
    if (!file) return;
    const selected = paragraph_id
      ? byParagraph.get(fileName)?.get(paragraph_id)
      : undefined;
    const atLocation = (entry: Original) => (page == null || String(entry.statement.page) === String(page))
      && (section == null || entry.statement.section === section);
    const quoteMatches = (entry: Original) => {
      const text = entry.statement.mots;
      const [start, end] = quoteSpan ?? [0, text.length];
      return end <= text.length && text.slice(start, end) === quote;
    };
    const located = paragraph_id ? (selected && atLocation(selected) ? [selected] : []) : file.filter(atLocation);
    if (located.length === 0) {
      issue(trace.bloc, "trace.locator", "Original statement is absent at the cited locator");
      return;
    }
    const matches = located.filter(quoteMatches);
    if (matches.length !== 1) {
      issue(trace.bloc, "trace.quote", "Quote does not identify one exact passage at its locator");
      return;
    }
    matches[0].covered.push(quoteSpan ?? [0, matches[0].statement.mots.length]);
  }

  function partTrace(part: Part, passages: Passage[]): { traces: Map<string, Trace>; inherited: number } {
    const traces = new Map<string, Trace>();
    const body = new Map(passages.map((passage) => [passage.id, passage]));
    let inherited = 0;
    for (const trace of part.trace) {
      const retired = trace.etat === "retiré";
      const passage = retired ? undefined : body.get(trace.bloc);
      if (!retired) {
        if (traces.has(trace.bloc)) issue(trace.bloc, "trace.duplicate", "Passage has multiple trace entries");
        traces.set(trace.bloc, trace);
        if (!passage) issue(trace.bloc, "trace.target", "Trace does not name a passage of this part");
      }
      if (trace.etat !== "gardé" && !trace.raison?.trim()) issue(trace.bloc, "trace.reason", "Trace state requires a reason");
      const citations = trace.origine ?? [];
      if (trace.etat === "ajouté" && trace.origine !== undefined) {
        issue(trace.bloc, "trace.added-origin", "Added passages cannot cite an original passage");
      }
      const needsOrigin = trace.etat !== "ajouté" && !(retired && trace.dernierTexte?.trim())
        && passage?.kind !== "liste" && passage?.kind !== "link";
      if (needsOrigin && citations.length === 0) issue(trace.bloc, "trace.origin", "Trace state requires an original quotation");
      for (const citation of citations) checkCitation(trace, citation);
      for (const source of trace.sources ?? []) checkSource(trace.bloc, source, trace.diffusion ?? data.reader, data.sources, issue);
      for (const value of trace.valeurs ?? []) {
        if (!data.values.has(value)) issue(trace.bloc, "trace.value", "Value is not declared");
      }
      if (trace.etat === "retiré" && trace.apres && !body.has(trace.apres)) {
        issue(trace.bloc, "trace.after", "Removed passage names an unknown preceding passage");
      }
      if (trace.etat !== "retiré" && (trace.apres !== undefined || trace.dernierTexte !== undefined)) {
        issue(trace.bloc, "trace.removed-fields", "Only removed passages can carry apres or dernierTexte");
      }
      if (!passage || citations.length === 0 || passage.kind === "liste" || passage.kind === "link") continue;
      const number = passage.kind === "part" ? passage.number : undefined;
      const same = comparable(passage.traceText ?? passage.text, number) === comparable(quotationText(passage, citations), number);
      if (trace.etat === "gardé" && !same) issue(trace.bloc, "trace.kept", "Kept text differs from its original quotation");
      if (trace.etat === "adapté" && same && passage.kind !== "figure") {
        issue(trace.bloc, "trace.adapted", "Adapted text is identical to its original quotation");
      }
    }
    for (const passage of passages) {
      if (traces.has(passage.id)) continue;
      const parent = passage.parent ? traces.get(passage.parent) : undefined;
      if (passage.inherits && parent && (parent.etat !== "gardé" || passage.kind === "link")) inherited++;
      else if (data.fullTrace || (passage.inherits && parent?.etat === "gardé")) {
        issue(passage.id, "trace.missing", "Passage has no trace entry");
      }
    }
    return { traces, inherited };
  }

  function finish(): void {
    for (const file of originals.values()) {
      for (const { statement, covered } of file) {
        if (nonContent.test(statement.genre)) continue;
        let end = 0;
        for (const [start, stop] of covered.sort(([a], [b]) => a - b)) {
          if (start > end) break;
          end = Math.max(end, stop);
        }
        if (end < statement.mots.length) issue(statement.id, "trace.coverage", "Original statement is not covered completely");
      }
    }
  }
  return { partTrace, finish };
}
