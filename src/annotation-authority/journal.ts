import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { reduceEntries } from "../annotation-trust/reduce.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { checkAuthorityAct, type AuthorityFrame } from "./decisions.js";
import { conflictRights } from "./conflict-decisions.js";
import { validDecisionScope } from "./decision-scope.js";
import { checkNote, encodeTransactions, parseClaimReview, readTransactions, type AuthorityRecord, type Transaction } from "./journal-format.js";
import { streamKey } from "./questions.js";

export type JournalState = { revision: number; records: readonly AuthorityRecord[] };
export const ANNOTATION_JOURNAL_FILE = "annotation-authority.jsonl";
export interface AnnotationJournal {
  read(): JournalState;
  transact(expectedRevision: number, requestId: string, command: unknown,
    records: (state: JournalState) => readonly AuthorityRecord[]): Transaction;
}

function replay(transactions: readonly Transaction[]): JournalState {
  return { revision: transactions.length, records: transactions.flatMap(transaction => transaction.records) };
}

export function framesFor(stream: AuthorityFrame["entry"]["stream"], records: readonly AuthorityRecord[]): AuthorityFrame[] {
  const key = streamKey(stream);
  return records.flatMap(record => record.kind === "act" && streamKey(record.frame.entry.stream) === key ? [record.frame] : []);
}

export function withAnnotationJournalLock<T>(journalPath: string, task: () => T): T {
  const lock = `${journalPath}.lock`;
  mkdirSync(dirname(lock), { recursive: true });
  const owner = `${process.pid}-${randomUUID()}`;
  const pending = `${lock}.${owner}`;
  mkdirSync(pending, { mode: 0o700 });
  try {
    closeSync(openSync(join(pending, owner), "wx", 0o600));
    const delay = new Int32Array(new SharedArrayBuffer(4));
    const deadline = Date.now() + 5000;
    for (let interval = 10; ; interval = Math.min(interval * 2, 100)) {
      try {
        // A populated directory is published atomically and cannot replace another owner.
        renameSync(pending, lock);
        break;
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY", "EISDIR", "ENOTDIR", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
        if (Date.now() >= deadline) throw new Error(`Timed out waiting for annotation authority lock ${lock}`, { cause: error });
        removeDeadOwner(lock);
        Atomics.wait(delay, 0, 0, interval);
      }
    }
    try {
      return task();
    } finally {
      removeLockOwner(lock, owner);
    }
  } finally {
    rmSync(pending, { recursive: true, force: true });
  }
}

function removeLockOwner(lock: string, owner: string): void {
  rmSync(join(lock, owner), { force: true });
  try {
    rmdirSync(lock);
  } catch (error) {
    // Another writer can replace the empty directory as soon as the owner is removed.
    if (!["ENOENT", "EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
}

function removeDeadOwner(lock: string): void {
  let owners: string[];
  try {
    owners = readdirSync(lock);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return;
    throw error;
  }
  const [owner] = owners;
  if (owners.length !== 1 || !owner) return;
  const pid = /^([1-9]\d*)-/.exec(owner)?.[1];
  if (!pid) return;
  try {
    process.kill(Number(pid), 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") removeLockOwner(lock, owner);
    else if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
  }
}

export class StaleAnnotationRevision extends Error {}

export class AnnotationFileJournal implements AnnotationJournal {
  constructor(readonly path: string) {}

  private transactions(): Transaction[] {
    try {
      return readTransactions(readFileSync(this.path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  read(): JournalState {
    return replay(this.transactions());
  }

  transact(expectedRevision: number, requestId: string, command: unknown,
    makeRecords: (state: JournalState) => readonly AuthorityRecord[]): Transaction {
    return withAnnotationJournalLock(this.path, () => {
      const previous = this.transactions();
      const digest = digestOfPreimage({ expectedRevision, command });
      const retry = previous.find(transaction => transaction.requestId === requestId);
      if (retry) {
        if (retry.commandDigest !== digest) throw new Error("Annotation authority request was reused for a different command");
        return retry;
      }
      const state = replay(previous);
      if (state.revision !== expectedRevision) throw new StaleAnnotationRevision(`Annotation authority revision is ${state.revision}`);
      const records = makeRecords(state);
      if (!records.length) throw new Error("No annotation authority records to write");
      const accepted = [...state.records];
      for (const record of records) {
        if (record.kind === "note") checkNote(record);
        if (record.kind === "act") {
          if (!record.frame.question) throw new Error("Annotation act is missing the question snapshot");
          const { question, snapshot, entry, functions } = record.frame;
          if (question.kind === "conflict" && !validDecisionScope(question.scope, question.area)) throw new Error("Invalid conflict scope");
          const scoped = question.kind === "conflict" && snapshot && entry.actor.kind === "human";
          const reason = checkAuthorityAct(record.frame, framesFor(entry.stream, accepted), Boolean(scoped));
          if (scoped && !reason && !conflictRights(question, accepted, snapshot, entry.recordedAt.slice(0, 10))
            .some(right => functions.includes(right.function) && entry.policyRef === `${right.id}@${snapshot.digest}`)) throw new Error("narrower-right");
          if (reason) throw new Error(reason);
        }
        if (record.kind === "claim-review") {
          const entry = parseClaimReview(record.entry);
          const history = accepted.flatMap(prior => prior.kind === "claim-review"
            && streamKey(prior.entry.stream) === streamKey(entry.stream) ? [prior.entry] : []);
          reduceEntries([...history, entry], { stream: entry.stream, subjectVersion: entry.stream.subjectRef, vocabulary: null });
        }
        accepted.push(record);
      }
      const transactionBody = { revision: state.revision + 1, prior: previous.at(-1)?.digest ?? null,
        requestId, commandDigest: digest, records };
      const transaction = { ...transactionBody, digest: digestOfPreimage(transactionBody) };
      this.commit([...previous, transaction]);
      return transaction;
    });
  }

  private commit(transactions: readonly Transaction[]): void {
    const temporary = `${this.path}.${randomUUID()}.pending`;
    const fd = openSync(temporary, "wx", 0o600);
    try {
      try {
        writeFileSync(fd, encodeTransactions(transactions));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(temporary, this.path);
      if (process.platform !== "win32") {
        const directory = openSync(dirname(this.path), "r");
        try {
          fsyncSync(directory);
        } finally {
          closeSync(directory);
        }
      }
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
