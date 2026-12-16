// @ts-check
// Plan -> EA-flavoured XMI 2.1 for "Import Package from XMI" (secondary path).
// Elements owned by a referenced entry are pointed at by GUID only: import that entry's XMI first.
// Written from the shape of EA's own XMI 2.1 exports; NOT round-tripped through EA here. README.md lists what is
// verified and what is assumed. GUIDs are deterministic (owner entry, kind, id), so a re-import updates in place.
// Every character outside printable ASCII becomes one character reference. The scan is by code point (u flag), so an
// astral character is one reference and not its two surrogate halves, which XML has no character for; a lone surrogate
// cannot be written at all and is refused rather than emitted.
const NON_ASCII = /[^\x20-\x7e]/gu;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  .replace(NON_ASCII, (ch) => {
    const cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) throw new Error(`XMI: U+${cp.toString(16).toUpperCase()} is a lone surrogate, which no XML document can carry`);
    return `&#${cp};`;
  });
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
const tag = (name, a = {}, kids) => (kids === undefined ? `<${name}${attrs(a)}/>` : `<${name}${attrs(a)}>${[].concat(kids).join("")}</${name}>`);
const eaid = (g) => `EAID_${g.replace(/-/g, "_")}`;
const eapk = (g) => `EAPK_${g.replace(/-/g, "_")}`;
const braces = (g) => `{${g}}`;
const NS = {
  uml: "http://schema.omg.org/spec/UML/2.1", xmi: "http://schema.omg.org/spec/XMI/2.1",
  thecustomprofile: "http://www.sparxsystems.com/profiles/thecustomprofile/1.0", ArchiMate3: "http://www.sparxsystems.com/profiles/ArchiMate3/1.0",
};

function bound(card) {
  if (!card) return null;
  const [lo, hi = lo] = card.split("..");
  return { lower: lo, upper: hi === "*" ? "-1" : hi };
}

/**
 * UML metaclass of a connector in the XMI (also what a file that references it expects to find in its owner's).
 * @type {(eaType: string) => string}
 */
export const umlBase = (eaType) => (eaType.includes("Specialization") || eaType === "Generalization" ? "Generalization"
  : eaType.includes("Realization") || eaType === "Realisation" ? "Realization" : eaType === "NoteLink" ? "NoteLink" : "Association");

/**
 * The XMI path implements the features of the bundle and emit models only. A plan that uses a feature of the views
 * (plan.xmiUnsupported: other ArchiMate element or relationship types, model ownership, explicit diagram membership,
 * given positions, routes) is refused rather than half-emitted: its import path is the JS builder.
 * @param {any} plan
 * @returns {string}
 */
