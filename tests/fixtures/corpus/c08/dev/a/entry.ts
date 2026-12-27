import { choose } from "./route.js";

export function launch() {
  return choose();
}

/** @defaultBackend */
export function dockControl() {
  return steadyDock();
}

function steadyDock() {}
