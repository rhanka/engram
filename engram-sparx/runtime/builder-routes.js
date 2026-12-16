    /* Views block (only in the builder of a plan of views). Routed links: the bend points of a connector on this
       diagram, written as the Path of its DiagramLink, "x:y;" per point with y negative downwards, LineStyle 3
       (custom line). The link the diagram already holds for a connector is reused (by the hidden links too, routes
       or not); one is created only when there is none. Path and LineStyle are then read back through a fresh
       diagram, after Refresh.
       Cosmetic: a refusal is a warning and EA draws its own line. */
    var routedIds = [], rk, rn, rl, rcid;
    /* The link a diagram holds for a connector, reused; created (not yet saved) when the diagram has none. */
    var linkOf = function (d, cid) {
      var k, n = count(d.DiagramLinks), l;
      for (k = 0; k < n; k++) { l = d.DiagramLinks.GetAt(k); if (l.ConnectorID === cid) { return l; } }
      l = d.DiagramLinks.AddNew("", "");
      l.ConnectorID = cid;
      return l;
    };
    for (j = 0; j < g.routes.length; j++) {
      try {
        rcid = get(conIdById, g.routes[j].c);
        if (!rcid) { throw new Error("connector was not created"); }
        rl = linkOf(dg, rcid);
        rl.Path = g.routes[j].path;
        try { rl.LineStyle = 3; } catch (eLs) { /* custom line: where EA does not take it, the path alone is kept */ }
        save(rl, "diagram link path");
        routedIds.push(j);
        routed++;
      } catch (eRt) { warn("route-link", g.id + "/" + g.routes[j].c, eRt); }
    }
    if (routedIds.length) {
      try {
        var rdg = Repository.GetDiagramByID(dg.DiagramID), rpath;
        rn = count(rdg.DiagramLinks);
        for (j = 0; j < routedIds.length; j++) {
          rcid = get(conIdById, g.routes[routedIds[j]].c);
          rpath = null;
          for (rk = 0; rk < rn; rk++) { rl = rdg.DiagramLinks.GetAt(rk); if (rl.ConnectorID === rcid) { rpath = rpath === null ? "the path '" + str(rl.Path) + "' with LineStyle " + str(rl.LineStyle) : "two links"; } }
          if (rpath !== "the path '" + g.routes[routedIds[j]].path + "' with LineStyle 3") { warn("route-readback", g.id + "/" + g.routes[routedIds[j]].c, "the diagram holds " + (rpath === null ? "no link" : rpath) + ", expected the path '" + g.routes[routedIds[j]].path + "' with LineStyle 3"); routed--; }
        }
      } catch (eRb) { warn("route-readback", g.id, eRb); routed = 0; }
    }
    if (g.routes.length) { out("engram-sparx: diagram '" + g.name + "': " + routed + " routed link(s) of " + g.routes.length + ", read back (cosmetic)"); }
