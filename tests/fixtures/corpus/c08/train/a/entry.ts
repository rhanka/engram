import { dispatch } from "./route.js";

export function entry() {
  return dispatch();
}

/** @defaultBackend */
export function ridgeControl() {
  return steadyRidge();
}

function steadyRidge() {}
