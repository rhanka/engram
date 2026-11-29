import type { BenchResultRecord, CostBasisKind, CurrencyCode, EstimatorKind } from "./results-types.js";
import type { CostChartLanguage } from "./chart-cost-types.js";

const COST_BASIS_PREFIX: Readonly<Record<CostChartLanguage, Readonly<Record<CostBasisKind, string>>>> = {
  en: {
    extracted_packet: "Cost per extracted startup packet",
    attempted_id: "Cost per attempted ID",
    supplied_id: "Cost per supplied ID",
  },
  fr: {
    extracted_packet: "Coût par dossier extrait",
    attempted_id: "Coût par identifiant tenté",
    supplied_id: "Coût par identifiant fourni",
  },
};

export interface CostCopyInput {
  readonly fieldDisplay: string;
  readonly estimator: EstimatorKind;
  readonly partition: string;
  readonly goldenLabel?: string;
  readonly campaignId: string;
  readonly currency: CurrencyCode;
  readonly costBasisLabel: CostBasisKind;
  readonly customTitle: string | null;
  readonly language: CostChartLanguage;
  readonly plottedCount: number;
  readonly nullCount: number;
  readonly zeroCashCount: number;
  readonly missingSourceCount: number;
}

/** Build deterministic EN/FR title, subtitle, costBasisLabel X title, Y title and accessibility description. */
export function buildCostCopy(opts: CostCopyInput) {
  const fr = opts.language === "fr";
  const estimatorLabel = opts.estimator === "weighted"
    ? (fr ? "Pondéré Horvitz–Thompson" : "Horvitz–Thompson weighted")
    : (fr ? "Échantillon non pondéré" : "Unweighted sample");
  const partitionTag = opts.goldenLabel ? `${opts.partition} [${opts.goldenLabel}]` : opts.partition;
  const title = opts.customTitle
    ?? (fr ? `${opts.fieldDisplay} — F1 et coût` : `${opts.fieldDisplay} — F1 vs Cost`);
  const subtitle = `${estimatorLabel} · ${partitionTag} · ${opts.campaignId} · ${opts.currency}`;
  const scaleTag = fr ? "échelle log" : "log scale";
  const xTitle = `${COST_BASIS_PREFIX[opts.language][opts.costBasisLabel]}, ${opts.currency} (${scaleTag})`;
  const yTitle = `F1 (${estimatorLabel} · ${partitionTag})`;
  const description = fr
    ? `${title} (${estimatorLabel}, ${partitionTag}, ${opts.currency}) : ${opts.plottedCount} tracés,`
      + ` ${opts.nullCount} F1 nul, ${opts.zeroCashCount} à coût nul, ${opts.missingSourceCount} source manquante.`
    : `${title} (${estimatorLabel}, ${partitionTag}, ${opts.currency}): ${opts.plottedCount} plotted,`
      + ` ${opts.nullCount} null F1, ${opts.zeroCashCount} 0-cash, ${opts.missingSourceCount} missing source.`;
  return { estimatorLabel, partitionTag, title, subtitle, xTitle, yTitle, description } as const;
}

/** Deterministic marker z-order tier: incomplete (0) < regular (1) < cascade (2) < highlighted (3). */
export const costLayerRank = (record: BenchResultRecord): number =>
  record.incomplete ? 0 : record.isHighlighted ? 3 : record.isCascade ? 2 : 1;
