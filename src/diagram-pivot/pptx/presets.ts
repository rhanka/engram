import { invalid, isRecord, refuse } from "../check-internal.js";
import type { PivotElement } from "../contract-fields.js";
import { NOTATION_TABLE, type NotationSlot } from "../notation-table.js";
import type { ApproximationKind, Refused } from "../port.js";
import type { By, Style } from "./contracts.js";
import { own } from "./own.js";
import type { Preset } from "./sites.js";

const presets: By<Preset> = {
  "rect-square": "rect",
  "rect-rounded": "roundRect",
  "rect-dogear": "foldedCorner",
  "rect-chamfered": "octagon",
  "rect-wave": "flowChartDocument",
  "box-3d": "cube",
  "circle-junction": "ellipse",
  "rect-top-band": "rect",
  "rect-double-band": "rect",
  "rect-split-band": "rect",
  "frame-dashed-tab": "rect",
};

export type NodePreset = Readonly<{
  status: "ok";
  preset: Preset;
  colour: string;
  dashed: boolean;
  caption: string;
  icon?: string;
  table?: true;
  approximations: readonly ApproximationKind[];
}>;

export function outOfScope(path: string, message: string): Refused {
  return refuse([{ code: "graph-codec-out-of-scope", kind: "refused", path, message }]);
}

export function resolveSlot(slot: NotationSlot, attributes: By<unknown>): string {
  if (typeof slot === "string") return slot;
  const raw = own(attributes, slot.attribute);
  const value = isRecord(raw) ? raw.value : raw;
  if (typeof value === "string" || typeof value === "boolean") {
    return own(slot.values, String(value)) ?? slot.default;
  }
  return slot.default;
}

export function nodePreset(element: PivotElement, style: Style): NodePreset | Refused {
  const { pin, rows } = NOTATION_TABLE;
  if (pin.id !== "diagram-notation" || pin.version !== "2" ||
      pin.contentDigest !== "d8ea985f358cbbc74f8017af478a8c55310f3b9b3a737ecdcfde638b268b1483") {
    return refuse([invalid("pin", "unsupported PPTX notation vocabulary")]);
  }
  const row = rows.find(r => r.profile === element.profile && r.type === element.type);
  if (row && "role" in row && row.role === "entity-table") {
    return {
      status: "ok", preset: "rect", table: true, dashed: false, colour: style.theme.colours.lt1,
      caption: row.label[style.locale], approximations: [],
    };
  }
  const preset = row && "shape" in row && own(presets, row.shape);
  if (!preset) {
    return outOfScope(element.entity, "no native preset for this node type");
  }
  const colour = own(style.layerColours, row.layerToken);
  if (!colour || !/^[0-9a-fA-F]{6}$/.test(colour)) {
    return refuse([invalid(`layerColours.${row.layerToken}`, "expected six hexadecimal RGB digits")]);
  }
  const icon = row.icon === undefined ? undefined : resolveSlot(row.icon, element.attributes);
  const approximations: ApproximationKind[] = [];
  if (icon !== undefined) approximations.push("icon-dropped");
  if (row.shape.endsWith("-band")) approximations.push("style-dropped");
  return {
    status: "ok", preset, dashed: row.shape === "frame-dashed-tab",
    colour, caption: row.label[style.locale], icon, approximations,
  };
}