export function emitXmi(plan) {
  if ((plan.xmiUnsupported ?? []).length) throw new Error(`the XMI export does not implement ${plan.xmiUnsupported.join("; ")}: use the JS builder (${plan.file}.js) for this model`);
  const elById = new Map(plan.elements.map((e) => [e.id, e]));
  const pkgXmiId = (id) => (id === null ? eapk(plan.rootGuid) : eapk(plan.packages.find((p) => p.id === id).guid));
  const profile = [];
  let local = 0;

  const umlEnd = (c, end, role) => {
    const el = elById.get(end === "src" ? c.src : c.dst);
    const b = bound(end === "src" ? c.sc : c.tc);
    const id = `EAID_${role}${c.guid.replace(/-/g, "_").slice(2)}`;
    const agg = end === "src" && c.srcAgg ? (c.srcAgg === 2 ? "composite" : "shared") : "none";
    return { id, xml: tag("ownedEnd", { "xmi:type": "uml:Property", "xmi:id": id, visibility: "public", association: eaid(c.guid), isStatic: "false", isReadOnly: "false", isDerived: "false", isOrdered: "false", isUnique: "true", isDerivedUnion: "false", aggregation: agg }, [
      tag("type", { "xmi:idref": eaid(el.guid) }),
      ...(b ? [tag("lowerValue", { "xmi:type": "uml:LiteralInteger", "xmi:id": `${id}_lo`, value: b.lower }), tag("upperValue", { "xmi:type": "uml:LiteralUnlimitedNatural", "xmi:id": `${id}_up`, value: b.upper })] : []),
    ]) };
  };
  const umlConnector = (c) => {
    const base = umlBase(c.eaType);
    if (c.ea.profile) profile.push(tag(`${c.ea.profile}:${c.ea.profileStereotype}`, { [`base_${base}`]: eaid(c.guid) }));
    c.base = base;
    if (base === "Association") {
      const s = umlEnd(c, "src", "src"), t = umlEnd(c, "dst", "dst");
      return tag("packagedElement", { "xmi:type": "uml:Association", "xmi:id": eaid(c.guid), name: c.name || undefined, visibility: "public" },
        [tag("memberEnd", { "xmi:idref": t.id }), tag("memberEnd", { "xmi:idref": s.id }), t.xml, s.xml]);
    }
    if (base === "Realization") return tag("packagedElement", { "xmi:type": "uml:Realization", "xmi:id": eaid(c.guid), name: c.name || undefined, visibility: "public", client: eaid(elById.get(c.src).guid), supplier: eaid(elById.get(c.dst).guid) });
    return ""; // generalizations live inside the specific class; note links live in the extension only
  };
  const umlElement = (e) => {
    if (e.type === "Note") return tag("ownedComment", { "xmi:type": "uml:Comment", "xmi:id": eaid(e.guid), body: e.notes });
    if (e.ea.profile) profile.push(tag(`${e.ea.profile}:${e.ea.profileStereotype}`, { base_Class: eaid(e.guid) }));
    else if (e.ea.plainStereotype) profile.push(tag(`thecustomprofile:${e.ea.plainStereotype}`, { base_Class: eaid(e.guid) }));
    const kids = [
      ...e.attrs.map((a) => tag("ownedAttribute", { "xmi:type": "uml:Property", "xmi:id": eaid(a.guid), name: a.name, visibility: "public", isStatic: "false", isReadOnly: "false", isDerived: "false", isOrdered: "false", isUnique: "true", isDerivedUnion: "false" }, [
        tag("lowerValue", { "xmi:type": "uml:LiteralInteger", "xmi:id": `${eaid(a.guid)}_lo`, value: a.nullable ? "0" : "1" }),
        tag("upperValue", { "xmi:type": "uml:LiteralInteger", "xmi:id": `${eaid(a.guid)}_up`, value: "1" }),
      ])),
      ...plan.connectors.filter((c) => !c.ref && c.src === e.id && /Specialization|Generalization/.test(c.eaType)).map((c) =>
        tag("generalization", { "xmi:type": "uml:Generalization", "xmi:id": eaid(c.guid), general: eaid(elById.get(c.dst).guid) })),
    ];
    return tag("packagedElement", { "xmi:type": "uml:Class", "xmi:id": eaid(e.guid), name: e.name, visibility: "public" }, kids);
  };
  const umlPackage = (id, name, guid) => tag("packagedElement", { "xmi:type": "uml:Package", "xmi:id": eapk(guid), name, visibility: "public" }, [
    // Referenced elements and connectors belong to another entry's XMI (imported first): never re-emitted here.
    ...plan.elements.filter((e) => e.pkg === id && !e.ref).map(umlElement),
    ...plan.connectors.filter((c) => !c.ref && (elById.get(c.src).ref ? null : elById.get(c.src).pkg) === id).map(umlConnector),
    ...plan.packages.filter((p) => p.parent === id).map((p) => umlPackage(p.id, p.name, p.guid)),
  ]);
  const model = tag("uml:Model", { "xmi:type": "uml:Model", name: "EA_Model", visibility: "public" }, umlPackage(null, plan.name, plan.rootGuid));

  const tagsXml = (owner, ref = eaid(owner.guid)) => tag("tags", {}, owner.tags.map(([name, value], i) => tag("tag", { "xmi:id": `${eaid(owner.guid)}_tv${i}`, name, value, modelElement: ref })));
  const stereoXref = (o) => `$XREFPROP=$XID=${braces(o.guid)}$XID;$NAM=Stereotypes$NAM;$TYP=${o.src ? "connector" : "element"} property$TYP;$VIS=Public$VIS;$PAR=0$PAR;$DES=@STEREO;Name=${o.ea.profileStereotype};FQName=${o.ea.profile}::${o.ea.profileStereotype};@ENDSTEREO;$DES;$CLT=${braces(o.guid)}$CLT;$SUP=<none>$SUP;$ENDXREF;`;
  const extPackages = [{ id: null, name: plan.name, guid: plan.rootGuid, parent: undefined, notes: plan.notes }, ...plan.packages];
  const extElements = [
    ...extPackages.map((p) => tag("element", { "xmi:idref": eapk(p.guid), "xmi:type": "uml:Package", name: p.name, scope: "public" }, [
      tag("model", { package2: eaid(p.guid), package: p.parent === undefined ? undefined : pkgXmiId(p.parent), tpos: "0", ea_localid: ++local, ea_eleType: "package" }),
      tag("properties", { documentation: p.notes || undefined, isSpecification: "false", sType: "Package", nType: "0", scope: "public" }),
      tag("packageproperties", { version: "1.0" }),
      // Owner provenance (R-A): the root package, and only it, carries engram_entry and engram_fingerprint.
      ...(p.parent === undefined ? [tagsXml({ guid: plan.rootGuid, tags: plan.rootTags }, eapk(plan.rootGuid))] : []),
    ])),
    ...plan.elements.filter((e) => !e.ref).map((e) => tag("element", { "xmi:idref": eaid(e.guid), "xmi:type": e.type === "Note" ? "uml:Note" : "uml:Class", name: e.name || undefined, scope: "public" }, [
      tag("model", { package: pkgXmiId(e.pkg), tpos: "0", ea_localid: (e.local = ++local), ea_eleType: "element" }),
      tag("properties", { documentation: e.notes || undefined, isSpecification: "false", sType: e.ea.base, nType: "0", scope: "public", stereotype: e.ea.profileStereotype ?? e.ea.plainStereotype, isRoot: "false", isLeaf: "false", isAbstract: "false", isActive: "false" }),
      tagsXml(e),
      ...(e.ea.profile ? [tag("xrefs", { value: stereoXref(e) })] : []),
      ...(e.attrs.length ? [tag("attributes", {}, e.attrs.map((a) => tag("attribute", { "xmi:idref": eaid(a.guid), name: a.name, scope: "Public" }, [
        tag("documentation", { value: a.notes || undefined }),
        tag("properties", { type: a.type, derived: "0", collection: e.columnFlags && a.fk ? "true" : "false", duplicates: e.columnFlags && !a.nullable ? "1" : "0", changeability: "changeable" }),
        tag("bounds", { lower: a.nullable ? "0" : "1", upper: "1" }),
        tag("stereotype", e.columnFlags ? { stereotype: "column" } : { stereotype: a.stereotype || undefined }),
        tag("style", { value: undefined }), tag("styleex", { value: `volatile=0;${e.columnFlags && a.pk ? "IsPK=1;" : ""}` }),
        tag("containment", { position: a.pos }),
      ]))) ] : []),
    ])),
  ];
  // A connector end names its element by ea_localid, and a referenced element is not re-emitted here: it takes its
  // extension local id as an end of the connectors this file creates, once, before those connectors are written.
  for (const c of plan.connectors.filter((c) => !c.ref)) for (const end of [c.src, c.dst]) {
    const el = elById.get(end);
    if (el.ref && el.local === undefined) el.local = ++local;
  }
  const endXml = (name, c, el, card, agg) => tag(name, { "xmi:idref": eaid(el.guid) }, [
    tag("model", { ea_localid: el.local, type: el.ea.base, name: el.name || undefined }),
    tag("type", { multiplicity: card || undefined, aggregation: agg, containment: "Unspecified" }),
    tag("modifiers", { isOrdered: "false", changeable: "none", isNavigable: "false" }),
  ]);
  const extConnectors = plan.connectors.filter((c) => !c.ref).map((c) => tag("connector", { "xmi:idref": eaid(c.guid) }, [
    endXml("source", c, elById.get(c.src), c.sc, c.srcAgg === 2 ? "composite" : c.srcAgg === 1 ? "shared" : "none"),
    endXml("target", c, elById.get(c.dst), c.tc, "none"),
    tag("model", { ea_localid: ++local }),
    tag("properties", { ea_type: c.eaType.includes("::") ? c.base.replace("Realization", "Realisation") : c.eaType, stereotype: c.ea.profileStereotype, direction: c.base === "Association" ? "Unspecified" : "Source -> Destination" }),
    tag("documentation", { value: c.notes || undefined }),
    tag("labels", { mt: c.name || undefined, lb: c.sc || undefined, rb: c.tc || undefined }),
    tagsXml(c),
    ...(c.ea.profile ? [tag("xrefs", { value: stereoXref(c) })] : []),
  ]));
  const extDiagrams = plan.diagrams.map((d) => tag("diagram", { "xmi:id": eaid(d.guid) }, [
    tag("model", { package: pkgXmiId(d.pkg), localID: ++local, owner: pkgXmiId(d.pkg) }),
    tag("properties", { name: d.name, type: "Logical" }),
    tag("project", { author: "engram-sparx", version: "1.0" }),
    tag("style1", { value: "ShowPrivate=1;ShowProtected=1;ShowPublic=1;HideRelationships=0;Locked=0;Border=1;PackageContents=1;ShowTags=0;ShowNotes=0;" }),
    tag("style2", { value: `${d.types[0] !== "Logical" ? `MDGDgm=${d.types[0]};` : ""}${d.styleKey ? `${d.styleKey}=${d.styleValue};` : ""}` }),
    tag("elements", {}, [
      ...d.objects.map((o) => tag("element", { geometry: `Left=${o.l};Top=${o.t};Right=${o.r};Bottom=${o.b};`, subject: eaid(elById.get(o.e).guid), seqno: o.z, style: "" })),
      ...d.hidden.map((id) => tag("element", { geometry: "SX=0;SY=0;EX=0;EY=0;", subject: eaid(plan.connectors.find((c) => c.id === id).guid), style: "Hidden=1;" })),
    ]),
  ]));
  const extension = tag("xmi:Extension", { extender: "Enterprise Architect", extenderID: "6.5" }, [
    tag("elements", {}, extElements), tag("connectors", {}, extConnectors),
    tag("primitivetypes", {}, []), tag("profiles", {}, []), tag("diagrams", {}, extDiagrams),
  ]);
  const xml = `<?xml version="1.0" encoding="windows-1252"?>\n` + tag("xmi:XMI", { "xmi:version": "2.1", ...Object.fromEntries(Object.entries(NS).map(([k, v]) => [`xmlns:${k}`, v])) },
    [tag("xmi:Documentation", { exporter: "Enterprise Architect", exporterVersion: "6.5" }), model, ...profile, extension]) + "\n";
  // One tag per line keeps the file diffable without changing its content model.
  return xml.replace(/></g, ">\n<");
}
