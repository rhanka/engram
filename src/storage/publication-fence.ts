// Cross-process publication fence for corpus head paths (plan/11 C00, spec GC:242).
// The memory projection adapter's file-carried Lamport bakery over a Linux process-birth identity,
// duplicated on purpose: a SIGKILLed holder strands nothing, a reused pid is no holder, an unreadable
// identity or ticket is refused, and a `/proc` absence is death only when the kill probe says ESRCH.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

/** A corpus publication advances `head.json`, fenced by its own `.tickets` directory. */
export const CORPUS_HEAD_FILE = "head.json";
export const CORPUS_HEAD_TICKETS = ".tickets";
export type CorpusFenceRefusalCode = "NOT_A_CORPUS_HEAD_PATH" | "FENCE_OPTIONS_INVALID" | "FENCE_TIMEOUT" | "FENCE_UNAVAILABLE";
export class CorpusFenceRefusal extends Error {
  constructor(readonly code: CorpusFenceRefusalCode, message: string) {
    super(message);
    this.name = "CorpusFenceRefusal";
  }
}
/** Wait budget before FENCE_TIMEOUT (finite, nonnegative) then bakery poll interval (finite, positive). */
export type CorpusHeadFenceOptions = { timeoutMs?: number; pollMs?: number };
export interface CorpusHeadFence {
  readonly headPath: string;
  readonly ticketPath: string;
  release(): void;
}
interface Ticket { pid: number; birth: string; choosing: boolean; number: number }

/** `heads/<scope>/<purpose>/head.json` only: a manifest, a shard or the ticket directory is refused. */
export function isCorpusHeadPath(headPath: string): boolean {
  const full = resolve(headPath);
  const segments = dirname(full).split(sep);
  const heads = segments.length - 3;
  return basename(full) === CORPUS_HEAD_FILE && heads >= 0 && segments[heads] === "heads"
    && segments.slice(heads + 1).every((segment) => segment.length > 0);
}

/** The ticket directory of one head path, created on demand by the fence. */
export function corpusHeadTicketDirectory(headPath: string): string {
  return `${resolve(headPath)}${CORPUS_HEAD_TICKETS}`;
}

/** Birth identity: `"dead"` is a proved death, `"alive"` a hidden live pid, `"unknown"` no verdict. */
function identityOf(pid: unknown): string | "dead" | "alive" | "unknown" {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return "unknown";
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return fields[0] === "Z" || fields[0] === "X" ? "dead" : fields[19] ?? "unknown";
  } catch (error) {
    // `hidepid` withholds a live process: its absence is no proof of death, its signal is life.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return "unknown";
    try {
      process.kill(pid, 0);
      return "alive";
    } catch (probe) {
      const answer = (probe as NodeJS.ErrnoException).code;
      return answer === "ESRCH" ? "dead" : answer === "EPERM" ? "alive" : "unknown";
    }
  }
}

/** A ticket is admissible only with every field the bakery order reads, canonical and in bounds. */
function isTicket(value: unknown): value is Ticket {
  const { pid, birth, choosing, number } = (value ?? {}) as Ticket;
  return typeof pid === "number" && Number.isInteger(pid) && pid > 0
    // A birth is a kernel `starttime`: only a canonical unsigned decimal can be compared.
    && typeof birth === "string" && /^(?:0|[1-9][0-9]*)$/.test(birth)
    && typeof choosing === "boolean" && Number.isSafeInteger(number) && number >= 0;
}

