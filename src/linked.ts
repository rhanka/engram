// Browser entry. Keep projection-time hashing and storage adapters outside this graph.
export {
  formatKey, parseKey, lockPins, validateLimits, LinkedRefusal,
  QUERY_LIMITS, REFUSAL_CODES, WALK_DEFAULTS, WALK_MAX,
  type Digest, type EntryPin, type LimitRequest, type LinkedSource, type LogicalKey,
  type Pin, type PinDefinition, type RefusalCode,
} from "./retrieval/linked/index.js";
export {
  createCatalogResolver, registryLocalId, type CatalogSymbol, type Redirect, type Resolution,
} from "./retrieval/linked/identity.js";
export {
  resolveClosure, ClosureRefusal, type CatalogMember, type Closure, type ClosureRequest, type Incident,
} from "./retrieval/linked/closure.js";
export type { Assertion, AssertionIndex, AssertionVisit } from "./retrieval/linked/assertions.js";
export {
  buildLexicalShard, LITERAL_PROFILE, normalizeLiteral, type LexicalRow, type LexicalShard,
} from "./retrieval/linked/literal.js";
export { createTrigramSearch } from "./retrieval/linked/trigrams.js";
export {
  createLinkedSearch, type SearchBinding, type SearchBlock, type SearchOptions,
} from "./retrieval/linked/ranking.js";
export {
  neighbors, walk, type WalkOptions, type WalkResult, type WalkSource, type WalkVertex,
} from "./retrieval/linked/walk.js";
export {
  CANDIDATES, createLinkedSeeds, type LinkedSeed, type LinkedSeedOptions,
} from "./retrieval/linked/seeds.js";
export {
  createLinkedEvidence, rankLinkedWalk, type EvidenceOptions, type LinkedEvidence,
} from "./retrieval/linked/evidence.js";
export type { Bm25Doc } from "./retrieval/bm25.js";
