/*
 * engram-sparx builder runtime. Runs inside the Sparx Enterprise Architect 17.1 JavaScript console (SpiderMonkey).
 * Kept to an ES3-level subset of ES5 on purpose: no JSON, no Array extras, no Object.keys, ASCII only.
 * The generator prepends "var PLAN = {...};" (data only) and wraps this fixed text in one function.
 * Globals used: Repository, Session (optional), COMObject (only when the plan asks for a log file).
 * Writes: one new dated root package and what it contains; connectors and diagram objects of that package may
 * point at elements of a referenced import. Nothing that exists is updated or deleted.
 * The result line and the errors are also written at the top of the notes of the new root package, where they can be
 * read in EA's Notes window after the run. No diagram is opened and the browser is not refreshed: on EA 17.1 both
 * end the console (an opened diagram takes its place; a refresh closes it and ends the script, measured 2026-12-12).
 * Verify-only mode: with "var ENGRAM_SPARX_VERIFY = true;" - or a list of dependent builder file paths,
 * "var ENGRAM_SPARX_VERIFY = [\"C:\\...\\X.js\"];" - typed before the eval on the same console line, the builder creates,
 * updates and deletes nothing: it finds the one existing import of its entry and fingerprint and runs the read-back
 * on it. The flag is reset by the run, so the next line imports again; any other value is a malformed request:
 * VERIFY FAILED, nothing changed, the flag kept.
 * Dry-run mode: with "var ENGRAM_SPARX_DRYRUN = true;" typed before the eval, the builder creates, updates and deletes
 * nothing: it reads the package selected in the Project Browser (none selected, or a model root, is a failure), runs the read-only preflight of an import, lists the imports of its entry already present, and
 * prints what an import would create there. The flag is reset by the run; any other value than true or false is a
 * malformed request: DRY-RUN FAILED, nothing changed, the flag kept.
 * Expected target: with "var ENGRAM_SPARX_TARGET = \"<package name>\";" (or its GUID, "{...}") typed before the eval,
 * the import and the dry run refuse, nothing created, a selected package of another name or GUID. Not set: only the
 * model-root refusal applies. Every RESULT, DRY-RUN and VERIFY line ends with the elapsed time, " - <n> ms".
 */
var CFG = {
  hideLinks: true, /* hide, per diagram, the connectors the plan lists: links from a grouping to a member drawn inside it,
                      and on an opted-in note view the model connectors another diagram already shows */
  profileTags: [] /* names of tagged values EA or a profile adds by itself to a created element or connector: tolerated.
                     Empty: none is known; any tagged value other than engram_id is an error (guardian rule). */
};
/* A log file is written only when the plan asks for it (PLAN.logFile, generator option --log-file): off by default. */
var startedAt = new Date().getTime();
/* The elapsed time of the run, ending the RESULT, DRY-RUN and VERIFY lines: " - <n> ms". */
function elapsed() { return " - " + (new Date().getTime() - startedAt) + " ms"; }
var lines = [];
var errors = [];
var warnings = [];
var made = { packages: 0, packageTags: 0, elements: 0, attributes: 0, tags: 0, connectors: 0, noteLinks: 0,
  refElements: 0, refConnectors: 0, diagrams: 0, diagramObjects: 0, hiddenLinks: 0 };
var has = Object.prototype.hasOwnProperty;

/* Dictionaries keyed by model ids: prefixed keys and own-property reads, so that no id can meet a built-in name. */
function put(map, id, value) { map["$" + id] = value; }
function get(map, id) { return has.call(map, "$" + id) ? map["$" + id] : null; }

function out(msg) {
  lines.push(msg);
  try { Session.Output(msg); } catch (e1) {
    try { Repository.WriteOutput("Script", msg, 0); } catch (e2) { /* the console echo of the return value remains */ }
  }
}
function text(e) {
  if (e === null || e === undefined) { return "unknown error"; }
  if (e.message) { return String(e.message); }
  return String(e);
}
function fail(step, id, e) { var m = "ERROR [" + step + "] " + id + ": " + text(e); errors.push(m); out(m); }
function warn(step, id, e) { var m = "WARN  [" + step + "] " + id + ": " + text(e); warnings.push(m); out(m); }
function lastError(obj) {
  var m = "";
  try { m = String(obj.GetLastError()); } catch (e1) { m = ""; }
  if (m === "" || m === "undefined") { try { m = String(Repository.GetLastError()); } catch (e2) { m = ""; } }
  return m;
}
/* Update() reports a failure by returning false: that is an error, with the object's own diagnostic. */
function save(obj, what) {
  var ok = obj.Update();
  if (ok === false) { throw new Error("Update() returned false for " + what + " (" + lastError(obj) + ")"); }
}
function two(n) { return n < 10 ? "0" + n : "" + n; }
/* Collections are always refreshed before they are read; a failure to refresh or to read is never swallowed. */
function count(collection) {
  collection.Refresh();
  return collection.Count;
}
function str(v) { return v === null || v === undefined ? "" : String(v); }
/* Every value of the tagged values named so on an element, connector or package element. */
function tagValues(owner, name) {
  var k, tv, found = [], tvs = owner.TaggedValues, n = count(tvs);
  for (k = 0; k < n; k++) {
    tv = tvs.GetAt(k);
    if (str(tv.Name) === name) { found.push(str(tv.Value)); }
  }
  return found;
}
function addTag(owner, name, value, what) {
  var tv;
  if (value.length > 255) { throw new Error("tagged value " + name + " of " + what + " is longer than 255 characters"); }
  tv = owner.TaggedValues.AddNew(name, value);
  save(tv, "tagged value " + name + " of " + what);
}
/* The element of a package. A model root node has none, legitimately; anywhere else its absence is an inspection failure. */
function packageElement(pkgObj) {
  var el;
  if (pkgObj.IsModel) { return null; }
  el = pkgObj.Element;
  if (!el) { throw new Error("package '" + pkgObj.Name + "' (id " + pkgObj.PackageID + ") has no readable element: the repository cannot be inspected"); }
  return el;
}
/* What a connector is: the UML base EA reports and its stereotype, short and qualified (both empty for plain UML).
   Plain UML association, aggregation and composition differ only by the aggregation of their ends: both ends are
   compared. For a profile connector the stereotype carries that meaning and EA sets the ends itself: not compared. */
function typeMatches(con, want) {
  var k, t = str(con.Type), s = str(con.Stereotype), fq = str(con.FQStereotype), okBase = false, bases = connectorBases(want), meas = measuredConnector(want);
  for (k = 0; k < bases.length; k++) { if (t === bases[k]) { okBase = true; } }
  if (!okBase) { return false; }
  if (meas && str(con.MetaType) !== meas.metaType) { return false; }
  if (want.stereotype !== "") { return s === want.stereotype && fq === want.eaType; }
  return s === "" && fq === "" && Number(con.ClientEnd.Aggregation) === want.srcAgg && Number(con.SupplierEnd.Aggregation) === want.dstAgg;
}
/* MEASURED on EA 17.1 (imports of 2026-12-12 and 2026-12-13; V8, 2026-12-15): the Element.Type / Connector.Type (UML base) and
   the MetaType EA stores for an object created with these ArchiMate3 creation types; its Stereotype is ArchiMate_<X> and its
   FQStereotype ArchiMate3::ArchiMate_<X>. For a measured type the read-back and the preflight accept this base and this
   MetaType only, whatever bases the PLAN data lists. Kept here, not in the PLAN data, so that the data of the sets already
   imported stays the identity of their content. The V8 run (24 view sets, disposable repository) read back every
   entry below again with the same values, and measured the ones marked V8 for the first time. */
var MEASURED_ELEMENT = {
  "ArchiMate3::ArchiMate_Grouping": { base: "Boundary", metaType: "Grouping" },
  "ArchiMate3::ArchiMate_BusinessObject": { base: "Class", metaType: "BusinessObject" },
  "ArchiMate3::ArchiMate_DataObject": { base: "Class", metaType: "DataObject" },
  "ArchiMate3::ArchiMate_Gap": { base: "Class", metaType: "Gap" },
  "ArchiMate3::ArchiMate_Assessment": { base: "Class", metaType: "Assessment" },
  "ArchiMate3::ArchiMate_Principle": { base: "Class", metaType: "Principle" },
  "ArchiMate3::ArchiMate_Constraint": { base: "Class", metaType: "Constraint" },
  "ArchiMate3::ArchiMate_Contract": { base: "Class", metaType: "Contract" },
  "ArchiMate3::ArchiMate_ApplicationComponent": { base: "Component", metaType: "ApplicationComponent" },
  "ArchiMate3::ArchiMate_ApplicationFunction": { base: "Activity", metaType: "ApplicationFunction" },
  "ArchiMate3::ArchiMate_ApplicationInterface": { base: "Interface", metaType: "ApplicationInterface" },
  "ArchiMate3::ArchiMate_Plateau": { base: "Class", metaType: "Plateau" },
  "ArchiMate3::ArchiMate_WorkPackage": { base: "Class", metaType: "WorkPackage" },
  "ArchiMate3::ArchiMate_Deliverable": { base: "Class", metaType: "Deliverable" },
  "ArchiMate3::ArchiMate_ImplementationEvent": { base: "Activity", metaType: "ImplementationEvent" },
  /* measured on EA 17.1 (V8, 2026-12-15): the fourteen types added for the V8 view sets */
  "ArchiMate3::ArchiMate_BusinessProcess": { base: "Activity", metaType: "BusinessProcess" },
  "ArchiMate3::ArchiMate_BusinessFunction": { base: "Activity", metaType: "BusinessFunction" },
  "ArchiMate3::ArchiMate_BusinessService": { base: "Activity", metaType: "BusinessService" },
  "ArchiMate3::ArchiMate_ValueStream": { base: "Activity", metaType: "ValueStream" },
  "ArchiMate3::ArchiMate_BusinessInterface": { base: "Interface", metaType: "BusinessInterface" },
  "ArchiMate3::ArchiMate_BusinessActor": { base: "Class", metaType: "BusinessActor" },
  "ArchiMate3::ArchiMate_BusinessRole": { base: "Class", metaType: "BusinessRole" },
  "ArchiMate3::ArchiMate_BusinessCollaboration": { base: "Class", metaType: "BusinessCollaboration" },
  "ArchiMate3::ArchiMate_Capability": { base: "Class", metaType: "Capability" },
  "ArchiMate3::ArchiMate_Value": { base: "Class", metaType: "Value" },
  "ArchiMate3::ArchiMate_Driver": { base: "Class", metaType: "Driver" },
  "ArchiMate3::ArchiMate_Stakeholder": { base: "Class", metaType: "Stakeholder" },
  "ArchiMate3::ArchiMate_Goal": { base: "Class", metaType: "Goal" },
  "ArchiMate3::ArchiMate_Outcome": { base: "Class", metaType: "Outcome" }
};
var MEASURED_CONNECTOR = {
  "ArchiMate3::ArchiMate_Association": { base: "Association", metaType: "Association" },
  "ArchiMate3::ArchiMate_Realization": { base: "Dependency", metaType: "Realization" },
  "ArchiMate3::ArchiMate_Specialization": { base: "Generalization", metaType: "Specialization" },
  "ArchiMate3::ArchiMate_Access": { base: "Dependency", metaType: "Access" },
  "ArchiMate3::ArchiMate_Flow": { base: "ControlFlow", metaType: "Flow" },
  "ArchiMate3::ArchiMate_Composition": { base: "Association", metaType: "Composition" },
  "ArchiMate3::ArchiMate_Aggregation": { base: "Association", metaType: "Aggregation" },
  "ArchiMate3::ArchiMate_Serving": { base: "Association", metaType: "Serving" },
  "ArchiMate3::ArchiMate_Triggering": { base: "ControlFlow", metaType: "Triggering" },
  /* measured on EA 17.1 (V8, 2026-12-15) */
  "ArchiMate3::ArchiMate_Assignment": { base: "Association", metaType: "Assignment" },
  "ArchiMate3::ArchiMate_Influence": { base: "ControlFlow", metaType: "Influence" }
};
/* UNMEASURED: every other type (plain UML, and any ArchiMate3 type not in the tables above: since V8 none of the
   contract, Representation outside it) keeps the tolerant check: any UML base the PLAN data lists, the MetaType not
   compared. */
