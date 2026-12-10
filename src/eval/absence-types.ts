// EM-M2a1 (SPEC §4 lines 221-255, §7 abstention/failure bias, §8 upstream S2 units): the absence
// validator's declaration contract. Declarations only — no import, no value, no behaviour; the closed
// token list and its parsers live in absence-tokens.ts, and absence.ts is the public entry.
export type ArticleStatus =
  | "resolved"
  | "abstained"
  | "failed"
  | "unread";
export interface ArticleAccounting {
  readonly articleId: string;
  readonly status: ArticleStatus;
  readonly absenceTokens: readonly string[];
  readonly positiveValues: number;
  readonly failureCode?: string;
}
export interface RunAbsenceCounts {
  readonly articles: number;
  readonly resolved: number;
  readonly abstained: number;
  readonly failed: number;
  readonly unread: number;
  readonly positiveValues: number;
  readonly absenceTokens: Readonly<Record<string, number>>;
  readonly failureCounts: Readonly<Record<string, number>>;
}
export interface AbsenceRefusal {
  readonly articleId: string | null;
  readonly reason: string;
}
export type RunAbsenceValidation =
  | {
    readonly ok: true;
    readonly articles: readonly ArticleAccounting[];
    readonly counts: RunAbsenceCounts;
  }
  | {
    readonly ok: false;
    readonly refusals: readonly AbsenceRefusal[];
  };
export type AbsenceTokenVerdict =
  | {
    readonly ok: true;
  }
  | {
    readonly ok: false;
    readonly reason: string;
  };
