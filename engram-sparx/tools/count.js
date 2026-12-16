/*
 * engram-sparx count: what the package selected in the Project Browser holds, read only. Sparx EA 17.1 JavaScript
 * console, ES3-level, ASCII only. Run it with one short console line:
 *   eval(new COMObject("Scripting.FileSystemObject").OpenTextFile("<dir>\\count.js",1).ReadAll())
 * It prints one line:
 *   engram-sparx COUNT: el=<n> cx=<n> dia=<n> dobj=<n> tags=<n> ptags=<n> pkg=<PackageID> - <elapsed> ms
 * over the selected package and all its sub-packages:
 *   el    elements of those packages (not the package elements themselves);
 *   cx    distinct connectors with at least one end on one of those elements (note links included);
 *   dia   diagrams of those packages;
 *   dobj  diagram objects of those diagrams;
 *   tags  tagged values of those elements plus tagged values of those connectors;
 *   ptags tagged values of the package elements of those packages.
 * For an import made by a engram-sparx builder these are the figures of its plan (PLAN.expect): el = elements,
 * cx = connectors + noteLinks, dia = diagrams, dobj = diagramObjects, tags = tags, ptags = packageTags.
 * It writes nothing to the repository: no Update, no AddNew, no Delete, no refresh, no diagram opened.
 */
(function () {
  var line, startedAt = new Date().getTime();
  function out(msg) {
    try { Session.Output(msg); } catch (e1) {
      try { Repository.WriteOutput("Script", msg, 0); } catch (e2) { /* the console echo of the return value remains */ }
    }
  }
  try {
    var selected = Repository.GetTreeSelectedPackage();
    if (!selected) {
      line = "engram-sparx COUNT: no package selected - select the root package of the import in the Project Browser";
    } else {
      var n = { el: 0, cx: 0, dia: 0, dobj: 0, tags: 0, ptags: 0 }, seen = {};
      var tagsOf = function (owner) { return owner && owner.TaggedValues ? owner.TaggedValues.Count : 0; };
      var walk = function (pkg) {
        var i, j, el, cons, con, dg;
        n.ptags += tagsOf(pkg.Element);
        for (i = 0; i < pkg.Elements.Count; i++) {
          el = pkg.Elements.GetAt(i);
          n.el++;
          n.tags += tagsOf(el);
          cons = el.Connectors;
          for (j = 0; j < cons.Count; j++) {
            con = cons.GetAt(j);
            if (seen["$" + con.ConnectorID] === true) { continue; }
            seen["$" + con.ConnectorID] = true;
            n.cx++;
            n.tags += tagsOf(con);
          }
        }
        for (i = 0; i < pkg.Diagrams.Count; i++) {
          dg = pkg.Diagrams.GetAt(i);
          n.dia++;
          n.dobj += dg.DiagramObjects.Count;
        }
        for (i = 0; i < pkg.Packages.Count; i++) { walk(pkg.Packages.GetAt(i)); }
      };
      walk(Repository.GetPackageByID(selected.PackageID));
      line = "engram-sparx COUNT: el=" + n.el + " cx=" + n.cx + " dia=" + n.dia + " dobj=" + n.dobj + " tags=" + n.tags +
        " ptags=" + n.ptags + " pkg=" + selected.PackageID;
    }
  } catch (e) {
    line = "engram-sparx COUNT: FAILED - " + (e && e.message ? e.message : String(e));
  }
  line += " - " + (new Date().getTime() - startedAt) + " ms";
  out(line);
  return line;
})();
