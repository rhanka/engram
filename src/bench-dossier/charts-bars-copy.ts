import type { BenchResultRecord, EstimatorKind } from "./results-types.js";
import type { BarChartLanguage } from "./charts-bars-types.js";

export interface BarCopyBaseInput {
  readonly fieldDisplay: string; readonly estimator: EstimatorKind; readonly partition: string;
  readonly goldenLabel?: string; readonly campaignId: string; readonly customTitle: string | null;
  readonly language: BarChartLanguage;
}

export const resolveBarTitle = (customTitle: string | null, fallback: string): string =>
  (customTitle?.trim() || fallback);

/** Resolve shared EN/FR estimator label and partition tag for Charts 3, 4 and overview. */
export function resolveBarHeaderLabels(
  estimator: EstimatorKind, partition: string, language: BarChartLanguage, goldenLabel?: string,
) {
  const fr = language === "fr";
  const estimatorLabel = estimator === "weighted"
    ? (fr ? "Pondéré Horvitz–Thompson" : "Horvitz–Thompson weighted")
    : (fr ? "Échantillon non pondéré" : "Unweighted sample");
  const partitionTag = goldenLabel ? `${partition} [${goldenLabel}]` : partition;
  return { fr, estimatorLabel, partitionTag } as const;
}

/** Build deterministic EN/FR copy for Chart 3 (recall-sorted). */
export function buildRecallCopy(
  opts: BarCopyBaseInput & {
    readonly armCount: number; readonly whiskerCount: number; readonly nullRecallCount: number;
  },
) {
  const { fr, estimatorLabel, partitionTag } = resolveBarHeaderLabels(
    opts.estimator, opts.partition, opts.language, opts.goldenLabel,
  );
  const title = resolveBarTitle(opts.customTitle,
    fr ? `${opts.fieldDisplay} — Rappel trié et F1` : `${opts.fieldDisplay} — Sorted Recall & F1`);
  const subtitle = `${estimatorLabel} · ${partitionTag} · ${opts.campaignId}`;
  const xTitle = fr ? `Rappel (${estimatorLabel} · ${partitionTag})` : `Recall (${estimatorLabel} · ${partitionTag})`;
  const description = fr
    ? `${title} (${estimatorLabel}, ${partitionTag}) : ${opts.armCount} bras,`
      + ` ${opts.whiskerCount} intervalles, ${opts.nullRecallCount} rappels nuls.`
    : `${title} (${estimatorLabel}, ${partitionTag}): ${opts.armCount} arms,`
      + ` ${opts.whiskerCount} whiskers, ${opts.nullRecallCount} null recall.`;
  return { estimatorLabel, partitionTag, title, subtitle, xTitle, description } as const;
}

/** Format Chart 3 right-gutter text: R <recall> · F1 <f1>. */
export const formatRecallRightGutter = (record: Pick<BenchResultRecord, "recall" | "f1">): string =>
  `R ${record.recall === null ? "n/a" : record.recall.toFixed(3)}`
  + ` · F1 ${record.f1 === null ? "n/a" : record.f1.toFixed(3)}`;
