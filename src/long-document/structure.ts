import type { Issue, Passage, Ref } from "./body.js";
import type { Volume } from "./schema.js";

interface Section {
  start: number;
  end: number;
  passage: Passage;
}

export interface RelatedVolume {
  ids: ReadonlySet<string>;
  retiredIds?: ReadonlySet<string>;
  numberLabels?: ReadonlyMap<string, ReadonlySet<string>>;
}

const includes = (outer: Section, inner: Section) => outer.start <= inner.start && outer.end >= inner.end;

export function checkPaths(volume: Volume, parts: Passage[][], issue: Issue) {
  const sections = new Map<string, Section>();
  const numberLabels = new Map<string, Set<string>>();
  let offset = 0;
  for (const passages of parts) {
    const stack: Section[] = [];
    for (const [index, passage] of passages.entries()) {
      const position = offset + index;
      const level = passage.kind === "part" ? 0 : passage.level;
      if (level !== undefined) {
        while (stack.length > 0 && (stack.at(-1)!.passage.level ?? 0) >= level) {
          stack.pop()!.end = position - 1;
        }
        const section = { start: position, end: offset + passages.length - 1, passage };
        sections.set(passage.id, section);
        stack.push(section);
      }
      const parent = passage.parent ? numberLabels.get(passage.parent) : undefined;
      const numbers = [...stack.map(({ passage }) => passage.number), ...parent ?? [], passage.number];
      numberLabels.set(passage.id, new Set(numbers.filter((number): number is string => !!number)));
    }
    offset += passages.length;
  }
  const covered = new Set<string>();
  for (const path of volume.parcours) {
    const steps = new Set<string>();
    const ranges: Section[] = [];
    for (const id of path.etapes) {
      const section = sections.get(id);
      if (!section) issue(path.id, "path.target", `Step ${id} is not a part or section title`);
      if (steps.has(id)) {
        issue(path.id, "path.duplicate", `Step ${id} is repeated`);
        continue;
      }
      steps.add(id);
      if (!section) continue;
      if (ranges.some((range) => includes(range, section) || includes(section, range))) {
        issue(path.id, "path.overlap", `Step ${id} contains or is contained by another step`);
      }
      ranges.push(section);
    }
    ranges.sort((a, b) => a.start - b.start);
    const candidates = [...sections.values()];
    let index = 0;
    let farthestEnd = -1;
    for (const section of candidates) {
      while (index < ranges.length && ranges[index].start <= section.start) {
        farthestEnd = Math.max(farthestEnd, ranges[index++].end);
      }
      if (section.end <= farthestEnd) covered.add(section.passage.id);
    }
  }
  const uncoveredSections = [...sections.values()]
    .filter(({ passage }) => passage.kind === "titre" && !covered.has(passage.id))
    .map(({ passage }) => passage.id);
  return { numberLabels, uncoveredSections };
}

const relative = /\b(?:ci[-\s]dessus|ci[-\s]dessous|(?:tableau|figure|chapitre|section|paragraphe|annexe)\s+(?:précédent[e]?|suivant[e]?)|(?:preceding|previous|next|following)\s+(?:table|figure|chapter|section|paragraph)|(?:table|figure|section)\s+(?:above|below))\b/giu;
const labels = (text: string) => text.match(/\d+(?:\.\d+)*[a-z]?/gi) ?? [];

function occurrences(text: string, phrase: string): number[] {
  const offsets: number[] = [];
  for (let from = 0; from <= text.length - phrase.length;) {
    const index = text.indexOf(phrase, from);
    if (index === -1) break;
    offsets.push(index);
    from = index + 1;
  }
  return offsets;
}

export function referenceChecker(
  volume: Volume, live: ReadonlySet<string>, numbers: ReadonlyMap<string, ReadonlySet<string>>,
  otherVolumes: ReadonlyMap<string, RelatedVolume>, issue: Issue, unresolved: Issue,
) {
  const declared = new Set(volume.autresVolumes.map(({ id }) => id));
  let count = 0;

  function check(id: string, text: string, refs: Ref[] = [], cells?: ReadonlyMap<string, string>) {
    count += refs.length;
    const ranges = new Map<string | undefined, Array<[number, number]>>();
    for (const ref of refs) {
      const context = ref.colonne === undefined ? (cells ? undefined : text) : cells?.get(ref.colonne);
      if (ref.mots !== undefined) {
        const positions = context === undefined ? [] : occurrences(context, ref.mots);
        if (positions.length !== 1) issue(id, "ref.words", "Cross-reference words must occur exactly once in the cited text or cell");
        else {
          const intervals = ranges.get(ref.colonne) ?? [];
          intervals.push([positions[0], positions[0] + ref.mots.length]);
          ranges.set(ref.colonne, intervals);
        }
      }
      if (!/^[a-z0-9-]{1,96}$/.test(ref.vers)) {
        issue(id, "ref.target", "Cross-reference target must be an object ID");
        continue;
      }
      let targetNumbers: ReadonlySet<string> | undefined;
      if (ref.volume === undefined) {
        if (!live.has(ref.vers)) issue(id, "ref.target", "Cross-reference target is missing from this folder");
        else targetNumbers = numbers.get(ref.vers) ?? new Set();
      } else if (ref.volume === volume.id) {
        if (live.has(ref.vers)) issue(id, "ref.self", "An in-folder target must omit its volume ID");
        else if (!ref.vers.startsWith(volume.prefixe)) issue(id, "ref.target", "Target must use this volume's ID prefix");
        else unresolved(id, "ref.unresolved", `Target ${ref.volume}/${ref.vers} could not be checked because it is outside this extract`);
      } else if (!declared.has(ref.volume)) {
        issue(id, "ref.volume", "Cross-reference volume is not declared");
      } else {
        const other = otherVolumes.get(ref.volume);
        if (!other) unresolved(id, "ref.unresolved", `Target ${ref.volume}/${ref.vers} could not be checked because its volume was not supplied`);
        else if (!other.ids.has(ref.vers)) issue(id, "ref.target", "Cross-reference target is missing from the supplied volume");
        else if (other.numberLabels) targetNumbers = other.numberLabels.get(ref.vers) ?? new Set();
      }
      if (ref.mots && targetNumbers) {
        const allowed = new Set([...targetNumbers].flatMap(labels));
        if (labels(ref.mots).some((label) => !allowed.has(label))) {
          issue(id, "ref.number", "Cross-reference number does not match the target or a containing section");
        }
      }
    }

    function checkRelative(words: string, column?: string) {
      for (const match of words.matchAll(relative)) {
        const start = match.index;
        const end = start + match[0].length;
        if (!ranges.get(column)?.some(([from, to]) => from <= start && end <= to)) {
          issue(id, "ref.relative", "Relative reference needs an explicit target");
        }
      }
    }
    if (cells) for (const [column, words] of cells) checkRelative(words, column);
    else checkRelative(text);
  }

  return { check, count: () => count };
}
