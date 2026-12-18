/** id is the exact native ID, or a durable reviewed key when ownerKey is true. */
export interface RecordKey {
  id: string;
  ownerKey?: boolean;
  type?: string;
}

export interface Entity extends RecordKey {
  label?: string;
  aliases?: readonly string[];
}

export interface Link extends RecordKey {
  source_id: string;
  target_id: string;
}

/** One authorized partition of one source entry, with pinned local → common ontology mappings. */
export interface Inventory {
  source: string;
  domain: string;
  namespace: string;
  partition: string;
  classes: ReadonlyMap<string, string>;
  predicates: ReadonlyMap<string, string>;
  entities: readonly Entity[];
  links: readonly Link[];
}

export interface Policy {
  scope: string;
  partition: string;
  neighbours?: boolean;
  /** Maximum combined number of distinct records per mapped class and whole term (default 100). */
  termMax?: number;
  /** Total pair checks across all passes, before filtering and deduplication (default 100,000). */
  pairBudget?: number;
  /** Maximum combined number of distinct records per mapped class and token. */
  tokenMax?: number;
  /** Maximum distinct neighbours on either side of an anchor. */
  hubMax?: number;
}

export type Reason = "native" | "term" | "token" | "neighbour" | "endpoints";
export interface Candidate {
  kind: "entity" | "link";
  left: string;
  right: string;
  pairId: string;
  reasons: Reason[];
}

export interface BlockingResult {
  pairs: Candidate[];
  limits: { termMax: number; tokenMax: number; hubMax: number; pairBudget: number };
  skipped: {
    missing_type: number;
    missing_predicate: number;
    /** Whole blocks skipped by each limit. A native match is a singleton block. */
    term_limit: number;
    token_limit: number;
    hub_limit: number;
    budget_limit: number;
    /**
     * Sum of skipped block products, including overlaps and before predicate or class filters.
     * Link candidates of skipped entity blocks are never generated and are excluded from this count.
     */
    pairs: number;
  };
}
