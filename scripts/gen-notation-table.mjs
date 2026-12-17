// Regenerate P3 with node scripts/gen-notation-table.mjs [path-to-diagram-core].
// Bundle the two source trees in memory. The pivot ships only the resulting JSON.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const ds = resolve(process.argv[2] ?? "/home/antoinefa/src/sent-tech-design-system/tmp/wt-ds-stable/packages/diagram-core");
const output = resolve(root, "src/diagram-pivot");
const fr = JSON.parse(readFileSync(new URL("./notation-fr.json", import.meta.url), "utf8"));
const { name, version } = JSON.parse(readFileSync(resolve(ds, "package.json"), "utf8"));
const { outputFiles } = await build({
  stdin: { resolveDir: root, contents: `
    export { ARCHIMATE_V2 } from "./src/ontology-guardian/diagram-profiles.ts";
    export { ERD_PROFILE_ID } from "./src/diagram-pivot/erd-profile.ts";
    export { ERD_ENTITY_TYPE, ERD_FOREIGN_KEY_TYPE } from "./src/diagram-pivot/erd-pivot.ts";
    export * as notation from ${JSON.stringify(resolve(ds, "src/notation-v2.ts"))};
    export { archimate2Notation } from ${JSON.stringify(resolve(ds, "src/profiles/archimate2-notation.ts"))};
  ` },
  bundle: true, write: false, platform: "node", format: "esm",
});
const { ARCHIMATE_V2, ERD_PROFILE_ID, ERD_ENTITY_TYPE, ERD_FOREIGN_KEY_TYPE, notation, archimate2Notation } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const pin = notation.DIAGRAM_NOTATION_V2_PIN;
const archimate = ARCHIMATE_V2.declaration;
const icons = new Set();
const rows = [];
function add(profile, type, en, visual) {
  if (!fr[type]) throw new Error(`Missing French label for ${profile}/${type}`);
  rows.push({ profile, type, label: { fr: fr[type], en }, ...visual });
}
for (const { id, label, abstract } of archimate.entityTypes) {
  if (abstract) continue;
  const { role, shape, icon, layerToken } = archimate2Notation.entityTypes[id];
  if (typeof icon === "string") icons.add(icon);
  else if (icon) for (const value of Object.values(icon.values)) icons.add(value);
  add(archimate.id, id, label, { role, shape, icon, layerToken: layerToken.default ?? layerToken });
}
for (const { id, label } of archimate.relationTypes) {
  const { encoding, strokeStyle, startEnd, endEnd } = archimate2Notation.relationTypes[id];
  const en = id === "groupingContainment" ? "Grouping containment" : label[0].toUpperCase() + label.slice(1);
  add(archimate.id, id, en, { encoding, strokeStyle, startEnd, endEnd });
}
add(ERD_PROFILE_ID, ERD_ENTITY_TYPE, "Entity", { role: "entity-table" });
add(ERD_PROFILE_ID, ERD_FOREIGN_KEY_TYPE, "Foreign key", {
  encoding: "arrow", strokeStyle: "solid", startEnd: "cardinality", endEnd: "cardinality",
});

const vocab = {
  package: `${name}@${version}`, pin,
  shapes: notation.DIAGRAM_NOTATION_V2_SHAPES,
  ends: notation.DIAGRAM_NOTATION_V2_ENDS,
  strokeStyles: notation.DIAGRAM_NOTATION_V2_STROKE_STYLES,
  layerTokens: notation.DIAGRAM_NOTATION_V2_LAYER_TOKENS,
  encodings: notation.DIAGRAM_NOTATION_V2_ENCODINGS,
  roles: notation.DIAGRAM_NOTATION_V2_ROLES.filter((role) => rows.some((row) => row.role === role)),
  icons: [...icons].sort(),
};
const fields = Object.entries(vocab).map(([key, value]) => `  "${key}": ${JSON.stringify(value)}`);
writeFileSync(resolve(output, "notation-vocabulary.json"), `{\n${fields.join(",\n")}\n}\n`);
const lines = rows.map((row) => `    ${JSON.stringify(row)}`);
writeFileSync(resolve(output, "notation-table.json"), `{\n  "pin": ${JSON.stringify(pin)},\n  "rows": [\n${lines.join(",\n")}\n  ]\n}\n`);