function measuredElement(m) { return has.call(MEASURED_ELEMENT, m.eaType) ? MEASURED_ELEMENT[m.eaType] : null; }
function measuredConnector(want) { return want.stereotype !== "" && has.call(MEASURED_CONNECTOR, want.eaType) ? MEASURED_CONNECTOR[want.eaType] : null; }
function connectorBases(want) {
  var k, all = [], meas = measuredConnector(want);
  if (meas) { return [meas.base]; }
  for (k = 0; k < want.base.length; k++) { all.push(want.base[k]); }
  return all;
}
/* A property read from EA, "" when absent or unreadable: what the messages show of the object read. */
function prop(o, name) { try { return str(o[name]); } catch (eP) { return "(unreadable)"; } }
function readText(o, ends) {
  var t = "read Type '" + prop(o, "Type") + "', Stereotype '" + prop(o, "Stereotype") + "', FQStereotype '" + prop(o, "FQStereotype") +
    "', StereotypeEx '" + prop(o, "StereotypeEx") + "', MetaType '" + prop(o, "MetaType") + "'";
  if (ends) {
    try { t += ", ends aggregation " + str(o.ClientEnd.Aggregation) + " / " + str(o.SupplierEnd.Aggregation); } catch (eA) { t += ", ends aggregation (unreadable)"; }
  }
  return t;
}
/* An element is the one of the plan when its base (and, measured, its MetaType) and its short stereotype agree; a profile
   element (creation type <Profile>::<Stereotype>, measured or not) also needs its qualified stereotype to be exactly that
   creation type: the same short stereotype and MetaType from another profile is not the plan's. Plain UML: no FQStereotype. */
function elementMatches(el, m) {
  var meas = measuredElement(m), okBase = meas ? str(el.Type) === meas.base && str(el.MetaType) === meas.metaType : str(el.Type) === m.base;
  if (!okBase || str(el.Stereotype) !== m.readStereotype) { return false; }
  return m.eaType.indexOf("::") > 0 ? str(el.FQStereotype) === m.eaType : true;
}
/* What a type error says is expected: the measured base and MetaType, or, for a profile type, that it is unmeasured. */
function elementText(m) {
  var meas = measuredElement(m), fq = m.eaType.indexOf("::") > 0 ? ", FQStereotype '" + m.eaType + "'" : "";
  if (meas) { return meas.base + ", Stereotype '" + m.readStereotype + "'" + fq + ", MetaType '" + meas.metaType + "' (measured on EA 17.1)"; }
  return m.base + ", Stereotype '" + m.readStereotype + "'" + fq + (fq ? " (unmeasured on EA 17.1)" : "");
}
/* Read and expected, for a connector that is not the one of the plan. The ends' aggregation is compared for plain UML
   only (it makes an aggregation or a composition); for a profile connector it is shown, not compared. */
function typeText(con, want) {
  var meas = measuredConnector(want);
  return readText(con, true) + "; expected Type " + connectorBases(want).join(" or ") + (want.stereotype !== ""
    ? ", Stereotype '" + want.stereotype + "', FQStereotype '" + want.eaType + "'" +
      (meas ? ", MetaType '" + meas.metaType + "' (measured on EA 17.1; ends not compared)" : " (unmeasured on EA 17.1; ends not compared)")
    : ", no stereotype, ends aggregation " + want.srcAgg + " / " + want.dstAgg);
}
/* Measurements: one INFO line per distinct (kind, creation type, Type, Stereotype, MetaType) read back. */
var measured = {}, measuredKeys = [];
function measure(kind, eaType, o) {
  var key = kind + " " + eaType + ": Type '" + prop(o, "Type") + "', Stereotype '" + prop(o, "Stereotype") + "', MetaType '" + prop(o, "MetaType") + "'";
  if (get(measured, key) === null) { measuredKeys.push(key); put(measured, key, 0); }
  put(measured, key, get(measured, key) + 1);
}
/* Notes are content (annotations, folded tags, foreign-key targets): compared once line ends are normalised. */
function lf(v) { return str(v).replace(/\r\n?/g, "\n"); }
/* Names of the tagged values of a created object other than engram_id and the tolerated profile ones. */
function strayTags(owner) {
  var k, j, name, known, found = [], tvs = owner.TaggedValues, n = count(tvs);
  for (k = 0; k < n; k++) {
    name = str(tvs.GetAt(k).Name);
    known = name === "engram_id";
    for (j = 0; j < CFG.profileTags.length; j++) { if (CFG.profileTags[j] === name) { known = true; } }
    if (!known) { found.push(name); }
  }
  return found;
}
/* The root package must carry its provenance tagged values and nothing else, each exactly once. Read through a fresh object. */
function checkRootTags(packageId) {
  var i, values, pe = packageElement(Repository.GetPackageByID(packageId)), total;
  if (!pe) { throw new Error("the root package has no element to carry engram_entry / engram_fingerprint"); }
  total = count(pe.TaggedValues);
  if (total !== PLAN.rootTags.length) { throw new Error("the root package carries " + total + " tagged value(s), exactly " + PLAN.rootTags.length + " expected"); }
  for (i = 0; i < PLAN.rootTags.length; i++) {
    values = tagValues(pe, PLAN.rootTags[i][0]);
    if (values.length !== 1 || values[0] !== PLAN.rootTags[i][1]) { throw new Error("root tagged value " + PLAN.rootTags[i][0] + " not persisted exactly once with its value"); }
  }
}

/* ---- Preflight: everything that can refuse the import is decided here, before anything is created. ---- */

/* Every package carrying engram_entry (a engram-sparx import root), in the subtree of pkgObj. Any read failure propagates. */
function scanRoots(pkgObj, visited, roots) {
  var k, n, pe, entries, created;
  if (get(visited, pkgObj.PackageID)) { return; }
  put(visited, pkgObj.PackageID, true);
  pe = packageElement(pkgObj);
  if (pe) {
    entries = tagValues(pe, "engram_entry");
    if (entries.length) {
      created = "";
      try { created = str(pkgObj.Created); } catch (e) { created = ""; } /* shown in messages only */
      roots.push({ pkg: pkgObj, entries: entries, prints: tagValues(pe, "engram_fingerprint"), total: count(pe.TaggedValues), name: str(pkgObj.Name), created: created });
    }
  }
  n = count(pkgObj.Packages);
  for (k = 0; k < n; k++) { scanRoots(pkgObj.Packages.GetAt(k), visited, roots); }
}
function describe(list) {
  var k, parts = [];
  for (k = 0; k < list.length; k++) {
    parts.push("'" + list[k].name + "' (created " + (list[k].created === "" ? "unknown" : list[k].created) + ", fingerprint " +
      (list[k].prints.length ? list[k].prints.join(" + ") : "none") + ")");
  }
  return parts.length ? parts.join("; ") : "none";
}
function holds(list, value) {
  var k;
  for (k = 0; k < list.length; k++) { if (list[k] === value) { return true; } }
  return false;
}
/* engram_id -> elements, and every element, inside one import root; nested import roots belong to another import and are skipped. */
function indexRoot(pkgObj, index, all, isTop) {
  var k, j, n, el, values, pe;
  if (!isTop) {
    pe = packageElement(pkgObj);
    if (pe && tagValues(pe, "engram_entry").length) { return; }
  }
  n = count(pkgObj.Elements);
  for (k = 0; k < n; k++) {
    el = pkgObj.Elements.GetAt(k);
    all.push(el);
    values = tagValues(el, "engram_id");
    for (j = 0; j < values.length; j++) {
      if (!get(index, values[j])) { put(index, values[j], []); }
      get(index, values[j]).push({ el: el, ids: values.length });
    }
  }
  n = count(pkgObj.Packages);
  for (k = 0; k < n; k++) { indexRoot(pkgObj.Packages.GetAt(k), index, all, false); }
}
/* engram_id -> connectors whose two ends are elements of the root: the connectors that import owns. A link that
   another import attached to one of these elements has an end elsewhere and is not part of this identity space. */
