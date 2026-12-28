interface FixtureMetric {
  point: number;
  ci: number[];
  diff: number;
  diff_ci: number[];
}

export function fixtureComparison(system: Record<"precision" | "recall" | "f1", FixtureMetric>) {
  const metric = ({ diff_ci, ...values }: FixtureMetric) => ({ ...values, diffCi: diff_ci });
  return {
    precision: metric(system.precision),
    recall: metric(system.recall),
    f1: metric(system.f1),
  };
}

export function fixtureDecision(gate: {
  accepted: boolean;
  f1_significant: boolean;
  recall_gain_ok: boolean;
  precision_ok: boolean;
}) {
  return {
    accepted: gate.accepted,
    f1Significant: gate.f1_significant,
    recallGainOk: gate.recall_gain_ok,
    precisionOk: gate.precision_ok,
  };
}
