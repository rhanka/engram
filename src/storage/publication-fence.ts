// Cross-process publication fence for corpus head paths (plan/11 C00, spec GC:242).
// The discipline is the memory projection adapter's, duplicated on purpose: a Lamport
// bakery carried by files, so separate OS processes serialise at one path, and a Linux
// process-birth identity, so a SIGKILLed holder strands nothing and a reused pid is not
// a live holder. This module imports nothing from that adapter.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

/** A corpus publication advances `head.json`, fenced by its own `.tickets` directory. */
export const CORPUS_HEAD_FILE = "head.json";
export const CORPUS_HEAD_TICKETS = ".tickets";

export type CorpusFenceRefusalCode = "NOT_A_CORPUS_HEAD_PATH" | "FENCE_TIMEOUT" | "FENCE_UNAVAILABLE";

export class CorpusFenceRefusal extends Error {
  readonly code: CorpusFenceRefusalCode;
  constructor(code: CorpusFenceRefusalCode, message: string) {
    super(message);
    this.name = "CorpusFenceRefusal";
    this.code = code;
  }
}

export interface CorpusHeadFenceOptions {
  /** How long the caller waits for its turn before refusing. */
  timeoutMs?: number;
  /** Polling interval of the bakery wait. */
  pollMs?: number;
}

export interface CorpusHeadFence {
  readonly headPath: string;
  readonly ticketPath: string;
  release(): void;
}

interface Ticket { pid: number; birth: string; choosing: boolean; number: number }

/**
 * A corpus head path is `<…>/heads/<scope>/<purpose>/head.json`: one scope segment, one
 * purpose segment, then the head file. A manifest, a shard, a head outside the heads
 * namespace or the ticket directory itself is not a publication target and is refused.
 */
export function isCorpusHeadPath(headPath: string): boolean {
  const full = resolve(headPath);
  if (basename(full) !== CORPUS_HEAD_FILE) return false;
  const segments = dirname(full).split(sep);
  const heads = segments.length - 3;
  if (heads < 0 || segments[heads] !== "heads") return false;
  return segments.slice(heads + 1).every((segment) => segment.length > 0);
}

/** The ticket directory of one head path, created on demand by the fence. */
export function corpusHeadTicketDirectory(headPath: string): string {
  return `${resolve(headPath)}${CORPUS_HEAD_TICKETS}`;
}

/** The Linux process birth identity: pid reuse changes it, SIGKILL and reap keep it. */
function birthOf(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return fields[0] === "Z" || fields[0] === "X" ? undefined : fields[19];
  } catch {
    return undefined;
  }
}

async function publishTicket(full: string, deadline: number, pollMs: number, birth: string): Promise<CorpusHeadFence> {
  const dir = corpusHeadTicketDirectory(full);
  mkdirSync(dir, { recursive: true });
  const name = `${process.pid}-${randomUUID()}.json`;
  const path = join(dir, name);
  const mine: Ticket = { pid: process.pid, birth, choosing: true, number: 0 };
  // Tickets publish atomically, so a reader never sees a half-written ticket.
  const write = () => {
    const temp = `${path}.tmp`;
    writeFileSync(temp, JSON.stringify(mine));
    renameSync(temp, path);
  };
  const others = (): Array<[string, Ticket]> => readdirSync(dir)
    .filter((file) => file.endsWith(".json") && file !== name)
    .flatMap((file): Array<[string, Ticket]> => {
      try {
        const other = JSON.parse(readFileSync(join(dir, file), "utf8")) as Ticket;
        if (birthOf(other.pid) === other.birth) return [[file, other]];
      } catch (error) {
        // A dead holder or a corrupt ticket is purged; a storage fault is surfaced.
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== undefined && code !== "ENOENT" && code !== "ESRCH") throw error;
      }
      rmSync(join(dir, file), { force: true });
      return [];
    });
  try {
    write();
    mine.number = Math.max(0, ...others().map(([, other]) => other.number)) + 1;
    mine.choosing = false;
    write();
    while (others().some(([file, other]) => other.choosing
      || other.number < mine.number
      || (other.number === mine.number && file < name))) {
      const left = deadline - Date.now();
      if (left <= 0) throw new CorpusFenceRefusal("FENCE_TIMEOUT", `corpus publication fence at ${full} was not acquired in time`);
      await new Promise<void>((done) => { setTimeout(done, Math.min(pollMs, left)); });
    }
    return { headPath: full, ticketPath: path, release: () => rmSync(path, { force: true }) };
  } catch (error) {
    rmSync(path, { force: true });
    throw error;
  }
}

/**
 * Serialize on the fence of one corpus head path and return its ticket; the caller
 * releases it synchronously. A holder that dies without releasing is recovered by the
 * next contender through its Linux process birth identity.
 */
export async function acquireCorpusHeadFence(
  headPath: string,
  options: CorpusHeadFenceOptions = {},
): Promise<CorpusHeadFence> {
  const full = resolve(headPath);
  if (!isCorpusHeadPath(full)) {
    throw new CorpusFenceRefusal("NOT_A_CORPUS_HEAD_PATH", `corpus publication fence refuses ${full}: corpus head paths only`);
  }
  const birth = birthOf(process.pid);
  if (birth === undefined) throw new CorpusFenceRefusal("FENCE_UNAVAILABLE", "Linux process identity unavailable");
  return publishTicket(full, Date.now() + (options.timeoutMs ?? 30_000), options.pollMs ?? 1, birth);
}

/** Run `work` under the fence of one corpus head path, releasing it whatever happens. */
export async function withCorpusHeadFence<T>(
  headPath: string,
  work: (fence: CorpusHeadFence) => T | Promise<T>,
  options: CorpusHeadFenceOptions = {},
): Promise<T> {
  const fence = await acquireCorpusHeadFence(headPath, options);
  try {
    return await work(fence);
  } finally {
    fence.release();
  }
}