function indexConnectors(all) {
  var k, j, i, n, con, values, inRoot = {}, seen = {}, index = {};
  for (k = 0; k < all.length; k++) { put(inRoot, all[k].ElementID, true); }
  for (k = 0; k < all.length; k++) {
    n = count(all[k].Connectors);
    for (j = 0; j < n; j++) {
      con = all[k].Connectors.GetAt(j);
      if (get(seen, con.ConnectorID)) { continue; } /* EA lists a connector on both its ends */
      put(seen, con.ConnectorID, true);
      if (!get(inRoot, con.ClientID) || !get(inRoot, con.SupplierID)) { continue; }
      values = tagValues(con, "engram_id");
      for (i = 0; i < values.length; i++) {
        if (!get(index, values[i])) { put(index, values[i], []); }
        get(index, values[i]).push({ con: con, ids: values.length });
      }
    }
  }
  return index;
}
function preflight(parent, elById, elIdById, conIdById) {
  var i, j, n, c, need, roots = [], visited = {}, same, match, index, all, r, hits, rc, src, dst, con, found, links = {};
  var nothing = " Nothing was created.";
  var refEntry = {};
  for (i = 0; i < PLAN.refs.length; i++) { put(refEntry, PLAN.refs[i].id, PLAN.refs[i].entry); }
  /* R-B: a new connector between two referenced elements would survive the deletion of the dated package. */
  for (i = 0; i < PLAN.connectors.length; i++) {
    c = PLAN.connectors[i];
    if (get(refEntry, c.src) && get(refEntry, c.dst)) {
      throw new Error("PREFLIGHT REFUSED: new connector " + c.id + " links two referenced elements (" + c.src + ", " + c.dst +
        "); a link between elements of a referenced entry must come from that entry's own file." + nothing);
    }
  }
  /* A referenced connector belongs to the entry that owns both its ends: it is looked up between two elements of that root. */
  for (i = 0; i < PLAN.refConnectors.length; i++) {
    rc = PLAN.refConnectors[i];
    if (get(refEntry, rc.src) !== rc.entry || get(refEntry, rc.dst) !== rc.entry) {
      throw new Error("PREFLIGHT REFUSED: referenced connector " + rc.id + " is declared in " + rc.entry + " but its ends (" + rc.src + ", " +
        rc.dst + ") are not both referenced elements of that entry." + nothing);
    }
  }
  if (!PLAN.needs.length) {
    if (PLAN.refs.length) { throw new Error("PREFLIGHT REFUSED: referenced elements without a referenced entry." + nothing); }
    return;
  }
  for (i = 0; i < PLAN.refs.length; i++) {
    found = false;
    for (j = 0; j < PLAN.needs.length; j++) { if (PLAN.needs[j].entry === PLAN.refs[i].entry) { found = true; } }
    if (!found) { throw new Error("PREFLIGHT REFUSED: referenced element " + PLAN.refs[i].id + " belongs to " + PLAN.refs[i].entry + ", which is not a referenced entry." + nothing); }
  }
  /* The selected package first, then every model: one pass, each package visited once. */
  scanRoots(parent, visited, roots);
  n = count(Repository.Models);
  for (i = 0; i < n; i++) { scanRoots(Repository.Models.GetAt(i), visited, roots); }
  for (i = 0; i < PLAN.needs.length; i++) {
    need = PLAN.needs[i];
    same = []; match = [];
    for (j = 0; j < roots.length; j++) {
      if (!holds(roots[j].entries, need.entry)) { continue; }
      same.push(roots[j]);
      /* Provenance is one engram_entry and one engram_fingerprint: anything else cannot be told apart, never guessed. */
      if (roots[j].entries.length !== 1 || roots[j].prints.length !== 1 || roots[j].total !== 2) {
        throw new Error("PREREQUISITE AMBIGUOUS: the package '" + roots[j].name + "' carries " + roots[j].entries.length + " engram_entry and " +
          roots[j].prints.length + " engram_fingerprint among " + roots[j].total + " tagged values; exactly one of each and nothing else identifies an import of " + need.entry +
          ". Delete that package, run " + need.file + " again, then this file." + nothing);
      }
      if (roots[j].prints[0] === need.fingerprint) { match.push(roots[j]); }
    }
    if (match.length === 0) {
      throw new Error("PREREQUISITE MISSING: no import of " + need.entry + " with fingerprint " + need.fingerprint +
        " in this repository. Imports of " + need.entry + " found: " + describe(same) + ". Run " + need.file +
        " (the one delivered with this file) first, then run this file again." + nothing);
    }
    if (match.length > 1) {
      throw new Error("PREREQUISITE AMBIGUOUS: " + match.length + " imports of " + need.entry + " with fingerprint " + need.fingerprint +
        ": " + describe(match) + ". Keep exactly one (delete the others), then run this file again." + nothing);
    }
    index = {}; all = [];
    indexRoot(match[0].pkg, index, all, true);
    put(links, need.entry, indexConnectors(all));
    for (j = 0; j < PLAN.refs.length; j++) {
      r = PLAN.refs[j];
      if (r.entry !== need.entry) { continue; }
      hits = get(index, r.key);
      if (!hits || hits.length === 0) {
        throw new Error("PREREQUISITE MISSING: the import " + describe(match) + " has no element with engram_id " + r.key +
          " (incomplete import?). Delete it, run " + need.file + " again, then this file." + nothing);
      }
      if (hits.length > 1 || hits[0].ids !== 1) {
        throw new Error("PREREQUISITE AMBIGUOUS: the import " + describe(match) + " has " + hits.length + " elements with engram_id " +
          r.key + (hits[0].ids !== 1 ? " (one of them carries " + hits[0].ids + " engram_id tagged values)" : "") + ". Delete it, run " +
          need.file + " again, then this file." + nothing);
      }
      put(elById, r.id, hits[0].el);
      put(elIdById, r.id, hits[0].el.ElementID);
    }
    out("engram-sparx: prerequisite " + need.entry + " = " + describe(match));
  }
  /* Referenced connectors: among the connectors of the owner's root only, one identity, then direction and type. */
  for (i = 0; i < PLAN.refConnectors.length; i++) {
    rc = PLAN.refConnectors[i];
    src = get(elById, rc.src); dst = get(elById, rc.dst);
    found = get(get(links, rc.entry), rc.key);
    if (!found || found.length !== 1) {
      throw new Error("PREREQUISITE " + (found ? "AMBIGUOUS" : "MISSING") + ": connector " + rc.id + " of " + rc.entry + " found " +
        (found ? found.length : 0) + " time(s) in the import found (incomplete or edited import?)." + nothing);
    }
    con = found[0].con;
    if (found[0].ids !== 1) {
      throw new Error("PREREQUISITE AMBIGUOUS: connector " + rc.id + " of " + rc.entry + " carries " + found[0].ids + " engram_id tagged values in the import found." + nothing);
    }
    if (con.ClientID !== src.ElementID || con.SupplierID !== dst.ElementID) {
      throw new Error("PREREQUISITE MISSING: connector " + rc.id + " of " + rc.entry + " does not run from " + rc.src + " to " + rc.dst +
        " in the import found." + nothing);
    }
    if (!typeMatches(con, rc)) {
      throw new Error("PREREQUISITE MISSING: connector " + rc.id + " of " + rc.entry + " is not a " + rc.eaType + " in the import found: " + typeText(con, rc) + "." + nothing);
    }
    put(conIdById, rc.id, con.ConnectorID);
  }
  made.refElements = PLAN.refs.length;
  made.refConnectors = PLAN.refConnectors.length;
  out("engram-sparx: " + made.refElements + " element(s) and " + made.refConnectors + " connector(s) referenced, not re-created");
}

/* ---- Read-back: through fresh objects, what the repository holds under the root must be what the plan says. ----
   Used after a build, and by the verify-only mode on an existing import (verifying: the root package notes may then
   carry a result written by the builder above its own notes). */
