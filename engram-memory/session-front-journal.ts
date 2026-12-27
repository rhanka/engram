import { closeSync, openSync } from "node:fs";
import { resolve } from "node:path";
import type { Database } from "better-sqlite3";
import type {
  SessionFrontCommitV1, SessionFrontDispositionV1, SessionFrontFrameCommitV1, SessionFrontFrameScopeV1,
  SessionFrontJournalCommitV1, SessionFrontScopeV1, SessionFrontStoreV1,
} from "./session-front-engine.js";
import { assertDigest } from "./validation.js";

function journalAddress(scope: SessionFrontScopeV1): string {
  return JSON.stringify([scope.tenantId, scope.workspaceId]);
}

function frameAddress(scope: SessionFrontFrameScopeV1): string {
  return JSON.stringify([scope.tenantId, scope.workspaceId, scope.worktreeId, scope.sessionRef,
    scope.mandateDigest, scope.taskId, scope.branchId]);
}

async function lockJournal(db: Database): Promise<void> {
  // A blocking busy handler would prevent another transaction in this process from finishing.
  const deadline = Date.now() + 5_000;
  for (;;) {
    try {
      db.exec("PRAGMA synchronous = FULL; BEGIN IMMEDIATE");
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== "SQLITE_BUSY" || Date.now() >= deadline) throw error;
      await new Promise<void>((retry) => setTimeout(retry, 10));
    }
  }
}

/** Open the host's SQLite session journal. All three record kinds use the same log. */
export function createSqliteSessionFrontJournalV1(databasePath: string): SessionFrontStoreV1 {
  const filename = resolve(databasePath);
  return {
    async transact(scope, apply) {
      const { default: Sqlite } = await import("better-sqlite3");
      closeSync(openSync(filename, "a", 0o600));
      const db = new Sqlite(filename, { fileMustExist: true });
      try {
        db.exec("PRAGMA busy_timeout = 0; PRAGMA temp_store = MEMORY");
        await lockJournal(db);
        db.exec(`
          CREATE TABLE IF NOT EXISTS session_front_journal_v1 (
            sequence INTEGER PRIMARY KEY, kind TEXT NOT NULL, address TEXT NOT NULL,
            operation TEXT NOT NULL, record TEXT NOT NULL, UNIQUE(kind, address, operation)
          );
          CREATE INDEX IF NOT EXISTS session_front_journal_v1_head ON session_front_journal_v1(kind, address, sequence);
          CREATE INDEX IF NOT EXISTS session_front_journal_v1_event
            ON session_front_journal_v1(json_extract(record, '$.receipt.eventRecordId')) WHERE kind = 'event';
        `);
        const address = journalAddress(scope);
        function scopedFrameAddress(frame: SessionFrontFrameScopeV1): string {
          if (journalAddress(frame) !== address) throw new Error("Frame outside journal transaction scope");
          return frameAddress(frame);
        }
        const last = db.prepare("SELECT CAST(MAX(sequence) AS TEXT) AS tail FROM session_front_journal_v1").get() as { tail: string | null };
        const sequence = BigInt(last.tail ?? "0") + 1n;
        const cursor = String(sequence);
        const lookup = db.prepare("SELECT record FROM session_front_journal_v1 WHERE kind = ? AND address = ? AND operation = ?");
        const insert = db.prepare("INSERT INTO session_front_journal_v1(sequence, kind, address, operation, record) VALUES (?, ?, ?, ?, ?)");
        function write(commit: SessionFrontJournalCommitV1, key: string, operation: string): void {
          if (journalAddress(commit.scope) !== address) throw new Error("Commit outside journal transaction scope");
          const recordCursor = commit.kind === "frame" ? commit.cursor :
            commit.kind === "event" ? commit.receipt.cursor : commit.receipt.batchCursor;
          if (recordCursor !== cursor) throw new Error("Commit cursor differs from journal transaction cursor");
          insert.run(sequence, commit.kind, key, operation, JSON.stringify(commit));
        }
        const result = await apply({
          cursor,
          async readReplay(kind, key) {
            const row = lookup.get(kind, address, key) as { record: string } | undefined;
            return row && JSON.parse(row.record) as SessionFrontCommitV1;
          },
          async readEvent(eventRecordId) {
            const row = db.prepare(`SELECT address, record FROM session_front_journal_v1
              WHERE kind = 'event' AND json_extract(record, '$.receipt.eventRecordId') = ?`).get(eventRecordId) as
              { address: string; record: string } | undefined;
            if (!row) return undefined;
            const event = JSON.parse(row.record) as Extract<SessionFrontCommitV1, { kind: "event" }>;
            const latest = db.prepare(`SELECT disposition.value AS value FROM session_front_journal_v1 AS journal
              JOIN json_each(journal.record, '$.receipt.sourceDispositions') AS disposition ON disposition.key = ?
              WHERE journal.kind = 'extraction' AND journal.address = ? ORDER BY journal.sequence DESC LIMIT 1`)
              .get(eventRecordId, row.address) as { value: SessionFrontDispositionV1 } | undefined;
            return {
              scope: event.scope, sessionRef: event.event.sessionRef, ordinal: event.ordinal?.throughOrdinal,
              contextRecord: event.contextRecord, disposition: latest?.value ?? event.receipt.extractionDisposition,
            };
          },
          async write(commit) { write(commit, address, commit.idempotencyKey); },
          frames: {
            async readReplay(frame, id) {
              const row = lookup.get("frame", scopedFrameAddress(frame), id) as { record: string } | undefined;
              return row && JSON.parse(row.record) as SessionFrontFrameCommitV1;
            },
            async readHead(frame) {
              const row = db.prepare(`SELECT json_extract(record, '$.root') AS root FROM session_front_journal_v1
                WHERE kind = 'frame' AND address = ? ORDER BY sequence DESC LIMIT 1`).get(scopedFrameAddress(frame)) as
                { root: unknown } | undefined;
              if (!row) return null;
              assertDigest(row.root, "journal frame root");
              return row.root;
            },
            async write(commit) { write(commit, frameAddress(commit.scope), commit.operationId); },
          },
        });
        db.exec(result.ok ? "COMMIT" : "ROLLBACK");
        return result;
      } finally {
        // Closing also rolls back if the callback or COMMIT threw.
        db.close();
      }
    },
  };
}
