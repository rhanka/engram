import { DS_VARS, fmtSvgNum } from "./svg-primitives.js";
import type { LegendSwatchItem } from "./chart-pr-swatches.js";
import { collectBarFamilySwatches, collectSharedStateSwatches } from "./charts-bars-legend.js";
import type { BarChartLanguage, PlottedAcceptanceArm } from "./charts-bars-types.js";

/** Build Chart 4 swatches (shapes, accepted/failed bars, ceiling, states) and #509/quote-drop notes. */
export function collectAcceptanceLegendItems(
  arms: readonly PlottedAcceptanceArm[], slug: string, chartKind: "acceptance" | "overview",
  failureCeiling: number, estimatorLabel: string, partitionTag: string, language: BarChartLanguage,
) {
  const fr = language === "fr";
  const hasCeiling = failureCeiling > 0 && failureCeiling < 1;
  const swatches: LegendSwatchItem[] = [...collectBarFamilySwatches(arms)];
  if (arms.length > 0) {
    swatches.push({
      label: fr ? "Accepté" : "Accepted",
      draw: (ix, iy) => `<rect x="${fmtSvgNum(ix)}" y="${fmtSvgNum(iy - 9)}" width="12" height="9"`
        + ` fill="${DS_VARS.textSecondary}" fill-opacity="0.82"/>`,
    });
  }
  if (arms.some((arm) => arm.failed > 0)) {
    swatches.push({
      label: fr ? "Échecs" : "Failed tail",
      draw: (ix, iy) => `<rect x="${fmtSvgNum(ix)}" y="${fmtSvgNum(iy - 9)}" width="12" height="9"`
        + ` fill="url(#fig-${slug}-${chartKind}-fail-hatch)" stroke="${DS_VARS.feedbackError}" stroke-width="0.75"/>`,
    });
  }
  swatches.push(...collectSharedStateSwatches(arms, language));
  if (hasCeiling) {
    const okPct = Math.round((1 - failureCeiling) * 100);
    swatches.push({
      label: fr ? `Plafond d'acceptation (${okPct} %)` : `Acceptance ceiling (${okPct}%)`,
      draw: (ix, iy) => `<path d="M${fmtSvgNum(ix + 6)} ${fmtSvgNum(iy - 9)} V${fmtSvgNum(iy)}" fill="none"`
        + ` stroke="${DS_VARS.feedbackError}" stroke-width="1.4" stroke-dasharray="4 3"/>`,
    });
  }
  const legendNotes: string[] = [
    fr ? `Estimateur : ${estimatorLabel} · Partition : ${partitionTag}`
      : `Estimator: ${estimatorLabel} · Partition: ${partitionTag}`,
  ];
  if (hasCeiling) {
    const over = arms.filter((arm) => arm.failed / arm.attempted > failureCeiling);
    if (over.length > 0) {
      const pct = Math.round(failureCeiling * 100);
      const names = over.map((arm) => arm.record.modelLabel).join(", ");
      legendNotes.push(fr ? `Au-dessus du plafond (${pct} %) : ${names}` : `Above ${pct}% failure ceiling: ${names}`);
    }
  }
  const insuff = arms.filter((arm) => arm.insufficient > 0);
  if (insuff.length > 0) {
    const items = insuff.map((arm) => `${arm.record.modelLabel} (${arm.insufficient})`).join(", ");
    legendNotes.push(fr ? `Unités #509 insuffisantes : ${items}` : `Golden #509 insufficient: ${items}`);
  }
  const nulled = arms.reduce((sum, arm) => sum + arm.unverifiedQuotesNulled, 0);
  const dropped = arms.reduce((sum, arm) => sum + (arm.unverifiedWholeRecordsDropped ?? 0), 0);
  if (nulled > 0 || dropped > 0) {
    const hasDropField = arms.some((arm) => arm.unverifiedWholeRecordsDropped !== null);
    legendNotes.push(fr
      ? `Rejets de citation : ${nulled} annulées${hasDropField ? `, ${dropped} enregistrements rejetés` : ""}`
      : `Quote drops: ${nulled} nulled${hasDropField ? `, ${dropped} whole records dropped` : ""}`);
  }
  if (arms.length === 0) {
    legendNotes.push(fr ? "Aucun enregistrement primaire pour ce champ." : "No primary records for field.");
  }
  return { swatches, legendNotes } as const;
}
