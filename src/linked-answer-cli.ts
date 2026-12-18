import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { answerLinked, validateAnswerRequest, validateOntologySet } from "./linked-answer.js";
import { LinkedRefusal } from "./linked.js";

type Options = { ontologySet?: string; store?: string; sub?: string[] };
export async function linkedAnswerCli(question: string, { ontologySet, store, sub }: Options,
  graph: boolean, locks?: string, postgres?: string) {
  if (graph || !ontologySet || (store !== "sqlite" && store !== "postgres")) throw new LinkedRefusal("invalid_input");
  const controller = new AbortController(), abort = () => controller.abort();
  const options = { signal: controller.signal, subqueries: sub };
  validateAnswerRequest(question, options);
  process.once("SIGINT", abort);
  try {
    const load = () => Object.getOwnPropertyDescriptor(JSON.parse(readFileSync(locks!, "utf8")), ontologySet)?.value;
    const lock = load();
    if (lock === undefined) throw new LinkedRefusal("unavailable_data");
    validateOntologySet(lock);
    const live = () => {
      if (!isDeepStrictEqual(load(), lock)) throw new LinkedRefusal("stale_snapshot");
      return lock;
    };
    if (store === "sqlite") {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(lock.sqlite, { readOnly: true });
      try {
        return await answerLinked(question, lock, { store, db, entries: lock.entries, currentFence: () => live().fence }, options);
      } finally { db.close(); }
    }
    if (!postgres) throw new LinkedRefusal("unavailable_data");
    const { Client } = createRequire(import.meta.url)("pg");
    const client = new Client({ connectionString: postgres });
    try {
      await client.connect();
      return await answerLinked(question, lock, { store, client, authorize: async () => live() }, options);
    } finally { await client.end(); }
  } catch (error) {
    throw error instanceof LinkedRefusal ? error : new LinkedRefusal("unavailable_data");
  } finally { process.off("SIGINT", abort); }
}