function readBack(rootPkgId, pkgById, elIdById, conIdById, dgIdById, hiddenById, verifying) {
  var i, j, k, n, m, el, ids, stray, byName, at, a, c, con, g, dg, shown, dl, o, dob, off, sign, plain, inverted, rootEls = [];
  try {
    var seen = { packages: 0, elements: 0, diagrams: 0 };
    var walk = function (pkgObj) {
      var k, n;
      seen.packages++;
      n = count(pkgObj.Elements);
      seen.elements += n;
      for (k = 0; k < n; k++) { rootEls.push(pkgObj.Elements.GetAt(k)); }
      seen.diagrams += count(pkgObj.Diagrams);
      n = count(pkgObj.Packages);
      for (k = 0; k < n; k++) { walk(pkgObj.Packages.GetAt(k)); }
    };
    var fresh = Repository.GetPackageByID(rootPkgId);
    walk(fresh);
    out("engram-sparx: read back: packages=" + seen.packages + " elements=" + seen.elements + " diagrams=" + seen.diagrams);
    if (seen.elements !== PLAN.expect.elements || seen.diagrams !== PLAN.expect.diagrams || seen.packages !== PLAN.expect.packages) {
      throw new Error("the new root holds " + seen.packages + " packages, " + seen.elements + " elements, " + seen.diagrams + " diagrams");
    }
    checkRootTags(rootPkgId);
    if (!(lf(fresh.Notes) === lf(PLAN.notes) || (verifying && reportedNotes(fresh.Notes)))) { fail("readback", "root package", "notes not persisted"); }
    for (i = 0; i < PLAN.elements.length; i++) {
      m = PLAN.elements[i];
      if (!get(elIdById, m.id)) { continue; } /* already reported */
      el = Repository.GetElementByID(get(elIdById, m.id));
      if (str(el.Name) !== m.name) { fail("readback", m.id, "name not persisted"); }
      k = homeId(rootPkgId, pkgById, m.pkg);
      if (k && Number(el.PackageID) !== Number(k)) { fail("readback", m.id, "is in the package " + str(el.PackageID) + ", expected " + (m.pkg === null ? "the root package" : m.pkg) + " (" + k + ")"); }
      if (lf(el.Notes) !== lf(m.notes)) { fail("readback", m.id, "notes not persisted"); }
      if (m.eaType.indexOf("::") > 0) { measure("element", m.eaType, el); }
      if (!elementMatches(el, m)) {
        fail("readback", m.id, "is not the " + m.eaType + " of the plan: " + readText(el, false) + "; expected Type " + elementText(m));
      }
      ids = tagValues(el, "engram_id");
      if (ids.length !== m.tags.length || (m.tags.length && ids[0] !== m.tags[0][1])) { fail("readback", m.id, "engram_id not persisted exactly once with its value"); }
      stray = strayTags(el);
      if (stray.length) { fail("readback", m.id, "carries tagged value(s) other than engram_id: " + stray.join(", ")); }
      n = count(el.Attributes);
      if (n !== m.attrs.length) { fail("readback", m.id, "holds " + n + " attributes, expected " + m.attrs.length); }
      byName = {};
      for (j = 0; j < n; j++) { at = el.Attributes.GetAt(j); put(byName, str(at.Name), at); }
      for (j = 0; j < m.attrs.length; j++) {
        a = m.attrs[j];
        at = get(byName, a.name);
        if (!at) { fail("readback", m.id + "." + a.name, "attribute not persisted"); continue; }
        if (str(at.Type) !== a.type) { fail("readback", m.id + "." + a.name, "type not persisted"); }
        if (lf(at.Notes) !== lf(a.notes)) { fail("readback", m.id + "." + a.name, "notes not persisted"); }
        if (m.columnFlags) {
          if (!!at.IsOrdered !== a.pk || !!at.IsCollection !== a.fk || !!at.AllowDuplicates !== !a.nullable) { fail("readback", m.id + "." + a.name, "column flags not persisted"); }
        } else {
          if (str(at.LowerBound) !== (a.nullable ? "0" : "1") || str(at.UpperBound) !== "1") { fail("readback", m.id + "." + a.name, "bounds not persisted"); }
          /* EA may keep a list of stereotypes in StereotypeEx and the first one only in Stereotype. */
          if (str(at.Stereotype) !== a.stereotype && str(at.StereotypeEx) !== a.stereotype) { fail("readback", m.id + "." + a.name, "PK / FK stereotype not persisted"); }
        }
      }
    }
    for (i = 0; i < PLAN.connectors.length; i++) {
      c = PLAN.connectors[i];
      if (!get(conIdById, c.id)) { continue; }
      con = Repository.GetConnectorByID(get(conIdById, c.id));
      if (con.ClientID !== get(elIdById, c.src) || con.SupplierID !== get(elIdById, c.dst)) { fail("readback", c.id, "ends differ from the plan"); }
      if (c.eaType.indexOf("::") > 0) { measure("connector", c.eaType, con); }
      if (!typeMatches(con, c)) { fail("readback", c.id, "is not the " + c.eaType + " of the plan: " + typeText(con, c)); }
      if (lf(con.Notes) !== lf(c.notes)) { fail("readback", c.id, "notes not persisted"); }
      if (str(con.ClientEnd.Cardinality) !== c.sc || str(con.SupplierEnd.Cardinality) !== c.tc) { fail("readback", c.id, "multiplicities not persisted"); }
      ids = tagValues(con, "engram_id");
      if (ids.length !== c.tags.length || (c.tags.length && ids[0] !== c.tags[0][1])) { fail("readback", c.id, "engram_id not persisted exactly once with its value"); }
      stray = strayTags(con);
      if (stray.length) { fail("readback", c.id, "carries tagged value(s) other than engram_id: " + stray.join(", ")); }
    }
    for (i = 0; i < PLAN.diagrams.length; i++) {
      g = PLAN.diagrams[i];
      if (!get(dgIdById, g.id)) { continue; }
      dg = Repository.GetDiagramByID(get(dgIdById, g.id));
      k = homeId(rootPkgId, pkgById, g.pkg);
      if (k && Number(dg.PackageID) !== Number(k)) { fail("readback", g.id, "is in the package " + str(dg.PackageID) + ", expected " + (g.pkg === null ? "the root package" : g.pkg) + " (" + k + ")"); }
      n = count(dg.DiagramObjects);
      if (n !== g.objects.length) { fail("readback", g.id, "holds " + n + " objects, expected " + g.objects.length); }
      shown = {}; byName = {};
      for (j = 0; j < n; j++) { dob = dg.DiagramObjects.GetAt(j); k = dob.ElementID; put(shown, k, (get(shown, k) || 0) + 1); put(byName, k, dob); }
      off = []; sign = "";
      for (j = 0; j < g.objects.length; j++) {
        o = g.objects[j];
        k = get(elIdById, o.e);
        if (k && get(shown, k) !== 1) { fail("readback", g.id + "/" + o.e, "is on the diagram " + (get(shown, k) || 0) + " time(s), expected once"); continue; }
        /* Bounds: cosmetic, a warning. left and right as planned; top and bottom either as planned or both with the
           inverted sign (EA stores them negative: documented, not measured on EA 17.1), one convention for the whole
           diagram, set by its first object that matches one. */
        dob = k ? get(byName, k) : null;
        if (!dob) { continue; }
        plain = Number(dob.top) === o.t && Number(dob.bottom) === o.b;
        inverted = Number(dob.top) === -o.t && Number(dob.bottom) === -o.b;
        if (sign === "" && plain !== inverted) { sign = plain ? "plain" : "inverted"; }
        if (Number(dob.left) !== o.l || Number(dob.right) !== o.r || !(sign === "plain" ? plain : sign === "inverted" ? inverted : plain || inverted)) {
          off.push(o.e + " at l=" + str(dob.left) + ";r=" + str(dob.right) + ";t=" + str(dob.top) + ";b=" + str(dob.bottom) + "; planned l=" + o.l + ";r=" + o.r + ";t=" + o.t + ";b=" + o.b +
            (sign === "" ? "" : " (top and bottom " + (sign === "plain" ? "as planned" : "with the inverted sign") + " on this diagram)"));
        }
      }
      if (off.length) { warn("readback", g.id, off.length + " object(s) not at the bounds of the plan (cosmetic); first: " + off[0]); }
      if (g.styleKey && str(dg.StyleEx).indexOf(g.styleKey + "=" + g.styleValue + ";") < 0) { fail("readback", g.id, g.styleKey + " not persisted"); }
      /* Hidden links are cosmetic: a link that did not stay hidden is a warning. */
      shown = {};
      n = count(dg.DiagramLinks);
      for (j = 0; j < n; j++) { dl = dg.DiagramLinks.GetAt(j); if (dl.IsHidden) { put(shown, dl.ConnectorID, true); } }
      for (j = 0; j < get(hiddenById, g.id).length; j++) {
        if (!get(shown, get(hiddenById, g.id)[j])) { warn("readback", g.id, "connector " + get(hiddenById, g.id)[j] + " is not hidden on the diagram"); made.hiddenLinks--; }
      }
    }
    inventory(rootPkgId, rootEls, conIdById);
  } catch (e17) { fail("readback", "repository", e17); }
  for (var q = 0; q < measuredKeys.length; q++) { out("INFO [measure] " + measuredKeys[q] + " (" + get(measured, measuredKeys[q]) + ")"); }
}

/* The PackageID a plan package id stands for: the root for null; 0 when that package was not created or found. */
function homeId(rootPkgId, pkgById, id) {
  if (id === null) { return rootPkgId; }
  return get(pkgById, id) ? get(pkgById, id).PackageID : 0;
}
/* Element id -> entry, for the elements of every import root other than this one. */
function importOwners(rootPkgId) {
  var i, j, n, roots = [], visited = {}, list, owners = {};
  n = count(Repository.Models);
  for (i = 0; i < n; i++) { scanRoots(Repository.Models.GetAt(i), visited, roots); }
  for (i = 0; i < roots.length; i++) {
    if (roots[i].pkg.PackageID === rootPkgId || roots[i].entries.length !== 1) { continue; }
    list = [];
    indexRoot(roots[i].pkg, {}, list, true);
    for (j = 0; j < list.length; j++) { put(owners, list[j].ElementID, roots[i].entries[0]); }
  }
  return owners;
}
function conText(con) {
  var ids = tagValues(con, "engram_id");
  return "connector " + str(con.ConnectorID) + " '" + str(con.Name) + "' (" + str(con.Type) + ", engram_id " + (ids.length ? ids.join(" + ") : "none") +
    ") from element " + str(con.ClientID) + " to element " + str(con.SupplierID);
}
/* Connector inventory of an import: every connector with an end on one of its elements is a connector of the plan,
   or a connector that a DEPENDENT plan given to the verifier declares (dependents, set by the verify-only mode): that
   plan requires this entry with this fingerprint, its import is in the repository with its own fingerprint, and it
   declares that connector - identity and both ends - between an element of its import and one of this import.
   Anything else is an error: an extra link inside the import, a link to content outside any import, a link to another
   import that no given dependent plan declares (unverifiable). An engram_id is carried by one connector only among all
   the connectors with an end in the import, those declared by a dependent apart. */
