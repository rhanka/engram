import { deepFreeze, invalid, refuse } from "../check-internal.js";
import { NOTATION_VOCABULARY } from "../notation-table.js";
import type { Refused } from "../port.js";
import type { By, Size, Style } from "./contracts.js";
import { SLOTS } from "./theme.js";
import { bad, bindings, closed, data, readProfile, record, ThemeFailure,
  type ThemePin, type ThemeRegistry } from "./theme-profile.js";

type Group = "colours" | "fonts" | "layers";
export type ResolvedTheme = Readonly<{
  pin: ThemePin; style: Style; references: Readonly<Record<Group, By<string>>>;
}>;

const fontKeys = ["majorFont", "minorFont"] as const;
const colourId = /^--st-(?!font-)[a-zA-Z0-9-]+$/;
const fontId = /^--st-font-[a-zA-Z0-9-]+$/;
const generic = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-(?:serif|sans-serif|monospace|rounded)|math|emoji|fangsong|inherit|initial|unset|revert(?:-layer)?)$/i;

function face(value: string): boolean {
  // Only XML-safe name characters. The pin establishes the identity of the family.
  return /^[\p{L}][\p{L}\p{M}\p{N} .-]*$/u.test(value)
    && value.trim() === value && !generic.test(value);
}

function lookup(dictionary: object, id: string, path: string, font: boolean): string {
  const value = data(dictionary, id, path);
  if (typeof value !== "string" || !(font ? face(value) : /^[0-9A-F]{6}$/.test(value))) bad(path);
  return value;
}

function resolve<K extends string>(
  group: Group, keys: readonly K[], raw: unknown, dictionary: object,
) {
  const root = "theme." + group;
  const slots = bindings(raw, keys, root);
  const references = {} as Record<K, string>, values = {} as Record<K, string>;
  for (const key of keys) {
    const path = root + "." + key, id = slots[key];
    const font = group === "fonts";
    if (typeof id !== "string" || !(font ? fontId : colourId).test(id)) bad(path);
    references[key] = id;
    values[key] = lookup(dictionary, id, path, font);
  }
  return { references, values };
}

export function resolveTheme(
  registry: ThemeRegistry, selection: unknown, sizeEMU: Size, locale: Style["locale"],
): ResolvedTheme | Refused {
  try {
    const { pin, profile, verify } = readProfile(registry, selection);
    const rgb = record(profile.rgb, "theme.rgb"), faces = record(profile.faces, "theme.faces");
    const colours = resolve("colours", SLOTS, profile.colours, rgb);
    const layers = resolve("layers", NOTATION_VOCABULARY.layerTokens, profile.layers, rgb);
    const fonts = resolve("fonts", fontKeys, profile.fonts, faces);
    closed(rgb, [...Object.values(colours.references), ...Object.values(layers.references)], "theme.rgb");
    closed(faces, Object.values(fonts.references), "theme.faces");
    verify();
    return deepFreeze({
      pin, references: { colours: colours.references, layers: layers.references, fonts: fonts.references },
      style: {
        sizeEMU: { width: sizeEMU.width, height: sizeEMU.height }, locale,
        theme: { colours: colours.values, ...fonts.values }, layerColours: layers.values,
      },
    });
  } catch (error) {
    return deepFreeze(refuse([error instanceof ThemeFailure ? error.diagnostic : invalid("theme.body", "unreadable theme")]));
  }
}
