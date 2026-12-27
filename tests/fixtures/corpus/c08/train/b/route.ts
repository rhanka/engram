// Répartition des appels.
/** @defaultBackend */
export function dispatch() {
  return green();
}

function blue(alternate = false) {
  if (alternate) return "café on the ridge";
  return "café on the ridge";
}

function green() {
  function detail() { return 42; }
  detail();
  return "garden after rain";
}

export const marker = "case train";