var dependents = [];
var declaredUsed = {};
function inventory(rootPkgId, rootEls, conIdById) {
  var i, j, k, con, values, other, ext = null, planned = {}, mine = {}, tagged = {}, cons = connectorsOf(rootEls), exempt = {}, declared = 0;
  for (i = 0; i < PLAN.connectors.length; i++) { k = get(conIdById, PLAN.connectors[i].id); if (k) { put(planned, k, true); } }
  for (i = 0; i < rootEls.length; i++) { put(mine, rootEls[i].ElementID, true); }
  for (i = 0; i < cons.length; i++) {
    con = cons[i];
    if (get(planned, con.ConnectorID) || (get(mine, con.ClientID) && get(mine, con.SupplierID))) { continue; }
    k = declaredBy(con, rootEls);
    if (k) { put(exempt, con.ConnectorID, k); declared++; }
  }
  for (i = 0; i < cons.length; i++) {
    con = cons[i];
    if (get(exempt, con.ConnectorID)) { continue; }
    values = tagValues(con, "engram_id");
    for (j = 0; j < values.length; j++) { put(tagged, values[j], (get(tagged, values[j]) || 0) + 1); }
    if (get(planned, con.ConnectorID)) { continue; }
    if (get(mine, con.ClientID) && get(mine, con.SupplierID)) { fail("readback", "inventory", conText(con) + ": not a connector of the plan, between two elements of the import"); continue; }
    if (ext === null) { ext = importOwners(rootPkgId); }
    other = get(mine, con.ClientID) ? con.SupplierID : con.ClientID;
    k = get(ext, other);
    fail("readback", "inventory", conText(con) + ": not a connector of the plan, to an element " + (!k ? "outside any import" : "of " + k +
      (needed(k) ? ", which this import references" : ", declared by no dependent plan given to the verifier (unverifiable)")));
  }
  for (i = 0; i < PLAN.connectors.length; i++) {
    if (PLAN.connectors[i].link || !get(conIdById, PLAN.connectors[i].id)) { continue; }
    k = get(tagged, PLAN.connectors[i].tags[0][1]) || 0;
    if (k > 1) { fail("readback", PLAN.connectors[i].id, "engram_id " + PLAN.connectors[i].tags[0][1] + " carried by " + k + " connectors with an end in the import"); }
  }
  if (declared) { out("engram-sparx: " + declared + " connector(s) declared by the dependent plan(s) given, left out of the comparison"); }
}
/* The entry of the given dependent whose plan declares this connector, or "". A declaration - its two ends and its
   identity - proves one repository connector only, whichever dependent declares it (declaredUsed). */
function declaredBy(con, rootEls) {
  var i, j, d, dc, ours, values;
  for (i = 0; i < dependents.length; i++) {
    d = dependents[i];
    if (!d.links) { d.links = declaredLinks(d, rootEls); }
    for (j = 0; j < d.links.length; j++) {
      dc = d.links[j];
      if (get(declaredUsed, dc.decl) || con.ClientID !== dc.src || con.SupplierID !== dc.dst) { continue; }
      values = tagValues(con, "engram_id");
      ours = dc.link ? str(con.Type) === "NoteLink" && values.length === 0 : values.length === 1 && values[0] === dc.key;
      if (ours) { put(declaredUsed, dc.decl, true); return d.plan.entry; }
    }
  }
  return "";
}
/* The connectors a dependent plan declares between an element of its import and one of this import, ends resolved. */
function declaredLinks(d, rootEls) {
  var i, j, k, c, src, dst, theirs = {}, list = [], ourIds = {}, values, found = [];
  for (i = 0; i < rootEls.length; i++) {
    values = tagValues(rootEls[i], "engram_id");
    if (values.length === 1) { put(ourIds, values[0], get(ourIds, values[0]) === null ? rootEls[i].ElementID : -1); }
  }
  indexRoot(d.pkg, theirs, list, true);
  var end = function (id) {
    var n, hits;
    for (n = 0; n < d.plan.refs.length; n++) {
      if (d.plan.refs[n].id === id) { return d.plan.refs[n].entry === PLAN.entry && get(ourIds, d.plan.refs[n].key) > 0 ? { id: get(ourIds, d.plan.refs[n].key), ours: true } : null; }
    }
    for (n = 0; n < d.plan.elements.length; n++) {
      if (d.plan.elements[n].id === id) {
        hits = get(theirs, d.plan.elements[n].tags[0][1]);
        return hits && hits.length === 1 && hits[0].ids === 1 ? { id: hits[0].el.ElementID, ours: false } : null;
      }
    }
    return null;
  };
  for (i = 0; i < d.plan.connectors.length; i++) {
    c = d.plan.connectors[i];
    src = end(c.src); dst = end(c.dst);
    if (src && dst && src.ours !== dst.ours) { found.push({ src: src.id, dst: dst.id, link: c.link, key: c.link ? "" : c.tags[0][1],
      decl: src.id + ">" + dst.id + ">" + (c.link ? "note link" : "engram_id " + c.tags[0][1]) }); }
  }
  return found;
}
/* The PLAN data of a dependent builder file given to the verifier, read as data by a strict JSON parser: nothing of
   the file is ever evaluated. The file is one of the delivery, verified by its SHA-256 like any builder before use. */
function dependentPlan(path) {
  var t, at, end, d;
  t = String(new COMObject("Scripting.FileSystemObject").OpenTextFile(path, 1).ReadAll()).replace(/\r\n?/g, "\n");
  if (t.indexOf("/* engram-sparx builder for Sparx Enterprise Architect") !== 0) { throw new Error(path + " is not a engram-sparx builder"); }
  at = t.indexOf("\nvar PLAN = ");
  end = at < 0 ? -1 : t.indexOf("\n};\n", at);
  if (end < 0) { throw new Error(path + ": no PLAN literal"); }
  try { d = parseJson(t.slice(at + 12, end + 2)); } catch (eJ) { throw new Error(path + ": the PLAN literal is not JSON data (" + text(eJ) + ")"); }
  if (!d || typeof d.entry !== "string" || !d.rootTags || !d.needs || !d.refs || !d.elements || !d.connectors) { throw new Error(path + ": not the PLAN of a engram-sparx builder"); }
  return d;
}
/* Strict JSON (RFC 8259) by recursive descent: objects, arrays, strings with their escapes, numbers of the JSON
   grammar, true, false, null, whitespace, nothing after the value; a duplicate or "__proto__" key is refused. */
function parseJson(text) {
  var s = String(text), at = 0;
  var bad = function (why) { throw new Error(why + " at character " + at); };
  var ws = function () {
    var c;
    while (at < s.length) { c = s.charAt(at); if (c === " " || c === "\t" || c === "\n" || c === "\r") { at++; } else { return; } }
  };
  var digits = function () { var from = at; while (at < s.length && s.charAt(at) >= "0" && s.charAt(at) <= "9") { at++; } if (at === from) { bad("digit expected"); } };
  var number = function () {
    var from = at;
    if (s.charAt(at) === "-") { at++; }
    if (s.charAt(at) === "0") { at++; } else { digits(); }
    if (s.charAt(at) === ".") { at++; digits(); }
    if (s.charAt(at) === "e" || s.charAt(at) === "E") { at++; if (s.charAt(at) === "+" || s.charAt(at) === "-") { at++; } digits(); }
    return Number(s.slice(from, at));
  };
  var string = function () {
    var r = "", c, h;
    at++;
    for (;;) {
      if (at >= s.length) { bad("unterminated string"); }
      c = s.charAt(at++);
      if (c === "\"") { return r; }
      if (c < " ") { bad("control character in a string"); }
      if (c !== "\\") { r += c; continue; }
      c = s.charAt(at++);
      if (c === "\"" || c === "\\" || c === "/") { r += c; }
      else if (c === "b") { r += "\b"; } else if (c === "f") { r += "\f"; } else if (c === "n") { r += "\n"; }
      else if (c === "r") { r += "\r"; } else if (c === "t") { r += "\t"; }
      else if (c === "u") { h = s.substr(at, 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) { bad("bad unicode escape"); } r += String.fromCharCode(parseInt(h, 16)); at += 4; }
      else { bad("bad escape"); }
    }
  };
  var value = function () {
    var c, o, k, a;
    ws();
    c = s.charAt(at);
    if (c === "{") {
      o = {}; at++; ws();
      if (s.charAt(at) === "}") { at++; return o; }
      for (;;) {
        ws();
        if (s.charAt(at) !== "\"") { bad("key expected"); }
        k = string();
        if (k === "__proto__" || has.call(o, k)) { bad("key '" + k + "' refused"); }
        ws();
        if (s.charAt(at) !== ":") { bad("':' expected"); }
        at++;
        o[k] = value();
        ws();
        c = s.charAt(at++);
        if (c === "}") { return o; }
        if (c !== ",") { at--; bad("',' or '}' expected"); }
      }
    }
    if (c === "[") {
      a = []; at++; ws();
      if (s.charAt(at) === "]") { at++; return a; }
      for (;;) {
        a.push(value());
        ws();
        c = s.charAt(at++);
        if (c === "]") { return a; }
        if (c !== ",") { at--; bad("',' or ']' expected"); }
      }
    }
    if (c === "\"") { return string(); }
    if (c === "-" || (c >= "0" && c <= "9")) { return number(); }
    if (s.substr(at, 4) === "true") { at += 4; return true; }
    if (s.substr(at, 5) === "false") { at += 5; return false; }
    if (s.substr(at, 4) === "null") { at += 4; return null; }
    return bad(at < s.length ? "unexpected character" : "unexpected end");
  };
  var v = value();
  ws();
  if (at !== s.length) { bad("data after the value"); }
  return v;
}
function needed(entry) {
  var i;
  for (i = 0; i < PLAN.needs.length; i++) { if (PLAN.needs[i].entry === entry) { return true; } }
  return false;
}

/* Root package notes as the builder leaves them: "engram-sparx RESULT: ..." and its lines, "----", then the plan's notes. */
function reportedNotes(v) {
  var t = lf(v), cut = t.indexOf("\n----\n");
  return t.indexOf("engram-sparx RESULT: ") === 0 && cut > 0 && t.slice(cut + 6) === lf(PLAN.notes);
}

/* ---- Build ---- */

/* The target of an import or a dry run: the package selected in the Project Browser. None selected, or a model root
   (ParentID 0: EA 17.1 returns the model root from GetTreeSelectedPackage when no package is selected, measured in
   V8c), is refused before anything is created: the root of an import never lands at the top of the repository. */
