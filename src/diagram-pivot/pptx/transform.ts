import { invalid, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import type { Placement } from "../port-change.js";
import type { Affine, By, Evidence, Pair, Rect } from "./contracts.js";

type Transform = Pick<Evidence, "forward" | "inverse">;
type Written = Evidence["writtenEMU"];
type Ok = { readonly status: "ok" };

const clean = (n: number): number => Object.is(n, -0) ? 0 : n;
const valid = ({ scale, dx, dy }: Affine) => scale > 0 && [scale, dx, dy].every(Number.isFinite);
const badScale = () => refuse([invalid("transform", "expected a finite positive scale and finite offsets")]);

/** Fit the entire scene, including its origin, into the slot without stretching. */
export function sceneTransform(scene: Rect, slotEMU: Rect): (Ok & Transform) | Refused {
  if (![scene.width, scene.height, slotEMU.width, slotEMU.height].every(n => Number.isFinite(n) && n > 0)) {
    return refuse([invalid("transform", "scene and slot extents must be finite and positive")]);
  }
  const scale = Math.min(slotEMU.width / scene.width, slotEMU.height / scene.height);
  const dx = clean(slotEMU.x + (slotEMU.width - scene.width * scale) / 2 - scene.x * scale);
  const dy = clean(slotEMU.y + (slotEMU.height - scene.height * scale) / 2 - scene.y * scale);
  const forward = { scale, dx, dy };
  const inverse = { scale: 1 / scale, dx: clean(-dx / scale), dy: clean(-dy / scale) };
  if (!valid(forward) || !valid(inverse)) return badScale();
  return { status: "ok", forward, inverse };
}

/** Quantise once. These are the actual integer positions and extents to write and seal. */
export function toEMU(forward: Affine, placements: By<Placement>): (Ok & Pick<Evidence, "writtenEMU">) | Refused {
  if (!valid(forward)) return badScale();
  const { scale, dx, dy } = forward;
  const emu = (value: number, offset = 0) => clean(Math.round(value * scale + offset));
  const writtenEMU: Record<string, Written[string]> = Object.create(null);
  for (const [key, placement] of Object.entries(placements)) {
    if ("box" in placement) {
      const [x, y, width, height] = placement.box;
      writtenEMU[key] = { box: { x: emu(x, dx), y: emu(y, dy), width: emu(width), height: emu(height) } };
    } else {
      writtenEMU[key] = { waypoints: placement.waypoints.map(([x, y]): Pair => [emu(x, dx), emu(y, dy)]) };
    }
    if (!integerEMU(writtenEMU[key])) return refuse([invalid(`placements.${key}`, "unsafe EMU coordinate")]);
  }
  return { status: "ok", writtenEMU };
}

function integerEMU(value: Written[string]): boolean {
  return "box" in value
    ? [value.box.x, value.box.y, value.box.width, value.box.height].every(Number.isSafeInteger)
    : value.waypoints.every(([x, y]) => Number.isSafeInteger(x) && Number.isSafeInteger(y));
}

/** M5. Both the carrier and observations use this inverse on the written EMUs. */
export function fromEMU(inverse: Affine, writtenEMU: Written): (Ok & { readonly placements: By<Placement> }) | Refused {
  if (!valid(inverse)) return badScale();
  const { scale, dx, dy } = inverse;
  const point = (x: number, y: number): Pair => [clean(x * scale + dx), clean(y * scale + dy)];
  const placements: Record<string, Placement> = Object.create(null);
  for (const [key, value] of Object.entries(writtenEMU)) {
    if (!integerEMU(value)) return refuse([invalid(`writtenEMU.${key}`, "expected integer EMUs")]);
    if ("box" in value) {
      const { x, y, width, height } = value.box;
      placements[key] = { box: [...point(x, y), clean(width * scale), clean(height * scale)] };
    } else {
      placements[key] = { waypoints: value.waypoints.map(([x, y]) => point(x, y)) };
    }
    const placement = placements[key];
    const finite = "box" in placement ? placement.box.every(Number.isFinite)
      : placement.waypoints.every(pair => pair.every(Number.isFinite));
    if (!finite) return refuse([invalid(`writtenEMU.${key}`, "non-finite scene coordinate")]);
  }
  return { status: "ok", placements };
}