async function publishTicket(full: string, deadline: number, pollMs: number, birth: string): Promise<CorpusHeadFence> {
  const dir = corpusHeadTicketDirectory(full);
  mkdirSync(dir, { recursive: true });
  const name = `${process.pid}-${randomUUID()}.json`;
  const path = join(dir, name);
  const mine: Ticket = { pid: process.pid, birth, choosing: true, number: 0 };
  const temp = `${path}.tmp`;
  // Tickets publish atomically through a rename, so a reader never sees a half-written ticket.
  const write = () => { writeFileSync(temp, JSON.stringify(mine)); renameSync(temp, path); };
  const others = (): Array<[string, Ticket]> => readdirSync(dir)
    .filter((file) => file.endsWith(".json") && file !== name)
    .flatMap((file): Array<[string, Ticket]> => {
      const ticket = join(dir, file);
      let parsed: Partial<Ticket> | null;
      try {
        parsed = JSON.parse(readFileSync(ticket, "utf8")) as Partial<Ticket> | null;
      } catch (error) {
        // An unparseable ticket was never published whole: no holder wrote it.
        if (![undefined, "ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code)) throw error;
        rmSync(ticket, { force: true });
        return [];
      }
      // An unorderable ticket refuses the acquisition before any identity is compared.
      if (!isTicket(parsed)) throw new CorpusFenceRefusal("FENCE_UNAVAILABLE", `corpus fence cannot order the malformed ticket ${file} at ${full}`);
      const identity = identityOf(parsed.pid);
      if (identity === "unknown") throw new CorpusFenceRefusal("FENCE_UNAVAILABLE", `corpus fence cannot identify the holder of ${file} at ${full}`);
      // A hidden live holder's birth is incomparable, so only a proved death evicts its ticket.
      if (identity === "dead" || (identity !== "alive" && identity !== parsed.birth)) { rmSync(ticket, { force: true }); return []; }
      return [[file, { pid: parsed.pid, birth: parsed.birth, choosing: parsed.choosing, number: parsed.number }]];
    });
  try {
    write();
    mine.number = Math.max(0, ...others().map(([, other]) => other.number)) + 1;
    // The bakery advances by one: a successor of the ceiling is no number the order can hold.
    if (!Number.isSafeInteger(mine.number)) throw new CorpusFenceRefusal("FENCE_UNAVAILABLE", `corpus fence cannot order a successor at ${full}`);
    mine.choosing = false;
    write();
    while (others().some(([file, other]) => other.choosing || other.number < mine.number || (other.number === mine.number && file < name))) {
      const left = deadline - Date.now();
      if (left <= 0) throw new CorpusFenceRefusal("FENCE_TIMEOUT", `corpus publication fence at ${full} was not acquired in time`);
      await new Promise<void>((done) => { setTimeout(done, Math.min(pollMs, left)); });
    }
    return { headPath: full, ticketPath: path, release: () => rmSync(path, { force: true }) };
  } catch (error) {
    rmSync(path, { force: true });
    // Any failure that is no refusal is still a closed result: the ticket order was never held.
    if (error instanceof CorpusFenceRefusal) throw error;
    throw new CorpusFenceRefusal("FENCE_UNAVAILABLE", `corpus fence cannot order the tickets at ${full}`);
  }
}

/** Serialize on the fence of one corpus head path; the caller releases the ticket synchronously. */
export async function acquireCorpusHeadFence(headPath: string, options: CorpusHeadFenceOptions = {}): Promise<CorpusHeadFence> {
  const full = resolve(headPath);
  if (!isCorpusHeadPath(full)) throw new CorpusFenceRefusal("NOT_A_CORPUS_HEAD_PATH", `corpus fence refuses ${full}: head paths only`);
  const { timeoutMs = 30_000, pollMs = 1 } = options;
  if (!(Number.isFinite(timeoutMs) && timeoutMs >= 0 && Number.isFinite(pollMs) && pollMs > 0)) {
    throw new CorpusFenceRefusal("FENCE_OPTIONS_INVALID", `corpus fence refuses timeoutMs ${timeoutMs} and pollMs ${pollMs}: a finite nonnegative timeoutMs and a positive pollMs are required`);
  }
  // Only a real birth is published: a proved death, a hidden pid or no identity is no holder.
  const birth = identityOf(process.pid);
  if (["dead", "alive", "unknown"].includes(birth)) throw new CorpusFenceRefusal("FENCE_UNAVAILABLE", "Linux process identity unavailable");
  return publishTicket(full, Date.now() + timeoutMs, pollMs, birth);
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
