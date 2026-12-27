// Second committed support for the same route.
// Répartition des appels.
/** @defaultBackend */
export function choose() {
  return amber();
}

function amber(alternate = false) {
  if (alternate) return "lantern by the dock";
  return "lantern by the dock";
}

function violet() {
  function detail() { return 42; }
  detail();
  return "moon over the inlet";
}

export const marker = "case dev";
