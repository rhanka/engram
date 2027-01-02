import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { z } from "zod";
import { checkLargeFigures, derivedToken, indexPart } from "./body.js";
import {
  partSchema, sourcesSchema, statementSchema, valuesSchema, volumeSchema,
  type Part, type Point, type Volume,
} from "./schema.js";
import { checkPaths, referenceChecker, type RelatedVolume } from "./structure.js";
import { checkSource, traceChecker } from "./trace.js";

interface Diagnostic {
  id: string;
  code: string;
  message: string;
}

interface CheckResult {
  errors: Diagnostic[];
  uncoveredSections: string[];
  inheritedTraces: number;
  crossReferences: number;
  unresolvedReferences: Diagnostic[];
  legacyOptionsWithoutIds: number;
}

interface DocumentInput {
  volume: unknown;
  parts: readonly unknown[];
  sources: unknown;
  values?: unknown;
  originals?: ReadonlyMap<string, readonly unknown[]>;
  otherVolumes?: ReadonlyMap<string, RelatedVolume>;
}

const idPattern = /^[a-z0-9-]{1,96}$/;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined;
}

function diagnosticId(value: unknown, fallback: string): string {
  const record = asRecord(value);
  for (const field of ["id", "bloc"]) {
    if (typeof record?.[field] === "string" && record[field].trim()) return record[field];
  }
  return fallback;
}

function parse<T>(schema: z.ZodType<T>, value: unknown, id: string, errors: Diagnostic[]): T | undefined {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const error of result.error.issues) {
    let nearest = diagnosticId(value, id);
    let current = value;
    for (const field of error.path) {
      current = typeof field === "symbol" ? undefined : asRecord(current)?.[field];
      nearest = diagnosticId(current, nearest);
    }
    const code = error.code === "unrecognized_keys" && error.keys.includes("excerpt") ? "trace.excerpt" : "schema";
    errors.push({ id: nearest, code, message: `${error.path.join(".") || "record"}: ${error.message}` });
  }
}

function checkQuestionLimits(point: Point, errors: Diagnostic[]): void {
  const checkText = (field: string, text: string, maximum: number) => {
    let length = 0;
    for (const _ of text) length += 1;
    if (length > maximum) {
      errors.push({
        id: point.id,
        code: "point.text-length",
        message: `${field} has ${length} code points (maximum ${maximum})`,
      });
    }
  };

  checkText("texte", point.texte, 200);
  checkText("pourquoi", point.pourquoi, 2000);
  checkText("hypothese", point.hypothese, 2000);
  if (point.options === undefined) return;

  const count = point.options.length;
  const minimum = 2;
  const maximum = 12;
  if (count < minimum || count > maximum) {
    const limit = count < minimum ? `minimum ${minimum}` : `maximum ${maximum}`;
    errors.push({
      id: point.id,
      code: "point.option-count",
      message: `options count is ${count} (${limit})`,
    });
  }
  for (const [index, option] of point.options.entries()) {
    checkText(`options[${index}].libelle`, option.libelle, 300);
    checkText(`options[${index}].consequence`, option.consequence, 2000);
  }
}

function legacyChoices(point: Point, errors: Diagnostic[]): number {
  const fail = (code: string, message: string) => errors.push({ id: point.id, code, message });
  const legacy = point.consequences ?? [];
  const options = point.options ?? [];
  const countWithIds = legacy.filter((choice) => choice.id !== undefined).length;
  if (countWithIds !== 0 && countWithIds !== legacy.length) {
    fail("point.option-id", "Legacy choices must all have IDs when one is identified");
  }
  for (const labels of [legacy.map(({ si }) => si), options.map(({ libelle }) => libelle)]) {
    const normalized = labels.map((label) => label.trim().replace(/\s+/gu, " ").toLowerCase());
    if (new Set(normalized).size !== labels.length) fail("point.option-label", "Choice labels must be distinct within the question");
  }
  const current = point.options === undefined ? legacy : options;
  if (point.recommandee !== undefined && !current.some(({ id }) => id === point.recommandee)) {
    fail("point.recommendation", "Recommended choice must belong to this question");
  }
  return countWithIds === 0 ? legacy.length : 0;
}

