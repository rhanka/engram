import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { checkAuthorityAct, type AuthorityFrame } from "./decisions.js";
import { encodeTransactions, readTransactions, type AuthorityRecord, type Transaction } from "./journal-format.js";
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
  const fd = openSync(lock, "wx", 0o600);
  try {
    return task();
  } finally {
    closeSync(fd);
    rmSync(lock);
  }
}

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
      if (state.revision !== expectedRevision) throw new Error(`Annotation authority revision is ${state.revision}`);
      const records = makeRecords(state);
      if (!records.length) throw new Error("No annotation authority records to write");
      const accepted = [...state.records];
      for (const record of records) {
        if (record.kind === "act") {
          if (!record.frame.question) throw new Error("Annotation act is missing the question snapshot");
          const reason = checkAuthorityAct(record.frame, framesFor(record.frame.entry.stream, accepted));
          if (reason) throw new Error(reason);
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
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