function targetPackage() {
  var parent = null;
  try { parent = Repository.GetTreeSelectedPackage(); } catch (e0) { parent = null; }
  if (!parent) { throw new Error("no package selected in the Project Browser: select the target package, inside a model, first. Nothing was created."); }
  if (Number(parent.ParentID) === 0) {
    throw new Error("the selected package '" + parent.Name + "' (id " + parent.PackageID + ") is a model root (ParentID 0): an import would land at the top of the repository. Select a package inside a model. Nothing was created.");
  }
  /* The expected target, when given: a package name, or a GUID in its {...} form (compared without case). */
  if (typeof ENGRAM_SPARX_TARGET !== "undefined" && ENGRAM_SPARX_TARGET !== null) {
    var want = ENGRAM_SPARX_TARGET, guid = String(parent.PackageGUID);
    if (typeof want !== "string" || want === "") { throw new Error("ENGRAM_SPARX_TARGET is not a package name or a {GUID}. Nothing was created."); }
    var byGuid = want.charAt(0) === "{";
    if (byGuid ? want.toUpperCase() !== guid.toUpperCase() : want !== String(parent.Name)) {
      throw new Error("the selected package '" + parent.Name + "' (id " + parent.PackageID + ", " + guid + ") is not the expected target " +
        (byGuid ? "GUID " : "'") + want + (byGuid ? "" : "'") + " (ENGRAM_SPARX_TARGET). Select that package. Nothing was created.");
    }
    out("engram-sparx: target package '" + parent.Name + "' (" + guid + ") is the expected target (ENGRAM_SPARX_TARGET)");
  }
  return parent;
}

function build() {
  var i, j, k, n, p, parent, root, rootName, now, pe, ids, byName, at, shown, stray;
  var pkgById = {}, elById = {}, elIdById = {}, conIdById = {}, dgIdById = {}, hiddenById = {};

  /* 1. Parent: the package selected in the Project Browser, never a model root (targetPackage). */
  parent = targetPackage();
  out("engram-sparx: importing '" + PLAN.name + "' (" + PLAN.entry + ") under package '" + parent.Name + "'");

  /* 2. Preflight. A repository that cannot be read completely is a refusal, never a partial answer. */
  try { preflight(parent, elById, elIdById, conIdById); } catch (eP) {
    if (text(eP).indexOf("PRE") === 0) { throw eP; }
    throw new Error("PREFLIGHT FAILED: the repository could not be inspected (" + text(eP) + "). Nothing was created.");
  }

  /* 3. Fresh dated root package with its two provenance tagged values. Without them the import stops here. */
  now = new Date();
  rootName = PLAN.name + " (import " + now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate()) + " " +
    two(now.getHours()) + "h" + two(now.getMinutes()) + ")";
  root = parent.Packages.AddNew(rootName, "Package");
  root.Notes = PLAN.notes;
  save(root, "root package");
  made.packages++;
  rootMade = rootName;
  rootId = root.PackageID;
  out("engram-sparx: root package '" + rootName + "'");
  pe = packageElement(Repository.GetPackageByID(root.PackageID));
  if (!pe) { throw new Error("the root package has no element to carry engram_entry / engram_fingerprint; content not created"); }
  for (i = 0; i < PLAN.rootTags.length; i++) {
    addTag(pe, PLAN.rootTags[i][0], PLAN.rootTags[i][1], "the root package");
    made.packageTags++;
  }
  /* Provenance is read back at once: content is created only under a root that can be recognised later. */
  try { checkRootTags(root.PackageID); } catch (eR) { throw new Error(text(eR) + "; content not created"); }

  /* 4. Packages (the plan lists parents before children). */
  for (i = 0; i < PLAN.packages.length; i++) {
    p = PLAN.packages[i];
    try {
      var owner = p.parent === null ? root : get(pkgById, p.parent);
      if (!owner) { throw new Error("parent package " + p.parent + " was not created"); }
      var pk = owner.Packages.AddNew(p.name, "Package");
      save(pk, "package");
      put(pkgById, p.id, pk);
      made.packages++;
    } catch (e3) { fail("package", p.id, e3); }
  }

  /* 5. Elements, engram_id, attributes. */
  for (i = 0; i < PLAN.elements.length; i++) {
    var m = PLAN.elements[i];
    var el = null;
    try {
      var home = m.pkg === null ? root : get(pkgById, m.pkg);
      if (!home) { throw new Error("package " + m.pkg + " was not created"); }
      el = home.Elements.AddNew(m.name, m.eaType);
      if (m.stereotype) { el.Stereotype = m.stereotype; }
      el.Notes = m.notes;
      save(el, "element");
      put(elById, m.id, el);
      put(elIdById, m.id, el.ElementID);
      made.elements++;
    } catch (e4) { fail("element", m.id, e4); el = null; }
    if (!el) { continue; }
    for (j = 0; j < m.tags.length; j++) {
      try { addTag(el, m.tags[j][0], m.tags[j][1], m.id); made.tags++; } catch (e5) { fail("tag", m.id + "/" + m.tags[j][0], e5); }
    }
    for (j = 0; j < m.attrs.length; j++) {
      var a = m.attrs[j];
      try {
        var at = el.Attributes.AddNew(a.name, a.type);
        at.Notes = a.notes;
        at.Pos = j;
        if (m.columnFlags) {
          /* EA table column flags: IsOrdered = primary key, IsCollection = foreign key, AllowDuplicates = NOT NULL */
          at.IsOrdered = a.pk; at.IsCollection = a.fk; at.AllowDuplicates = !a.nullable;
        } else {
          at.LowerBound = a.nullable ? "0" : "1";
          at.UpperBound = "1";
          if (a.stereotype) { at.Stereotype = a.stereotype; }
        }
        save(at, "attribute");
        made.attributes++;
      } catch (e6) { fail("attribute", m.id + "." + a.name, e6); }
    }
  }

  /* 6. Connectors: created on the source element, SupplierID = target element. */
  for (i = 0; i < PLAN.connectors.length; i++) {
    var c = PLAN.connectors[i];
    try {
      if (!get(elById, c.src)) { throw new Error("source element " + c.src + " was not created"); }
      if (!get(elIdById, c.dst)) { throw new Error("target element " + c.dst + " was not created"); }
      var con = get(elById, c.src).Connectors.AddNew(c.name, c.eaType);
      con.SupplierID = get(elIdById, c.dst);
      save(con, "connector");
      put(conIdById, c.id, con.ConnectorID);
      if (c.link) { made.noteLinks++; } else { made.connectors++; }
      try {
        if (c.sc !== "") { con.ClientEnd.Cardinality = c.sc; }
        if (c.tc !== "") { con.SupplierEnd.Cardinality = c.tc; }
        if (c.srcAgg) { con.ClientEnd.Aggregation = c.srcAgg; }
        if (c.sc !== "" || c.srcAgg) { save(con.ClientEnd, "source end"); }
        if (c.tc !== "") { save(con.SupplierEnd, "target end"); }
        con.Notes = c.notes;
        save(con, "connector details");
      } catch (e7) { fail("connector-details", c.id, e7); }
      for (j = 0; j < c.tags.length; j++) {
        try { addTag(con, c.tags[j][0], c.tags[j][1], c.id); made.tags++; } catch (e8) { fail("tag", c.id + "/" + c.tags[j][0], e8); }
      }
    } catch (e9) { fail("connector", c.id, e9); }
  }

  /* 7. Diagrams: first diagram type that EA accepts, then objects at the precomputed positions. */
  for (i = 0; i < PLAN.diagrams.length; i++) {
    var g = PLAN.diagrams[i];
    var dg = null;
    try {
      var dhome = g.pkg === null ? root : get(pkgById, g.pkg);
      if (!dhome) { throw new Error("package " + g.pkg + " was not created"); }
      var why = "";
      for (j = 0; j < g.types.length && !dg; j++) {
        try {
          var cand = dhome.Diagrams.AddNew(g.name, g.types[j]);
          save(cand, "diagram as " + g.types[j]);
          dg = cand;
          out("engram-sparx: diagram '" + g.name + "' created as " + g.types[j]);
        } catch (e10) { why = why + " " + g.types[j] + ": " + text(e10) + ";"; }
      }
      if (!dg) { throw new Error("no diagram type accepted:" + why); }
      if (j > 1) { warn("diagram", g.id, "preferred type refused, used " + g.types[j - 1] + " (" + why + ")"); }
      put(dgIdById, g.id, dg.DiagramID);
      made.diagrams++;
    } catch (e11) { fail("diagram", g.id, e11); dg = null; }
    if (!dg) { continue; }
    if (g.styleKey) {
      /* e.g. TConnectorNotation=Information Engineering: replace the key inside StyleEx, keep the rest. The notation
         is part of the model's meaning (IE crow's feet), so a refusal is an error. */
      try {
        var parts = String(dg.StyleEx || "").split(";");
        var kept = [];
        for (j = 0; j < parts.length; j++) {
          if (parts[j] !== "" && parts[j].indexOf(g.styleKey + "=") !== 0) { kept.push(parts[j]); }
        }
        kept.push(g.styleKey + "=" + g.styleValue);
        dg.StyleEx = kept.join(";") + ";";
        save(dg, "diagram style");
      } catch (e12) { fail("diagram-notation", g.id, text(e12) + " - set Properties > Connectors > Connector Notation = " + g.styleValue + " by hand"); }
    }
    for (j = 0; j < g.objects.length; j++) {
      var o = g.objects[j];
      try {
        if (!get(elIdById, o.e)) { throw new Error("element " + o.e + " was not created"); }
        var dob = dg.DiagramObjects.AddNew("l=" + o.l + ";r=" + o.r + ";t=" + o.t + ";b=" + o.b + ";", "");
        dob.ElementID = get(elIdById, o.e);
        try { dob.Sequence = o.z; } catch (e13) { /* z-order is cosmetic */ }
        save(dob, "diagram object");
        made.diagramObjects++;
      } catch (e14) { fail("diagram-object", g.id + "/" + o.e, e14); }
    }
    put(hiddenById, g.id, []);
    if (CFG.hideLinks) {
      for (j = 0; j < g.hidden.length; j++) {
        try {
          if (!get(conIdById, g.hidden[j])) { throw new Error("connector was not created"); }
          var dl = dg.DiagramLinks.AddNew("", "");
          dl.ConnectorID = get(conIdById, g.hidden[j]);
          dl.IsHidden = true;
          save(dl, "diagram link");
          get(hiddenById, g.id).push(dl.ConnectorID);
          made.hiddenLinks++;
        } catch (e15) { warn("hide-link", g.id + "/" + g.hidden[j], e15); }
      }
    }
  }

  /* 8. Read back from the repository, through fresh objects: what EA holds must be what the plan says. */
  readBack(root.PackageID, pkgById, elIdById, conIdById, dgIdById, hiddenById, false);
  /* No refresh of the browser, no diagram opened: on EA 17.1 a browser refresh closes the console and ends the script
     (measured 2026-12-12), an opened diagram takes the place of the console. The operator reloads the package by hand. */
}

