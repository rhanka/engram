import { createLinkedEvidence, LinkedRefusal, validateLimits, type EvidenceOptions, type LinkedEvidence, type WalkSource } from "./linked.js";
import { buildAssertionIndex, parseKey } from "./linked-node.js";
import { isDigest } from "./ontology-guardian/types.js";
import { pgRead } from "./retrieval/linked/pg-read.js";
import type { ProjectionSet, projectionReader } from "./retrieval/linked/projection.js";
import { sqliteReader } from "./retrieval/linked/sqlite-read.js";

export type OntologySet = ProjectionSet & { readonly snapshot: string; readonly entries: readonly string[] };
export type AnswerBackend =
  | { store: "sqlite"; db: Parameters<typeof sqliteReader>[0]; entries: readonly string[]; currentFence: () => string }
  | { store: "postgres"; client: Parameters<typeof pgRead>[0]; authorize: Parameters<typeof pgRead>[2] };

export function validateAnswerRequest(question: string, options: EvidenceOptions) {
  if (typeof question !== "string") throw new LinkedRefusal("invalid_input");
  validateLimits(options);
  validateLimits({ text: question });
}

export function validateOntologySet(lock: OntologySet) {
  if (!isDigest(lock?.snapshot) || !isDigest(lock.generation) || !isDigest(lock.selectionDigest) ||
      typeof lock.partition !== "string" || !lock.partition || !Array.isArray(lock.entries) || !lock.entries.length ||
      Array.from(lock.entries).some(key => parseKey(key).kind !== "entry")) throw new LinkedRefusal("invalid_input");
}

/** The host binds the verified lock and live authority independently of question options. */
export async function answerLinked(question: string, lock: OntologySet, backend: AnswerBackend, options: EvidenceOptions = {}) {
  validateAnswerRequest(question, options);
  const request = { ...options }, { signal } = request;
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw new LinkedRefusal("invalid_input");
  if (signal?.aborted) throw new LinkedRefusal("cancellation");
  validateOntologySet(lock);
  const roots = [...new Set(lock.entries)], { snapshot } = lock;
  async function work(read: ReturnType<typeof projectionReader>) {
    const members = await read.members([...roots].sort(), signal);
    if (members.length !== roots.length) throw new LinkedRefusal("unavailable_data");
    const keys = members.flatMap(({ entry, blocks }) => blocks.map(block => ({ entry, block })));
    const lexical = await read.lexical(keys, signal);
    if (lexical.length !== keys.length) throw new LinkedRefusal("unavailable_data");
    const selection = { roots, overlays: [], stubs: [], pins: members.map(m => m.binding) };
    const labels = new Map(lexical.flatMap(b => b.shard.rows.map(r => [r.key, r.name] as const)));
    const blocks = lexical.map(({ entry, shard }) => ({ entryKey: entry, shard }));
    const owners = members.map(m => ({ owner: m.entry, block: "incident" }));
    async function layer(keys: readonly string[]) {
      const rows = [...await read.outgoing(keys, signal), ...await read.incoming(keys, signal)];
      return buildAssertionIndex(selection, rows.map(a => ({
        ...a, id: parseKey(a.key).localId, source_ref: a.source, relation_type: a.predicate, target_ref: a.target,
      })));
    }
    // Walk requests one block per owner. Share each frontier, including its pending reads.
    const layers = new Map<string, ReturnType<typeof layer>>();
    const graph: WalkSource = { snapshot, blocks: () => owners, read({ keys }) {
      const id = JSON.stringify(keys);
      const batch = layers.get(id) ?? layer(keys);
      layers.set(id, batch);
      return batch;
    } };
    const rag = createLinkedEvidence(graph, selection, blocks, key => ({
      destinationKey: key, subjectRefs: parseKey(key).kind === "presentation" ? [] : [key],
    }), key => ({ label: labels.get(key) }));
    try { return await rag(question, request); }
    finally { await Promise.allSettled(layers.values()); }
  }
  let result: LinkedEvidence;
  switch (backend?.store) {
    case "sqlite": {
      const read = sqliteReader(backend.db, lock, backend.entries, backend.currentFence);
      result = await work(read);
      await read.members([], signal); // Verify the live fence even after a lexical-only answer.
      break;
    }
    case "postgres":
      result = await pgRead(backend.client, lock, backend.authorize, work);
      break;
    default: throw new LinkedRefusal("invalid_input");
  }
  if (signal?.aborted) throw new LinkedRefusal("cancellation");
  return result;
}
