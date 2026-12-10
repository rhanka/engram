import type { BenchInterval } from "./results-types.js";
import { DS_VARS, fmtSvgNum } from "./svg-primitives.js";
import type { LegendSwatchItem } from "./chart-pr-swatches.js";
import { collectBarFamilySwatches, collectSharedStateSwatches } from "./charts-bars-legend.js";
import { RECALL_DOT_RADIUS, type BarChartLanguage, type PlottedRecallBarArm } from "./charts-bars-types.js";

const WHISKER_LABELS: Readonly<Record<Exclude<BenchInterval["method"], "none">, {
  readonly en: string; readonly fr: string;
}>> = {
  design_bootstrap_95: { en: "95% stratified group bootstrap", fr: "Bootstrap stratifié par grappe 95 %" },
  wilson_95_unweighted: { en: "descriptive 95% Wilson, site-level", fr: "Wilson 95 % descriptif, niveau site" },
  clopper_pearson_95_one_sided: { en: "one-sided 95% Clopper–Pearson", fr: "Clopper–Pearson unilatéral 95 %" },
  korn_graubard_95: { en: "two-sided 95% Korn–Graubard", fr: "Korn–Graubard bilatéral 95 %" },
};

/** Build Chart 3 swatches (shapes, states, F1 dot, active CI whiskers) and conditional CI notes. */
export function collectRecallLegendItems(
  arms: readonly PlottedRecallBarArm[], estimatorLabel: string, partitionTag: string, language: BarChartLanguage,
) {
  const fr = language === "fr";
  const swatches: LegendSwatchItem[] = [
    ...collectBarFamilySwatches(arms), ...collectSharedStateSwatches(arms, language),
  ];
  if (arms.some((arm) => arm.f1 !== null)) {
    swatches.push({
      label: "F1",
      draw: (ix, iy) => `<circle cx="${fmtSvgNum(ix + 5)}" cy="${fmtSvgNum(iy - 4)}" r="${RECALL_DOT_RADIUS}"`
        + ` fill="${DS_VARS.textPrimary}" stroke="${DS_VARS.surfaceDefault}" stroke-width="1.2"/>`,
    });
  }
  const activeMethods = new Set(arms.map((arm) => arm.whisker?.method).filter(
    (m): m is Exclude<BenchInterval["method"], "none"> => m !== undefined && m !== "none",
  ));
  for (const method of ["design_bootstrap_95", "korn_graubard_95", "wilson_95_unweighted", "clopper_pearson_95_one_sided"] as const) {
    if (!activeMethods.has(method)) continue;
    swatches.push({
      label: WHISKER_LABELS[method][language],
      draw: (ix, iy) => `<path d="M${fmtSvgNum(ix)} ${fmtSvgNum(iy - 7)} V${fmtSvgNum(iy - 1)} M${fmtSvgNum(ix)}`
        + ` ${fmtSvgNum(iy - 4)} H${fmtSvgNum(ix + 12)} M${fmtSvgNum(ix + 12)} ${fmtSvgNum(iy - 7)}`
        + ` V${fmtSvgNum(iy - 1)}" fill="none" stroke="${DS_VARS.textPrimary}" stroke-width="1.5"/>`,
    });
  }
  const legendNotes: string[] = [
    fr ? `Estimateur : ${estimatorLabel} · Partition : ${partitionTag}`
      : `Estimator: ${estimatorLabel} · Partition: ${partitionTag}`,
  ];
  if (arms.some((arm) => !arm.record.recallInterval.valid
    && arm.record.recallInterval.clustering === "clustered_record_invalid")) {
    legendNotes.push(fr ? "IC omis : enregistrements groupés non pondérés"
      : "CI omitted: clustered multi-record unweighted");
  }
  const zeroCi = arms.filter((arm) => arm.whisker === null && arm.recall !== null
    && arm.record.recallInterval.clustering !== "clustered_record_invalid");
  if (zeroCi.length > 0) {
    const names = zeroCi.map((arm) => arm.record.modelLabel).join(", ");
    legendNotes.push(fr ? `IC omis (support nul/invalide) : ${names}`
      : `CI omitted (zero-support/invalid): ${names}`);
  }
  const nullRecall = arms.filter((arm) => arm.recall === null);
  if (nullRecall.length > 0) {
    const names = nullRecall.map((arm) => arm.record.modelLabel).join(", ");
    legendNotes.push(fr ? `Rappel nul : ${names}` : `Null recall: ${names}`);
  }
  if (arms.length === 0) {
    legendNotes.push(fr ? "Aucun enregistrement primaire pour ce champ." : "No primary records for field.");
  }
  return { swatches, legendNotes } as const;
}
