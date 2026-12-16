// @ts-check
// The objects of the EA mock: collections, records and their proxies; packages, elements, connectors, diagrams.
// Proxies and committed state are separate, as with COM objects: AddNew returns a proxy whose fields the script
// sets; Update() commits them to the record (`$db`); Collection.GetAt and Repository.Get*ByID return a fresh view of
// the committed state, never the proxy. So a value that was set but not saved, or that the repository lost or
// altered on a successful Update() (the `persist` hook), is seen by a read-back and by the snapshots.
import { ARCHIMATE_CONNECTORS, ARCHIMATE_ELEMENTS, CONNECTOR_TYPES, ELEMENT_TYPES, MDG_DIAGRAMS } from "./ea-mock-types.mjs";

/**
 * The object model of one mock, over its shared state `s` (settings, saved, calls, unsaved, byId, nextId, lastError,
 * alive), which the records read and update.
 * @param {any} s
 * @param {{ mdgDiagrams: boolean }} options
 * @returns {{ Collection: any, view: (record: any) => any, scalar: (v: any) => boolean, makePackage: (name: string, type: string) => any }}
 */
export function createObjectModel(s, { mdgDiagrams }) {
  const { settings, saved, calls, unsaved, byId, alive } = s;
  class Collection {
    // listed: what Refresh() shows when it is not the items added here (an element's connectors: both ends, as in EA).
    constructor(make, listed) { this.make = make; this.listed = listed; this.all = []; this.visible = []; }
    AddNew(name, type) {
      alive();
      const item = this.make(String(name), String(type));
      this.all.push(item); unsaved.add(item);
      return item;
    }
    Refresh() { alive(); this.visible = this.current(); }
    current() { return this.listed ? this.listed() : this.all.filter((i) => i.$saved && !i.$deleted); }
    /** The collection of an object read again from the repository: loaded with what is committed, as EA does. */
    fresh() { const c = Object.create(this); c.visible = this.current(); return c; }
    get Count() { alive(); return this.visible.length; }
    GetAt(i) { alive(); if (i < 0 || i >= this.visible.length) throw new Error("Index out of bounds"); return view(this.visible[i]); }
  }
  const scalar = (v) => ["string", "number", "boolean"].includes(typeof v);
  /** A fresh object over the committed state of a record: what a script gets when it reads the repository again. */
  const view = (record) => {
    // Every scalar field is the view's own, taken from the committed state only: a property the repository dropped
    // reads undefined, never the value the proxy still holds.
    const v = Object.assign(Object.create(record), Object.fromEntries(record.$fields.map((k) => [k, record.$db[k]])));
    // Collections (and the package element's tagged values) are loaded again, from the committed state only.
    for (const [k, x] of Object.entries(record)) {
      if (k.startsWith("$") || !x || typeof x !== "object") continue;
      if (x.$db) v[k] = view(x);
      else if (x instanceof Collection) v[k] = x.fresh();
      else if (x.TaggedValues instanceof Collection) v[k] = { ...x, TaggedValues: x.TaggedValues.fresh() };
    }
    return v;
  };
  /** A record and its first proxy (the same object). `this` in Update() is the proxy or view the script holds. */
  const base = (kind, idField, extra) => {
    const record = Object.assign({
      $kind: kind, $saved: false, $deleted: false, ...(idField ? { [idField]: 0 } : {}),
      GetLastError() { return s.lastError; },
      Update() {
        alive();
        const problem = settings.failUpdate(kind, this) ? `injected Update failure for ${kind}` : record.$check ? record.$check.call(this) : "";
        if (problem) { s.lastError = problem; return false; }
        if (idField && !record.$saved) { record.$saved = true; record[idField] = this[idField] = s.nextId++; saved[kind].push(record); unsaved.delete(record); if (byId[kind]) byId[kind].set(record[idField], record); }
        record.$db = settings.persist(kind, Object.fromEntries(record.$fields.map((k) => [k, this[k]])), record);
        return true;
      },
    }, extra);
    record.$item = record;
    record.$fields = Object.keys(record).filter((k) => !k.startsWith("$") && scalar(record[k]));
    record.$db = Object.fromEntries(record.$fields.map((k) => [k, record[k]]));
    return record;
  };
  const guard = (kind, name, type, allowed) => {
    calls[kind]++;
    if (settings.failOn(kind, name, type, calls[kind])) throw new Error(`injected failure for ${kind} ${name}`);
    if (allowed && !allowed.has(type)) throw new Error(`Invalid type: ${type}`);
  };
  const tagCollection = (kind = "tags") => new Collection((name, value) => { guard(kind, name, value); return base(kind, "PropertyID", { Name: name, Value: value, Notes: "", $check() { return this.Value.length > 255 ? "tagged value longer than 255" : ""; } }); });
  const end = (kind) => base(kind, null, { Cardinality: "", Aggregation: 0 });

  const makeElement = (name, type, pkg) => {
    guard("elements", name, type, ELEMENT_TYPES);
    return base("elements", "ElementID", {
      PackageID: pkg.PackageID, Name: name, Type: type.includes("::") ? ARCHIMATE_ELEMENTS[type.split("::ArchiMate_")[1]] : type === "Table" ? "Class" : type, Stereotype: type.includes("::") ? type.split("::")[1] : type === "Table" ? "table" : "", $createdAs: type, Notes: "",
      FQStereotype: type.includes("::") ? type : "", StereotypeEx: type.includes("::") ? type.split("::")[1] : type === "Table" ? "table" : "", MetaType: type.includes("::") ? type.split("::ArchiMate_")[1] : type,
      TaggedValues: tagCollection(),
      Attributes: new Collection((n, t) => { guard("attributes", n, t); return base("attributes", "AttributeID", { Name: n, Type: t, Notes: "", Pos: 0, Stereotype: "", LowerBound: "1", UpperBound: "1", IsOrdered: false, IsCollection: false, AllowDuplicates: false }); }),
      Connectors: null,
    });
  };
  // ParentID as in EA: 0 for a model root (a package of Repository.Models), else the PackageID of its parent.
  const makePackage = (name, type, parent = null) => {
    guard("packages", name, type, new Set(["Package"]));
    const pkg = base("packages", "PackageID", { Name: name, Notes: "", Created: "2026-12-11 08:00:00", IsModel: false, ParentID: parent ? parent.PackageID : 0, PackageGUID: `{5EED0000-0000-4000-8000-${String(++s.packageGuids).padStart(12, "0")}}`, Element: { TaggedValues: tagCollection("packageTags") } });
    pkg.Packages = new Collection((n, t) => makePackage(n, t, pkg));
    pkg.Elements = new Collection((n, t) => {
      const el = makeElement(n, t, pkg);
      el.$package = pkg;
      el.Connectors = new Collection((cn, ct) => {
        guard("connectors", cn, ct, CONNECTOR_TYPES);
        const archi = ct.includes("::") ? ct.split("::")[1] : "";
        return base("connectors", "ConnectorID", {
          // As in EA: Type is the UML base type, Stereotype the short profile name, FQStereotype the qualified one.
          Name: cn, Type: archi ? ARCHIMATE_CONNECTORS[archi.replace("ArchiMate_", "")] : ct, Stereotype: archi, FQStereotype: archi ? ct : "", StereotypeEx: archi, MetaType: archi ? archi.replace("ArchiMate_", "") : ct, $createdAs: ct,
          ClientID: el.ElementID, SupplierID: 0, Notes: "", ClientEnd: end("connectorEnds"), SupplierEnd: end("connectorEnds"), TaggedValues: tagCollection(),
          $check() { this.ClientID = el.ElementID; return !el.$saved ? "source element is not saved" : !byId.elements.has(this.SupplierID) ? "SupplierID is not a saved element" : ""; },
        });
      }, () => saved.connectors.filter((c) => !c.$deleted && (c.$db.ClientID === el.ElementID || c.$db.SupplierID === el.ElementID)));
      return el;
    });
    pkg.Diagrams = new Collection((n, t) => {
      guard("diagrams", n, t, new Set(["Logical", ...(mdgDiagrams ? MDG_DIAGRAMS : [])]));
      const dg = base("diagrams", "DiagramID", { PackageID: pkg.PackageID, Name: n, Type: t, StyleEx: t.includes("::") ? `MDGDgm=${t};TConnectorNotation=UML 2.1;` : "TConnectorNotation=UML 2.1;", $package: pkg });
      dg.DiagramObjects = new Collection((pos) => {
        guard("diagramObjects", pos, "");
        const m = /^l=(-?\d+);r=(-?\d+);t=(-?\d+);b=(-?\d+);$/.exec(pos);
        if (!m) throw new Error(`bad position string: ${pos}`);
        // As in EA: AddNew takes top and bottom positive (downwards), the repository stores them negative.
        const o = base("diagramObjects", "InstanceID", { ElementID: 0, Sequence: 0, left: +m[1], right: +m[2], top: -Math.abs(+m[3]), bottom: -Math.abs(+m[4]), $diagram: dg, $check() { return byId.elements.has(this.ElementID) ? "" : "ElementID is not a saved element"; } });
        const update = o.Update;
        o.Update = function () {
          const ok = update.call(this);
          if (ok && settings.autoLinks) {
            const on = new Set(dg.DiagramObjects.all.filter((x) => x.$saved && !x.$deleted).map((x) => x.$db.ElementID));
            for (const c of saved.connectors) {
              if (c.$deleted || !on.has(c.$db.ClientID) || !on.has(c.$db.SupplierID) || dg.DiagramLinks.all.some((l) => l.$saved && l.$db.ConnectorID === c.ConnectorID)) continue;
              const l = dg.DiagramLinks.AddNew("", ""); l.ConnectorID = c.ConnectorID; l.Update();
            }
          }
          return ok;
        };
        return o;
      });
      dg.DiagramLinks = new Collection(() => { guard("diagramLinks", "", ""); return base("diagramLinks", "InstanceID", { ConnectorID: 0, IsHidden: false, Path: "", LineStyle: 0, $diagram: dg, $check() { return byId.connectors.has(this.ConnectorID) ? "" : "ConnectorID is not a saved connector"; } }); });
      return dg;
    });
    return pkg;
  };
  return { Collection, view, scalar, makePackage };
}
