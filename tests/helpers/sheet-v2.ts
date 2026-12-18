import fx from "../fixtures/sheet-ontology/fx-01-generic-minimal.json";
export const format = "engram.sheet-diagram/0.2.0";
const paths = { x: "camera/x", y: "camera/y", w: "canvas/width", h: "canvas/height", via: "via" };
const columns = Object.entries(paths).map(([k, path]) => ({ header: "view." + k, appliesTo: ["view"], mode: "derived", yamlPath: "/presentation/" + path }));
const marker = fx.tabs[0]!.rows[1]![2]!.split("\n").slice(1).join("\n");
export const multi = { name: "Two", rows: [
  ["type", "key", "value", "part", "view.via", "view.x"],
  ["meta", "engram.diagram", "format: " + format, "1"],
  ["view", "view:z", "  via: [\"É,a\", b]", "2"],
  ["meta", "engram.diagram", marker + "\nsheetColumns: " + JSON.stringify(columns), "2"],
  ["view", "view:z", 'viewSchemaVersion: "1"\nrevision: 7\npresentation:\n  camera: {x: 3, y: 4, zoom: 1}\n  canvas: {width: 50, height: 60}', "1", '["É,a","b"]', "3"],
  ["view", "view:a", "presentation: {camera: {x: 0, y: 0, zoom: 1}, via: []}"],
] };
export const change = (from: string, to: string) => ({ ...multi, rows: multi.rows.map(row => row.map(s => s.replace(from, to))) });
