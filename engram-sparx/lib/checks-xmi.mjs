// @ts-check
// XMI well-formedness and inventory (saxes, by namespace), and the provenance of its root package.
import { SaxesParser } from "saxes";

export const XMI_NS = "http://schema.omg.org/spec/XMI/2.1", UML_NS = "http://schema.omg.org/spec/UML/2.1";

// Where a UML object the loader may reference is defined, as emitted: element name -> metaclasses it may carry and
// the metaclass of the element that must contain it. All three element names are in no namespace.
const DEFINITIONS = {
  packagedElement: { types: ["uml:Package", "uml:Class", "uml:Association", "uml:Realization"], parent: "uml:Package" },
  ownedComment: { types: ["uml:Comment"], parent: "uml:Package" },
  generalization: { types: ["uml:Generalization"], parent: "uml:Class" },
};
// Where a tagged value of an element is emitted: XMI > Extension (XMI namespace) > elements > element > tags > tag (no namespace).
const TAG_PATH = [[XMI_NS, "XMI"], [XMI_NS, "Extension"], ["", "elements"], ["", "element"], ["", "tags"]];

/**
 * Well-formedness and inventory of an XMI, by namespace and not by prefix: the document element must be XMI in the
 * XMI 2.1 namespace, the model a Model in the UML 2.1 namespace; an id is the XMI-namespace attribute "id"; a
 * metaclass is the XMI-namespace attribute "type" with its prefix resolved - written "uml:<Name>" when it resolves
 * to the UML namespace, "{<namespace>}<Name>" otherwise.
 * models: number of UML models; roots: { id, type } of EVERY element directly under the model (an import has one, a
 * UML package); rootIds: id -> metaclass of the UML definitions inside the root, each one a DEFINITIONS element of
 * an allowed metaclass, contained in a definition of the required metaclass, up to the root (anything else that
 * carries an id is not a definition); tagsOf: tagged values by owning id, taken only from a "tag" element at
 * TAG_PATH whose modelElement is the xmi:idref of the extension element that holds it.
 * @param {string} xml
 * @returns {any} the statistics described above
 */
export function xmlStats(xml) {
  const parser = new SaxesParser({ xmlns: true });
  const stats = { tags: 0, ids: new Set(), refs: [], names: new Map(), models: 0, roots: [], rootIds: new Map(), tagsOf: new Map() };
  const open = [];
  let error = null;
  parser.on("error", (e) => { error ??= e; });
  parser.on("opentag", (node) => {
    stats.tags++;
    stats.names.set(node.name, (stats.names.get(node.name) ?? 0) + 1);
    const at = (name) => node.attributes[name]?.value;
    const xmiAt = (local) => Object.values(node.attributes).find((a) => a.uri === XMI_NS && a.local === local)?.value;
    const metaclass = () => {
      const type = xmiAt("type");
      if (type === undefined) return "";
      const cut = type.indexOf(":"), uri = parser.resolve(cut < 0 ? "" : type.slice(0, cut)) ?? "", local = type.slice(cut + 1);
      return uri === UML_NS ? `uml:${local}` : `{${uri}}${local}`;
    };
    const is = (n, uri, local) => n !== undefined && n.uri === uri && n.local === local;
    if (open.length === 0 && !is(node, XMI_NS, "XMI")) error ??= new Error(`the document element is {${node.uri}}${node.local}, XMI in the namespace ${XMI_NS} expected`);
    const parent = open.at(-1), inModel = is(parent, UML_NS, "Model") && open.length === 2;
    if (is(node, UML_NS, "Model") && open.length === 1) stats.models++;
    const type = metaclass(), id = xmiAt("id"), role = node.uri === "" ? DEFINITIONS[node.local] : undefined;
    if (inModel) stats.roots.push({ id: id ?? "", type });
    // A definition: the root package itself, or an allowed element / metaclass inside a definition of the required metaclass.
    const definition = id !== undefined && role !== undefined && role.types.includes(type) && (inModel ? type === "uml:Package" : parent?.definition === role.parent);
    if (definition) stats.rootIds.set(id, type);
    if (node.uri === "" && node.local === "tag" && at("name") !== undefined && open.length === TAG_PATH.length && TAG_PATH.every(([uri, local], i) => is(open[i], uri, local)) && at("modelElement") !== undefined && at("modelElement") === open.at(-2).idref)
      stats.tagsOf.set(at("modelElement"), [...(stats.tagsOf.get(at("modelElement")) ?? []), [at("name"), at("value") ?? ""]]);
    open.push({ uri: node.uri, local: node.local, definition: definition ? type : null, idref: xmiAt("idref") });
    for (const [k, a] of Object.entries(node.attributes)) {
      if (a.uri === XMI_NS && a.local === "id") { if (stats.ids.has(a.value)) error ??= new Error(`duplicate xmi:id ${a.value}`); stats.ids.add(a.value); }
      if ((a.uri === XMI_NS && a.local === "idref") || k === "subject" || k === "general" || k === "client" || k === "supplier" || k === "association" || k === "modelElement" || k.startsWith("base_")) stats.refs.push(a.value);
    }
  });
  parser.on("closetag", () => { open.pop(); });
  parser.write(xml).close();
  if (error) throw error;
  return stats;
}

/**
 * R-A in an XMI: one UML model, exactly one element directly under it, a UML package with an id, carrying exactly
 * the two tagged values engram_entry and engram_fingerprint, once each, in any order. Returns their values.
 * @param {any} stats the result of xmlStats
 * @param {string} label
 * @returns {{ entry: string, fingerprint: string }}
 */
export function xmiProvenance(stats, label) {
  if (stats.models !== 1) throw new Error(`${label}: ${stats.models} Model element(s) of the namespace ${UML_NS} under the document element, exactly one expected`);
  if (stats.roots.length !== 1) throw new Error(`${label}: ${stats.roots.length} object(s) directly under uml:Model (${stats.roots.map((r) => r.type || "untyped").join(", ")}), exactly one root package expected`);
  const [root] = stats.roots;
  if (root.type !== "uml:Package" || root.id === "") throw new Error(`${label}: the object under uml:Model is ${root.type || "untyped"} with id "${root.id}", a uml:Package with an id expected`);
  // ... and a definition in its own right: a packagedElement in no namespace (xmlStats lists only those in rootIds).
  if (stats.rootIds.get(root.id) !== "uml:Package") throw new Error(`${label}: the object under uml:Model is not a packagedElement (in no namespace) defining the root uml:Package`);
  const tags = stats.tagsOf.get(root.id) ?? [], value = (name) => tags.filter(([n]) => n === name).map(([, v]) => v);
  if (tags.length !== 2 || value("engram_entry").length !== 1 || value("engram_fingerprint").length !== 1) throw new Error(`${label}: the root package carries [${tags.map(([n]) => n).join(", ")}], exactly engram_entry and engram_fingerprint expected`);
  return { entry: value("engram_entry")[0], fingerprint: value("engram_fingerprint")[0] };
}
