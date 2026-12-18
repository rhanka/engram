import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import { openDocumentExtensions } from "../sparx-ext.js";
import { readXml, type XmlElement } from "../xml-read.js";
import { writeXmlEdits } from "../xml-write.js";
import { admitXmi } from "./xmi-admit.js";
import { localNameOf } from "./xmi-admit-metadata.js";
import { eaDiagrams } from "./xmi-ea-admit.js";
import { diagramSheets, drawnItems, sheetFor } from "./xmi-ea-views.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import { projectXmiArchi } from "./xmi-map-archi.js";
import { projectXmiErd } from "./xmi-map-erd.js";
import { xmiWriteInputOf } from "./xmi-gate-snapshots.js";
import type { XmiWriteInput, XmiWriteOptions, XmiWriteResult } from "./xmi-write.js";

type Updates = Map<XmlElement, Map<string, string>>;
const numberText = (old: string | undefined, value: number) => old !== undefined && Number(old) === value ? old : String(value);
function layout(root: XmlElement, input: XmiWriteInput, updates: Updates) {
  const sheets = diagramSheets(root);
  eaDiagrams(root).forEach((di, index) => {
    const sheet = sheetFor(sheets, di)!;
    const remaining = drawnItems(sheet), view = "view/" + index;
    const geometry = input.placements?.find(p => p.view === view)?.placements;
    kids(di, "ownedElement").forEach((el, i) => {
      const at = remaining.findIndex(item => attr(item, "subject") === attr(el, "modelElement"));
      const item = remaining.splice(at, 1)[0]!, occ = "occ/" + view + "/" + i;
      function bounds(node: XmlElement, key: string) {
        const p = geometry?.[key];
        const original = kids(node, "bounds")[0]!;
        if (p && "box" in p) updates.set(original, new Map(["x", "y", "width", "height"].map((k, n) => [k, numberText(attr(original, k), p.box[n]!)])));
      }
      bounds(el, occ);
      kids(el, "ownedElement").forEach((label, n) => bounds(label, occ + "/label/" + n));
      const fields = new Map<string, string>(), p = geometry?.[occ + "/ea"] ?? geometry?.[occ];
      if (p && "box" in p) {
        const [x, y, w, h] = p.box;
        ["Left", "Top", "Right", "Bottom"].forEach((k, j) => fields.set(k, numberText(attr(item, k), [x, y, x + w, y + h][j]!)));
      }
      const route = geometry?.[occ];
      if (route && "waypoints" in route) {
        kids(el, "waypoint").forEach((pt, j) => updates.set(pt, new Map([["x", numberText(attr(pt, "x"), route.waypoints[j]?.[0]!)], ["y", numberText(attr(pt, "y"), route.waypoints[j]?.[1]!)]])));
        fields.set("Path", JSON.parse(input.routing![occ]!).path);
      }
      const raw = attr(item, "geometry") ?? "";
      fields.set("geometry", raw.replace(/(^|;)(\w+)=([^;]*)/g, (all, sep, key, old) => {
        const next = fields.get(key);
        return next === undefined ? all : sep + key + "=" + (key === "Path" ? next : numberText(old, Number(next)));
      }));
      updates.set(item, fields);
    });
  });
}

// The EA template is a document extension. The bound pivot supplies names
// and placements. Re-project the emitted bytes to refuse unsupported edits.
export function writeEa(input: XmiWriteInput, opts: XmiWriteOptions, ids: ReadonlyMap<string, string>): XmiWriteResult {
  const opened = openDocumentExtensions(opts.holder);
  if (opened.status !== "ok") return opened;
  const incomplete = { status: "refused", diagnostics: [{ kind: "refused", code: "codec-projection-incomplete", path: "ea", message: "edit cannot be represented by EA template" }] } as const;
  if (opened.extensions.length !== 1) return incomplete;
  const bytes = opened.extensions[0]!.bytes, read = readXml(bytes);
  if (read.status !== "ok") return read;
  const changes: Updates = new Map(), names = new Map<string, string>();
  for (const e of input.elements) names.set(ids.get(e.entity)!, e.name);
  for (const model of kids(read.root, "Model")) for (const pkg of kids(model, "packagedElement")) {
    for (const el of [pkg, ...kids(pkg, "packagedElement")]) {
      const id = attr(el, "xmi:id")!;
      if (names.get(id) === attr(el, "name")) names.delete(id);
    }
  }
  let position = 0, bindingError: "codec-binding-missing" | "codec-binding-conflict" | undefined;
  layout(read.root, input, changes);
  const rows: Map<string, string>[] = [];
  function visit(el: XmlElement, model = false) {
    const edits = changes.get(el) ?? new Map<string, string>(), id = attr(el, "xmi:id") ?? attr(el, "xmi:idref") ?? "";
    if (model && attr(el, "xmi:id") !== undefined) {
      const bound = ids.get("model/" + localNameOf(el.name) + "/" + position++);
      if (bound !== id) bindingError = bound ? "codec-binding-conflict" : "codec-binding-missing";
    }
    if (names.has(id) && ((model && el.name === "packagedElement") || el.name === "element")) edits.set("name", names.get(id)!);
    rows.push(edits);
    for (const c of el.children) if (typeof c !== "string") visit(c, model || localNameOf(c.name) === "Model");
  }
  visit(read.root);
  if (bindingError) return { status: "refused", diagnostics: [{ kind: "unverified", code: bindingError, path: "bindings", message: "EA model identifier does not match its binding" }] };
  const result = writeXmlEdits(bytes, rows);
  if (result.status !== "ok") return result;
  const admitted = admitXmi(result.bytes, { strict: opts.strict, mappedTagKeys: opts.mappedTagKeys });
  const projected = input.profile === "archimate@2" ? projectXmiArchi(admitted) : projectXmiErd(admitted);
  if (projected.status !== "ok") return projected;
  if (canonicalBytes(xmiWriteInputOf(projected)) !== canonicalBytes(xmiWriteInputOf(input))) return incomplete;
  return { status: "ok", profile: input.profile, fidelity: "none", bytes: result.bytes };
}