/* ---- Verify-only: the read-back of the one existing import of this entry and fingerprint. Reads only. ---- */

/* The connectors with an end on one of these elements, each once. */
function connectorsOf(all) {
  var k, j, n, con, seen = {}, found = [];
  for (k = 0; k < all.length; k++) {
    n = count(all[k].Connectors);
    for (j = 0; j < n; j++) {
      con = all[k].Connectors.GetAt(j);
      if (!get(seen, con.ConnectorID)) { put(seen, con.ConnectorID, true); found.push(con); }
    }
  }
  return found;
}
/* The ElementIDs a diagram shows (its diagram objects), sorted, as one key: what tells apart diagrams of one name. */
function shownKey(dg) {
  var k, ids = [], n = count(dg.DiagramObjects);
  for (k = 0; k < n; k++) { ids.push(Number(dg.DiagramObjects.GetAt(k).ElementID)); }
  ids.sort(function (a, b) { return a - b; });
  return ids.join(",");
}
/* The same key for a diagram of the plan, its elements resolved in the import; null when one of them was not found. */
function plannedKey(g, elIdById) {
  var k, id, ids = [];
  for (k = 0; k < g.objects.length; k++) {
    id = get(elIdById, g.objects[k].e);
    if (!id) { return null; }
    ids.push(Number(id));
  }
  ids.sort(function (a, b) { return a - b; });
  return ids.join(",");
}

function verifyImport() {
  var i, j, k, n, roots = [], visited = {}, same = [], match = [], root, index = {}, all = [], hits, m, c, p, g, owner, home, found, cons, src, dst, name;
  var named, want, pick, taken = {};
  var elById = {}, elIdById = {}, conIdById = {}, dgIdById = {}, hiddenById = {}, pkgById = {};
  var print = PLAN.rootTags[1][1];
  if (count(Repository.Models) < 1) { throw new Error("the repository has no model"); }
  /* Referenced elements and connectors of a dependent: found as the import finds them, with the same refusals. */
  try { preflight(Repository.Models.GetAt(0), elById, elIdById, conIdById); } catch (eP) {
    if (text(eP).indexOf("PRE") === 0) { throw eP; }
    throw new Error("the repository could not be inspected (" + text(eP) + ")");
  }
  n = count(Repository.Models);
  for (i = 0; i < n; i++) { scanRoots(Repository.Models.GetAt(i), visited, roots); }
  for (i = 0; i < roots.length; i++) {
    if (!holds(roots[i].entries, PLAN.entry)) { continue; }
    same.push(roots[i]);
    if (roots[i].entries.length === 1 && roots[i].prints.length === 1 && roots[i].total === 2 && roots[i].prints[0] === print) { match.push(roots[i]); }
  }
  if (match.length !== 1) {
    throw new Error((match.length ? "AMBIGUOUS: " + match.length : "MISSING: no") + " import of " + PLAN.entry + " with fingerprint " + print +
      " and exactly its two provenance tagged values. Imports of " + PLAN.entry + " found: " + describe(same));
  }
  root = match[0].pkg;
  rootMade = match[0].name;
  out("engram-sparx: verifying the import " + describe(match) + " - nothing is changed");
  /* Dependent plans given: each must require this entry with this fingerprint; its own import, once, if it is there. */
  for (i = 0; i < dependentFiles.length; i++) {
    try {
      p = dependentPlan(dependentFiles[i]);
      found = false;
      for (k = 0; k < p.needs.length; k++) { if (p.needs[k].entry === PLAN.entry && p.needs[k].fingerprint === print) { found = true; } }
      if (!found) { throw new Error("its plan " + p.entry + " does not require " + PLAN.entry + " with fingerprint " + print); }
      same = [];
      for (k = 0; k < roots.length; k++) {
        if (roots[k].entries.length === 1 && roots[k].entries[0] === p.entry && roots[k].prints.length === 1 && roots[k].prints[0] === p.rootTags[1][1] && roots[k].total === 2) { same.push(roots[k]); }
      }
      if (same.length > 1) { throw new Error(same.length + " imports of " + p.entry + " with fingerprint " + p.rootTags[1][1]); }
      if (same.length === 1) {
        if (same[0].pkg.PackageID === root.PackageID) { throw new Error("its import is the one verified"); }
        for (k = 0; k < dependents.length; k++) {
          if (dependents[k].pkg.PackageID === same[0].pkg.PackageID) { throw new Error("its import " + describe(same) + " is already given by " + dependents[k].file); }
        }
        dependents.push({ plan: p, pkg: same[0].pkg, links: null, file: dependentFiles[i] });
        out("engram-sparx: dependent " + p.entry + " given, import " + describe(same));
      }
      else { out("engram-sparx: dependent " + p.entry + " given, not imported in this repository"); }
    } catch (eD) { fail("verify", "dependent " + dependentFiles[i], eD); }
  }
  /* Packages: by name under their parent, once. */
  for (i = 0; i < PLAN.packages.length; i++) {
    p = PLAN.packages[i];
    owner = p.parent === null ? root : get(pkgById, p.parent);
    if (!owner) { fail("verify", p.id, "its parent package was not found"); continue; }
    found = []; n = count(owner.Packages);
    for (k = 0; k < n; k++) { if (str(owner.Packages.GetAt(k).Name) === p.name) { found.push(owner.Packages.GetAt(k)); } }
    if (found.length !== 1) { fail("verify", p.id, "package '" + p.name + "' found " + found.length + " time(s), expected once"); } else { put(pkgById, p.id, found[0]); }
  }
  /* Elements: by engram_id inside this root, once, with one engram_id. */
  indexRoot(root, index, all, true);
  for (i = 0; i < PLAN.elements.length; i++) {
    m = PLAN.elements[i];
    hits = get(index, m.tags[0][1]);
    if (!hits || hits.length !== 1 || hits[0].ids !== 1) { fail("verify", m.id, "element with engram_id " + m.tags[0][1] + " found " + (hits ? hits.length : 0) + " time(s) in the import, expected once with one engram_id"); continue; }
    put(elById, m.id, hits[0].el);
    put(elIdById, m.id, hits[0].el.ElementID);
  }
  /* Connectors: among those with an end in this root, the one between the two ends of the plan that carries its
     engram_id (a note link, which carries none: the note link between those two ends). */
  cons = connectorsOf(all);
  for (i = 0; i < PLAN.connectors.length; i++) {
    c = PLAN.connectors[i];
    src = get(elIdById, c.src); dst = get(elIdById, c.dst);
    if (!src || !dst) { fail("verify", c.id, "an end of the connector was not found"); continue; }
    found = [];
    for (k = 0; k < cons.length; k++) {
      if (cons[k].ClientID !== src || cons[k].SupplierID !== dst) { continue; }
      if (c.link ? str(cons[k].Type) === "NoteLink" : holds(tagValues(cons[k], "engram_id"), c.tags[0][1])) { found.push(cons[k]); }
    }
    if (found.length !== 1) { fail("verify", c.id, "connector found " + found.length + " time(s) from " + c.src + " to " + c.dst + ", expected once"); continue; }
    put(conIdById, c.id, found[0].ConnectorID);
  }
  /* Diagrams: by name in their package; the links each one hides. A name the plan gives to one diagram of a package is
     found once. Names are deliverable labels and may repeat: a name the plan gives to several diagrams of one package is
     found as many times, and each diagram of the plan is the one of that name that shows exactly its elements (the
     ElementIDs of its diagram objects, which the builder writes), never told by order. Two diagrams of one name that
     show the same elements are taken in the order EA lists them. */
  for (i = 0; i < PLAN.diagrams.length; i++) {
    g = PLAN.diagrams[i];
    home = g.pkg === null ? root : get(pkgById, g.pkg);
    if (!home) { fail("verify", g.id, "its package was not found"); continue; }
    named = 0;
    for (k = 0; k < PLAN.diagrams.length; k++) { if (PLAN.diagrams[k].name === g.name && PLAN.diagrams[k].pkg === g.pkg) { named++; } }
    found = []; n = count(home.Diagrams);
    for (k = 0; k < n; k++) { name = str(home.Diagrams.GetAt(k).Name); if (name === g.name) { found.push(home.Diagrams.GetAt(k)); } }
    if (found.length !== named) {
      fail("verify", g.id, "diagram '" + g.name + "' found " + found.length + " time(s), expected " + (named === 1 ? "once" : named + " times (" + named + " diagrams of the plan have that name)"));
      continue;
    }
    pick = found[0];
    if (named > 1) {
      want = plannedKey(g, elIdById); pick = null;
      for (k = 0; k < found.length && want !== null && !pick; k++) {
        if (!get(taken, found[k].DiagramID) && shownKey(found[k]) === want) { pick = found[k]; }
      }
      if (!pick) { fail("verify", g.id, "diagram '" + g.name + "': none of the " + named + " diagrams of that name shows exactly its " + g.objects.length + " element(s)"); continue; }
      put(taken, pick.DiagramID, true);
    }
    put(dgIdById, g.id, pick.DiagramID);
    found = [];
    for (j = 0; j < g.hidden.length; j++) { if (get(conIdById, g.hidden[j])) { found.push(get(conIdById, g.hidden[j])); } }
    put(hiddenById, g.id, found);
  }
  readBack(root.PackageID, pkgById, elIdById, conIdById, dgIdById, hiddenById, true);
}

function check(label, got, want) {
  out("  " + label + ": " + got + " / " + want + (got === want ? "" : "   <-- MISMATCH"));
  return got === want;
}

