import { QUESTION_SLOTS, type QuestionKind } from "./profile.js";
import { day, type Basis, type Grant, type Period, type Right, type SourceEdition } from "./scope.js";

export type Row = Record<string, unknown>;

export function cell(row: Row, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error(`Invalid annotation authority table cell ${key}`);
  }
  return String(value).trim() || null;
}

export function required(row: Row, key: string): string {
  const value = cell(row, key);
  if (value === null) throw new Error(`Missing annotation authority column ${key}`);
  return value;
}

function date(row: Row, key: string): string | null {
  const value = cell(row, key);
  if (value !== null && !day(value)) throw new Error(`Invalid date in ${key}: ${value}`);
  return value;
}

function period(row: Row): Period {
  const from = date(row, "from");
  const to = date(row, "to");
  if (from !== null && to !== null && from > to) throw new Error("Invalid annotation authority period");
  return { from, to };
}

function basis(row: Row): Basis | null {
  const file = cell(row, "basis_file");
  const quote = cell(row, "basis_quote");
  const page = cell(row, "basis_page");
  const reading = cell(row, "reading");
  if (!file && !quote && !page && !reading) return null;
  if (!file || !quote || reading !== null && reading !== "stated" && reading !== "interpreted") {
    throw new Error("Invalid annotation authority citation basis");
  }
  return { citation: { source_file: file, quote, ...(page ? { page } : {}) }, reading: reading ?? "interpreted" };
}

function list(row: Row, key: string): string[] | "all" {
  const raw = row[key];
  if (raw === "all") return raw;
  const values = Array.isArray(raw) ? raw : required(row, key).split("|");
  if (!values.length || !values.every(value => typeof value === "string" && value.trim())) {
    throw new Error(`Invalid annotation authority list ${key}`);
  }
  return [...new Set<string>(values.map(value => value.trim()))].sort();
}

export function rightRow(row: Row): Right {
  const questions = list(row, "questions");
  if (questions !== "all" && questions.some(kind => !Object.hasOwn(QUESTION_SLOTS, kind))) {
    throw new Error("Unknown annotation authority question kind");
  }
  return {
    id: required(row, "id"), function: required(row, "function"), area: required(row, "area"),
    questions: questions as QuestionKind[] | "all", about: list(row, "about"),
    period: period(row), via: cell(row, "via"), basis: basis(row),
  };
}

export function grantRow(row: Row): Grant {
  return {
    id: required(row, "id"), source: required(row, "source"), claimKind: required(row, "claimKind"),
    area: required(row, "area"), period: period(row),
    via: cell(row, "via"), replaces: cell(row, "replaces"), basis: basis(row),
  };
}

export function sourceRow(row: Row): SourceEdition {
  return {
    id: required(row, "id"), source: required(row, "source"), file: cell(row, "file"),
    doc_sha: cell(row, "doc_sha"), dated: date(row, "dated"), area: cell(row, "area"),
    replaces: cell(row, "replaces"), effective: date(row, "effective"),
  };
}