const emptyResult = (errors: Diagnostic[] = []): CheckResult => ({
  errors, uncoveredSections: [], inheritedTraces: 0, crossReferences: 0, unresolvedReferences: [], legacyOptionsWithoutIds: 0,
});

function questionIds(point: Point): string[] {
  return [
    point.id,
    ...(point.options ?? []).map(({ id }) => id),
    ...(point.consequences ?? []).flatMap(({ id }) => id === undefined ? [] : [id]),
  ];
}

function addQuestionNumbers(parts: readonly Part[], numbers: Map<string, Set<string>>): void {
  for (const part of parts) {
    for (const point of part.points) {
      const anchorNumbers = numbers.get(point.bloc);
      if (anchorNumbers) for (const id of questionIds(point)) numbers.set(id, anchorNumbers);
    }
  }
}

export function checkDocument(input: DocumentInput): CheckResult {
  const result = emptyResult();
  const { errors } = result;
  const issue = (id: string, code: string, message: string) => errors.push({ id, code, message });
  const volume = parse(volumeSchema, input.volume, "volume.json", errors);
  if (!volume) return result;

  const parts = new Map<string, Part>();
  for (const [index, raw] of input.parts.entries()) {
    const manifestId = volume.parties[index]?.id ?? volume.id;
    const part = parse(partSchema, raw, manifestId, errors);
    if (!part) continue;
    if (parts.has(part.id)) issue(part.id, "id.duplicate", "Part ID is repeated");
    parts.set(part.id, part);
  }
  const ordered: Part[] = [];
  const manifestIds = new Set<string>();
  for (const { id } of volume.parties) {
    if (manifestIds.has(id)) issue(id, "id.duplicate", "Part occurs twice in the manifest");
    else {
      const part = parts.get(id);
      if (part) ordered.push(part);
      else issue(id, "volume.part", "Manifest part is missing or its ID does not match");
    }
    manifestIds.add(id);
  }
  for (const id of parts.keys()) {
    if (!manifestIds.has(id)) issue(id, "volume.part", "Loaded part has an ID absent from the manifest");
  }

  const sourceFile = parse(sourcesSchema, input.sources, volume.id, errors);
  const sources = new Map(sourceFile?.sources.map((source) => [source.id, source]));
  if (sourceFile && sources.size !== sourceFile.sources.length) issue(volume.id, "source.duplicate", "Source IDs are repeated");
  for (const source of sourceFile?.sources ?? []) {
    if (source.genre !== "public") continue;
    for (const field of ["url", "lu_le"] as const) {
      if (source[field] === undefined) issue(source.id, "source.public-metadata", `Public source requires ${field}`);
    }
  }
  if (volume.original && !sources.has(volume.original)) issue(volume.id, "volume.original", "Original source is not declared");
  const values = parse(valuesSchema, input.values ?? { valeurs: [] }, volume.id, errors);
  const valueIds = new Set<string>();
  for (const value of values?.valeurs ?? []) {
    if (valueIds.has(value.id)) issue(value.id, "value.duplicate", "Value ID is repeated");
    valueIds.add(value.id);
    for (const source of value.sources) {
      if (!sources.has(source)) issue(value.id, "source.unknown", "Value cites an undeclared source");
    }
  }
  const originals = new Map([...input.originals ?? []].map(([file, rows]) => [
    file, rows.flatMap((row) => {
      const statement = parse(statementSchema, row, volume.id, errors);
      return statement ? [statement] : [];
    }),
  ]));
  const provenance = traceChecker({
    reader: volume.diffusion, sources, originals, fullTrace: volume.original !== undefined,
    values: valueIds,
  }, issue);

  const registry = new Set<string>();
  function register(id: string, retired = false) {
    if (!idPattern.test(id) || !id.startsWith(volume!.prefixe) || id.length <= volume!.prefixe.length) {
      issue(id, "id.form", "ID must use the volume prefix and a lowercase ASCII key of at most 96 characters total");
    }
    const folded = id.toLowerCase();
    if (registry.has(folded)) {
      if (retired) issue(id, "id.retired", "Retired ID is repeated or is still in use");
      else issue(id, "id.duplicate", "ID is already in use");
    }
    registry.add(folded);
  }
  register(volume.id);
  const title = derivedToken(volume.titre).replaceAll("-", "");
  if (title === derivedToken(volume.id).replaceAll("-", "")
    || title === derivedToken(volume.id.slice(volume.prefixe.length)).replaceAll("-", "")) {
    issue(volume.id, "volume.title-id", "Volume ID appears derived from its title");
  }
  for (const path of volume.parcours) register(path.id);

  const passagesByPart = ordered.map((part) => indexPart(part, issue));
  for (const passages of passagesByPart) for (const passage of passages) register(passage.id);
  for (const part of ordered) {
    for (const point of part.points) for (const id of questionIds(point)) register(id);
  }
  const live = new Set(registry);
  live.delete(volume.id);
  for (const part of ordered) {
    for (const trace of part.trace) {
      if (trace.etat === "retiré") register(trace.bloc, true);
    }
  }
  const declared = new Set<string>();
  for (const { id } of volume.autresVolumes) {
    const folded = id.toLowerCase();
    if (!idPattern.test(id)) issue(id, "id.form", "Volume ID must use lowercase ASCII letters, digits and hyphens");
    if (folded === volume.id.toLowerCase() || declared.has(folded)) {
      issue(id, "volume.other", "Other volume ID is repeated or is this volume");
    } else if (registry.has(folded)) {
      issue(id, "id.duplicate", "Other volume ID is already in use");
    }
    declared.add(folded);
    registry.add(folded);
  }
  for (const [id, { ids, retiredIds }] of input.otherVolumes ?? []) {
    if (!declared.has(id.toLowerCase())) continue;
    for (const object of [...ids, ...(retiredIds ?? [])]) {
      if (registry.has(object.toLowerCase())) issue(object, "id.duplicate", "ID also occurs in a supplied volume");
      registry.add(object.toLowerCase());
    }
  }

  const paths = checkPaths(volume, passagesByPart, issue);
  addQuestionNumbers(ordered, paths.numberLabels);
  result.uncoveredSections = paths.uncoveredSections;
  const refs = referenceChecker(volume, live, paths.numberLabels, input.otherVolumes ?? new Map(), issue,
    (id, code, message) => result.unresolvedReferences.push({ id, code, message }));
  for (const [index, part] of ordered.entries()) {
    const passages = passagesByPart[index];
    const byId = new Map(passages.map((passage) => [passage.id, passage]));
    for (const passage of passages) refs.check(passage.id, passage.text, passage.references, passage.cells);
    const { traces, inherited } = provenance.partTrace(part, passages);
    result.inheritedTraces += inherited;
    checkLargeFigures(part.corps, traces, issue);
    for (const point of part.points) {
      checkQuestionLimits(point, errors);
      const anchor = byId.get(point.bloc);
      if (!anchor) issue(point.id, "point.place", "Question must name a passage in its part");
      if (point.portee.colonne && !anchor?.cells?.has(point.portee.colonne)) {
        issue(point.id, "point.place", "Question column must belong to its anchored row");
      }
      for (const id of point.portee.blocs) {
        if (!live.has(id)) issue(point.id, "point.scope", "Question scope names an unknown passage");
      }
      if (point.etat === "repondu" && !point.reponse) issue(point.id, "point.answer", "Answered question needs a dated reply");
      if (point.reponse?.source) checkSource(point.id, point.reponse.source, point.diffusion ?? volume.diffusion, sources, issue);
      result.legacyOptionsWithoutIds += legacyChoices(point, errors);
      refs.check(point.id, point.texte, point.renvois);
    }
  }
  provenance.finish();
  result.crossReferences = refs.count();
  return result;
}

