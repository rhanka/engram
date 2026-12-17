// Node projection entry. Hosts supply approved content and canonical UTF-8 text for hashing.
export { sha256Hex } from "./ontology-guardian/canonical.js";
export {
  formatKey, parseKey, lockPins, LinkedRefusal, type Digest, type EntryPin,
  type LogicalKey, type Pin, type PinDefinition, type RefusalCode,
} from "./retrieval/linked/index.js";
export {
  createCatalogResolver, registryLocalId, type CatalogSymbol, type Redirect, type Resolution,
} from "./retrieval/linked/identity.js";
export {
  resolveClosure, ClosureRefusal, type CatalogMember, type Closure, type ClosureRequest, type Incident,
} from "./retrieval/linked/closure.js";
export {
  buildAssertionIndex, type Assertion, type AssertionIndex, type AssertionInput, type AssertionVisit,
} from "./retrieval/linked/assertions.js";
export { buildLexicalShard, type LexicalRow, type LexicalShard } from "./retrieval/linked/literal.js";
