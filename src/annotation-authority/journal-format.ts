import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { parseEntry } from "../annotation-trust/parse.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry, StreamRef } from "../annotation-trust/types.js";
import type { AuthorityFrame } from "./decisions.js";
import { streamKey, type Question } from "./questions.js";
import { validDecisionScope } from "./decision-scope.js";

export type AuthorityRecord =
  | { kind: "work-list"; questions: readonly Question[] }
  | { kind: "question"; question: Question; deciders: readonly string[]; date: string }
  | { kind: "claim-review"; entry: Entry }
  | { kind: "note"; target: StreamRef; entry: Entry }
  | { kind: "act"; frame: AuthorityFrame };
export type Transaction = {
  revision: number; prior: string | null; requestId: string; commandDigest: string;
  records: readonly AuthorityRecord[]; digest: string;
};
const format = "engram.annotation-authority-journal/v1";
type Manifest = { format: typeof format; revision: number; head: string | null };

function corrupt(line: number): never {
  throw new Error(`Invalid annotation authority journal at line ${line}`);
}

function objectLine(lines: string[], index: number): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(lines[index] ?? "");
    if (value && typeof value === "object" && !Array.isArray(value) && canonicalBytes(value) === lines[index]) {
      return value as Record<string, unknown>;
    }
  } catch {
    // The caller receives the line number for invalid JSON or canonical encoding.
  }
  return corrupt(index + 1);
}

export function readTransactions(content: string): Transaction[] {
  if (!content.endsWith("\n")) return corrupt(content.split("\n").length);
  const lines = content.slice(0, -1).split("\n");
  const manifest = objectLine(lines, 0) as unknown as Manifest;
  if (manifest.format !== format || !Number.isSafeInteger(manifest.revision) || manifest.revision < 0) return corrupt(1);
  const transactions: Transaction[] = [];
  const requestIds = new Set<string>();
  const actStreams = new Map<string, { entries: Entry[]; line: number }>();
  for (let index = 1; index < lines.length; index++) {
    const { digest, ...body } = objectLine(lines, index);
    const previous = transactions.at(-1);
    if (body.revision !== index || body.prior !== (previous?.digest ?? null)
      || typeof body.requestId !== "string" || requestIds.has(body.requestId) || typeof body.commandDigest !== "string"
      || !Array.isArray(body.records) || !body.records.length || digest !== digestOfPreimage(body)) return corrupt(index + 1);
    for (const record of body.records) {
      if (!record || record.kind === "question" && (!record.question?.stream || !Array.isArray(record.deciders))
        || record.kind === "act" && (!record.frame?.entry || !Array.isArray(record.frame.functions)
          || !record.frame.functions.every((value: unknown) => typeof value === "string"))
        || record.kind !== "question" && record.kind !== "act" && record.kind !== "claim-review"
          && record.kind !== "note" && record.kind !== "work-list") return corrupt(index + 1);
      if (record.kind === "work-list" && (!Array.isArray(record.questions) || record.questions.some((question: Question) =>
        question?.kind !== "conflict" || !question.stream || !validDecisionScope(question.scope, question.area)))) return corrupt(index + 1);
      const question = record.kind === "question" ? record.question : record.kind === "act" ? record.frame.question : undefined;
      if (question?.kind === "conflict" && !validDecisionScope(question.scope, question.area)) return corrupt(index + 1);
      if (record.kind === "act") {
        try {
          const entry = parseEntry(record.frame.entry, { live: false });
          const key = streamKey(entry.stream);
          const history = actStreams.get(key) ?? { entries: [], line: index + 1 };
          history.entries.push(entry);
          history.line = index + 1;
          actStreams.set(key, history);
        } catch {
          return corrupt(index + 1);
        }
      }
      if (record.kind === "claim-review" || record.kind === "note") {
        try {
          if (record.kind === "note") checkNote(record);
          else parseClaimReview(record.entry);
        } catch {
          return corrupt(index + 1);
        }
      }
    }
    requestIds.add(body.requestId);
    transactions.push({ ...body, digest } as unknown as Transaction);
  }
  for (const { entries, line } of actStreams.values()) {
    const first = entries[0]!;
    try {
      reduceEntries(entries, { stream: first.stream, subjectVersion: first.subjectVersion ?? "", vocabulary: null });
    } catch {
      return corrupt(line);
    }
  }
  if (transactions.length !== manifest.revision) return corrupt(Math.min(transactions.length, manifest.revision) + 2);
  if ((transactions.at(-1)?.digest ?? null) !== manifest.head) return corrupt(1);
  return transactions;
}

export function checkNote(record: Extract<AuthorityRecord, { kind: "note" }>): void {
  const entry = parseEntry(record.entry);
  const { target } = record;
  if (entry.actor.kind !== "human" || entry.action.kind !== "assert" || entry.action.value.kind !== "note"
    || !entry.action.value.text.trim() || entry.revision !== 1 || entry.replacesHuman !== null
    || entry.stream.slot !== `note/${entry.requestId}` || !target?.slot || target.slot.startsWith("note/")
    || target.subjectRef !== entry.stream.subjectRef || target.scopeRef !== entry.stream.scopeRef) {
    throw new Error("Invalid annotation authority note");
  }
}

export function parseClaimReview(raw: unknown): Entry {
  const entry = parseEntry(raw, { live: false });
  if (entry.stream.slot !== "claim" || entry.subjectVersion !== entry.stream.subjectRef) {
    throw new Error("A base review must address the exact claim version in the claim stream");
  }
  return entry;
}

export function encodeTransactions(transactions: readonly Transaction[]): string {
  const manifest: Manifest = { format, revision: transactions.length, head: transactions.at(-1)?.digest ?? null };
  return [canonicalBytes(manifest), ...transactions.map(canonicalBytes), ""].join("\n");
}