function readJson(path: string, id: string, kind: string, errors: Diagnostic[]): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    errors.push({ id, code: `file.${kind}`, message: `Could not read ${kind} as JSON` });
    return undefined;
  }
}

function readParts(volume: Volume, folder: string, errors: Diagnostic[]): unknown[] {
  return volume.parties.flatMap(({ id, fichier }) => {
    const raw = readJson(resolve(folder, fichier), id, "part", errors);
    if (raw === undefined) return [];
    if (asRecord(raw)?.id !== id) errors.push({ id, code: "volume.part", message: "Part file ID differs from its manifest entry" });
    return [raw];
  });
}

export function checkVolumeFile(file: string, otherFiles: readonly string[] = []): CheckResult {
  const errors: Diagnostic[] = [];
  const folder = dirname(resolve(file));
  const rawVolume = readJson(file, "volume.json", "volume", errors);
  if (rawVolume === undefined) return emptyResult(errors);
  const volume = parse(volumeSchema, rawVolume, "volume.json", errors);
  if (!volume) return emptyResult(errors);
  const parts = readParts(volume, folder, errors);
  const sources = readJson(resolve(folder, "sources.json"), volume.id, "sources", errors);
  const valueFile = resolve(folder, "valeurs.json");
  const values = existsSync(valueFile) ? readJson(valueFile, volume.id, "values", errors) : undefined;

  const originals = new Map<string, unknown[]>();
  const parsedSources = sourcesSchema.safeParse(sources);
  for (const source of parsedSources.success ? parsedSources.data.sources : []) {
    if (!source.enonces) continue;
    try {
      const lines = readFileSync(resolve(folder, source.enonces), "utf8").split(/\r?\n/);
      originals.set(source.fichier ?? source.id, lines.filter((line) => line.trim()).map((line) => JSON.parse(line)));
    } catch {
      errors.push({ id: source.id, code: "file.statements", message: "Could not read original statements as JSON Lines" });
    }
  }

  const mainLoadFailed = errors.some(({ code }) => code.startsWith("file."));
  const otherVolumes = new Map<string, RelatedVolume>();
  for (const path of otherFiles) {
    const rawOther = readJson(path, volume.id, "other-volume", errors);
    if (rawOther === undefined) continue;
    const other = parse(volumeSchema, rawOther, volume.id, errors);
    if (!other) continue;
    if (!volume.autresVolumes.some(({ id }) => id === other.id)) {
      errors.push({ id: other.id, code: "volume.other", message: "Supplied volume is not declared by this volume" });
      continue;
    }
    if (otherVolumes.has(other.id)) {
      errors.push({ id: other.id, code: "volume.other", message: "Supplied volume appears more than once" });
      continue;
    }
    const rawParts = readParts(other, dirname(resolve(path)), errors);
    if (rawParts.length !== other.parties.length) continue;
    const otherParts = rawParts.flatMap((raw) => {
      const part = parse(partSchema, raw, other.id, errors);
      return part ? [part] : [];
    });
    const passages = otherParts.map((part) => indexPart(part, () => {}));
    const { numberLabels } = checkPaths(other, passages, () => {});
    const ids = new Set(passages.flatMap((part) => part.map(({ id }) => id)));
    for (const path of other.parcours) ids.add(path.id);
    const retiredIds = new Set<string>();
    const firstPart = other.parties[0];
    const volumeNumber = volume.autresVolumes.find(({ id }) => id === other.id)?.numero;
    if (firstPart && volumeNumber != null) numberLabels.get(firstPart.id)?.add(String(volumeNumber));
    addQuestionNumbers(otherParts, numberLabels);
    for (const part of otherParts) {
      for (const point of part.points) for (const id of questionIds(point)) ids.add(id);
      for (const trace of part.trace) if (trace.etat === "retiré") retiredIds.add(trace.bloc);
    }
    otherVolumes.set(other.id, { ids, numberLabels, retiredIds });
  }

  if (mainLoadFailed) return emptyResult(errors);
  const result = checkDocument({ volume, parts, sources, values, originals, otherVolumes });
  result.errors.unshift(...errors);
  return result;
}