var rootMade = "";
var rootId = 0;
var verifying = false;
var dependentFiles = [];
/* The request: ENGRAM_SPARX_VERIFY not defined, or false: import. true: verify. A list of 1 to 64 non-empty strings
   (dependent builder file paths): verify with those plans. Anything else, or a value that cannot be read, is a
   malformed request: VERIFY FAILED, nothing changed, the flag left as it is (so the next line cannot import by it). */
var malformed = null;
try {
  if (typeof ENGRAM_SPARX_VERIFY === "undefined" || ENGRAM_SPARX_VERIFY === false) { verifying = false; }
  else if (ENGRAM_SPARX_VERIFY === true) { verifying = true; }
  else {
    verifying = true;
    if (typeof ENGRAM_SPARX_VERIFY !== "object" || ENGRAM_SPARX_VERIFY === null || typeof ENGRAM_SPARX_VERIFY.length !== "number" ||
        ENGRAM_SPARX_VERIFY.length < 1 || ENGRAM_SPARX_VERIFY.length > 64 || ENGRAM_SPARX_VERIFY.length % 1 !== 0) {
      throw new Error("ENGRAM_SPARX_VERIFY is neither true, false nor a list of 1 to 64 builder file paths");
    }
    for (var df = 0; df < ENGRAM_SPARX_VERIFY.length; df++) {
      if (typeof ENGRAM_SPARX_VERIFY[df] !== "string" || ENGRAM_SPARX_VERIFY[df] === "") { throw new Error("ENGRAM_SPARX_VERIFY item " + df + " is not a builder file path"); }
      dependentFiles.push(ENGRAM_SPARX_VERIFY[df]);
    }
  }
} catch (eV) { verifying = true; malformed = { error: eV }; }
/* The dry-run request: ENGRAM_SPARX_DRYRUN not defined, or false: none. true: dry run. Anything else, or with a verify
   request: malformed, DRY-RUN FAILED, nothing changed, the flag left as it is. */
var dryRunning = false, dryMalformed = null;
try {
  if (typeof ENGRAM_SPARX_DRYRUN === "undefined" || ENGRAM_SPARX_DRYRUN === false) { dryRunning = false; }
  else if (ENGRAM_SPARX_DRYRUN === true) {
    dryRunning = true;
    if (verifying) { throw new Error("ENGRAM_SPARX_DRYRUN and ENGRAM_SPARX_VERIFY are both set: one request at a time"); }
  }
  else { throw new Error("ENGRAM_SPARX_DRYRUN is neither true nor false"); }
} catch (eDr) { dryRunning = true; dryMalformed = eDr; }
function dryRun() {
  var i, parent = targetPackage(), roots = [], visited = {}, earlier = [], n;
  out("engram-sparx: dry run of '" + PLAN.name + "' (" + PLAN.entry + ") under package '" + parent.Name + "' (id " + parent.PackageID + ") - nothing is created");
  try { preflight(parent, {}, {}, {}); } catch (eP) {
    if (text(eP).indexOf("PRE") === 0) { throw eP; }
    throw new Error("PREFLIGHT FAILED: the repository could not be inspected (" + text(eP) + ")");
  }
  scanRoots(parent, visited, roots);
  n = count(Repository.Models);
  for (i = 0; i < n; i++) { scanRoots(Repository.Models.GetAt(i), visited, roots); }
  for (i = 0; i < roots.length; i++) { if (holds(roots[i].entries, PLAN.entry)) { earlier.push(roots[i]); } }
  out("engram-sparx: imports of " + PLAN.entry + " already in this repository: " + describe(earlier));
  return "would create under package '" + parent.Name + "' (id " + parent.PackageID + ", " + parent.PackageGUID + ") one root package '" + PLAN.name +
    " (import <date> <time>)' holding " + (PLAN.expect.packages - 1) + " package(s), " + PLAN.expect.elements + " elements, " +
    PLAN.expect.connectors + " connectors, " + PLAN.expect.noteLinks + " note links, " + PLAN.expect.diagrams + " diagram(s), " +
    PLAN.expect.diagramObjects + " diagram objects, " + PLAN.expect.tags + " engram_id and " + PLAN.expect.packageTags + " root tagged values; " +
    earlier.length + " earlier import(s) of this entry";
}
if (dryRunning) {
  var planned = "";
  if (dryMalformed) { fail("dry-run", "malformed request", dryMalformed); }
  else {
    try { ENGRAM_SPARX_DRYRUN = false; } catch (eDr2) { /* the next line would dry-run again: stated by its result */ }
    try { planned = dryRun(); } catch (fatalD) { fail("dry-run", PLAN.entry, fatalD); }
  }
  var dried = "engram-sparx DRY-RUN: " + (errors.length ? "FAILED" : "OK") + " - " + PLAN.entry + " - " + errors.length + " error(s), " +
    warnings.length + " warning(s)" + (planned ? " - " + planned : "") + " - nothing was created" + (errors.length ? " - first error: " + errors[0] : "") + elapsed();
  out(dried);
  return dried;
}
if (verifying) {
  if (malformed) { fail("verify", "malformed request", malformed.error); }
  else {
    try { ENGRAM_SPARX_VERIFY = false; } catch (eV2) { /* the next line would verify again: stated by its result */ }
    try { verifyImport(); } catch (fatalV) { fail("verify", PLAN.entry, fatalV); }
  }
  var checked = "engram-sparx VERIFY: " + (errors.length ? "FAILED" : "OK") + " - " + PLAN.entry + " - " + errors.length + " error(s), " +
    warnings.length + " warning(s)" + (rootMade ? " - root package: " + rootMade : "") + " - nothing was changed" +
    (errors.length ? " - first error: " + errors[0] : "") + elapsed();
  out(checked);
  return checked;
}
try { build(); } catch (fatal) { fail("fatal", "build", fatal); }
out("engram-sparx: created / expected");
var counted = true;
counted = check("packages (incl. root)", made.packages, PLAN.expect.packages) && counted;
counted = check("root package tagged values", made.packageTags, PLAN.expect.packageTags) && counted;
counted = check("elements", made.elements, PLAN.expect.elements) && counted;
counted = check("attributes", made.attributes, PLAN.expect.attributes) && counted;
counted = check("engram_id tagged values", made.tags, PLAN.expect.tags) && counted;
counted = check("connectors", made.connectors, PLAN.expect.connectors) && counted;
counted = check("note links", made.noteLinks, PLAN.expect.noteLinks) && counted;
counted = check("referenced elements found", made.refElements, PLAN.expect.refElements) && counted;
counted = check("referenced connectors found", made.refConnectors, PLAN.expect.refConnectors) && counted;
counted = check("diagrams", made.diagrams, PLAN.expect.diagrams) && counted;
counted = check("diagram objects", made.diagramObjects, PLAN.expect.diagramObjects) && counted;
out("  hidden diagram links: " + made.hiddenLinks + " / " + PLAN.expect.hiddenLinks + " (cosmetic)");
function result() {
  var ok = counted && errors.length === 0;
  return "engram-sparx RESULT: " + (ok ? "OK" : "INCOMPLETE") + " - " + PLAN.entry + " - " + errors.length + " error(s), " +
    warnings.length + " warning(s)" + (rootMade ? " - root package: " + rootMade : " - no root package created") +
    (ok || !rootMade ? "" : " - delete the root package before retrying") + (errors.length ? " - first error: " + errors[0] : "");
}
/* The result in the notes of the new root package, above its own notes: short, ASCII, line by line, the first errors.
   It is the final result unless this step fails. If the write or its read-back fails, the plan's notes are written back
   and read back: then the model is as planned and the missing report is a warning; otherwise the model is not as
   planned, an error. The final line goes to the output only after this step. */
var reported = false;
if (rootId) {
  var NOTE_ERRORS = 20, NOTE_LINE = 400;
  var ascii = function (v) { var t = String(v).replace(/[^\x20-\x7e]/g, "?"); return t.length > NOTE_LINE ? t.slice(0, NOTE_LINE - 3) + "..." : t; };
  var report = [ascii(result())];
  for (var ne = 0; ne < errors.length && ne < NOTE_ERRORS; ne++) { report.push(ascii(errors[ne])); }
  if (errors.length > NOTE_ERRORS) { report.push("... and " + (errors.length - NOTE_ERRORS) + " more error(s): see System Output > Script"); }
  report.push("----");
  try {
    var rp = Repository.GetPackageByID(rootId);
    rp.Notes = report.join("\r\n") + "\r\n" + PLAN.notes;
    save(rp, "root package notes");
    if (lf(Repository.GetPackageByID(rootId).Notes) !== lf(report.join("\n") + "\n" + PLAN.notes)) { throw new Error("not read back as written"); }
    reported = true;
    out("engram-sparx: result written at the top of the notes of the root package");
  } catch (e21) {
    try {
      var rb = Repository.GetPackageByID(rootId);
      rb.Notes = PLAN.notes;
      save(rb, "root package notes, restored");
      if (lf(Repository.GetPackageByID(rootId).Notes) !== lf(PLAN.notes)) { throw new Error("not read back as written"); }
      warn("result-notes", "root package", "result not written to the notes (" + text(e21) + "); the notes of the plan were written back and read back");
    } catch (e22) {
      fail("result-notes", "root package", "result not written to the notes (" + text(e21) + ") and the notes of the plan could not be restored (" + text(e22) + ")");
    }
  }
}
var verdict = result() + (rootId && !reported ? " - result NOT in the root package notes" : "") + elapsed();
out(verdict);
if (PLAN.logFile === true) {
  /* A new file each run: time-stamped name, a counter if it exists, created with overwrite = false. */
  try {
    var fso = new COMObject("Scripting.FileSystemObject");
    var d = new Date();
    var base = fso.GetSpecialFolder(2) + "\\engram-sparx-" + PLAN.file + "-" + d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "-" +
      two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
    var path = base + ".log";
    var tries = 1;
    while (fso.FileExists(path) && tries < 50) { tries++; path = base + "-" + tries + ".log"; }
    var fh = fso.CreateTextFile(path, false, true);
    fh.Write(lines.join("\r\n"));
    fh.Close();
    verdict = verdict + " - log: " + path;
  } catch (e20) { verdict = verdict + " - log file NOT written (" + text(e20) + ")"; }
}
return verdict;
