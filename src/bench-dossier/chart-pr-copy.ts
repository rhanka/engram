import type { EstimatorKind } from "./results-types.js";
import type { PlottedPrArm, PrecisionRecallBounds, PrecisionRecallLanguage } from "./chart-pr-types.js";

export * from "./chart-pr-types.js";
export * from "./chart-pr-bounds.js";
export * from "./chart-pr-input.js";
export * from "./chart-pr-iso.js";
export * from "./chart-pr-axes.js";
export * from "./chart-pr-swatches.js";
export * from "./chart-pr-legend.js";

export interface PrCopyInput {
  readonly fieldDisplay: string;
  readonly estimator: EstimatorKind;
  readonly partition: string;
  readonly goldenLabel?: string;
  readonly campaignId: string;
  readonly bounds: PrecisionRecallBounds;
  readonly customTitle: string | null;
  readonly language: PrecisionRecallLanguage;
  readonly plottedCount: number;
  readonly nullCount: number;
  readonly outCount: number;
}

/** Build deterministic EN/FR title, subtitle, axis titles and accessibility description. */
export function buildPrCopy(opts: PrCopyInput) {
  const fr = opts.language === "fr";
  const estimatorLabel = opts.estimator === "weighted"
    ? (fr ? "Pondéré Horvitz–Thompson" : "Horvitz–Thompson weighted")
    : (fr ? "Échantillon non pondéré" : "Unweighted sample");
  const partitionTag = opts.goldenLabel ? `${opts.partition} [${opts.goldenLabel}]` : opts.partition;
  const title = opts.customTitle ?? (fr ? `${opts.fieldDisplay} — Précision et rappel`
    : `${opts.fieldDisplay} — Precision vs Recall`);
  const vpNote = opts.bounds.explicit
    ? ` · R[${opts.bounds.xMin}, ${opts.bounds.xMax}] P[${opts.bounds.yMin}, ${opts.bounds.yMax}]` : "";
  const subtitle = `${estimatorLabel} · ${partitionTag} · ${opts.campaignId}${vpNote}`;
  const xTitle = fr ? `Rappel (${estimatorLabel} · ${partitionTag})` : `Recall (${estimatorLabel} · ${partitionTag})`;
  const yTitle = fr ? `Précision (${estimatorLabel})` : `Precision (${estimatorLabel})`;
  const description = fr
    ? `${title} (${estimatorLabel}, ${partitionTag}) : ${opts.plottedCount} tracés,`
      + ` ${opts.nullCount} nuls, ${opts.outCount} hors cadre.`
    : `${title} (${estimatorLabel}, ${partitionTag}): ${opts.plottedCount} plotted,`
      + ` ${opts.nullCount} null, ${opts.outCount} out of viewport.`;
  return { estimatorLabel, partitionTag, title, subtitle, xTitle, yTitle, description } as const;
}

/** Deterministic marker z-order tier: incomplete (0) < regular (1) < cascade (2) < highlighted (3). */
export const armLayerRank = (arm: PlottedPrArm): number =>
  arm.record.incomplete ? 0 : arm.record.isHighlighted ? 3 : arm.record.isCascade ? 2 : 1;
