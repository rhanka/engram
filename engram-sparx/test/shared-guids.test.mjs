// node --test scripts/sparx/test/shared-guids.test.mjs
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setManifest, verify } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { guid } from "../lib/plan.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite } from "../sparx.mjs";
import { FP2, allOk, entry, overlay, pair, pre, scratch } from "./helpers.mjs";

test("shared GUIDs: the seed is the entry that owns the id, not the file that emits it", () => {
  const { own, g } = pair();
  allOk(g);
  const of = (plan, id) => [...plan.elements, ...plan.connectors].find((x) => x.id === id).guid;
  for (const id of ["bo-alpha", "grp-first"]) { assert.equal(of(g.plan, id), of(own.plan, id), id); assert.equal(of(g.plan, id), guid("EX-CONCEPT", "element", id)); }
  for (const id of ["r-alpha-bravo", "g-first-alpha"]) { assert.equal(of(g.plan, id), of(own.plan, id), id); assert.equal(of(g.plan, id), guid("EX-CONCEPT", "connector", id)); }
  assert.equal(of(g.plan, "it-person"), guid("EX-B", "element", "it-person")); // owned by EX-B, created here
  assert.equal(of(g.plan, "do-person"), guid("EX-GAP", "element", "do-person"));
  assert.equal(of(g.plan, "note-gap-01"), guid("EX-GAP", "element", "gap-01"));
  assert.equal(of(g.plan, "real-1"), guid("EX-GAP", "connector", "real-1")); // across entries: the declaring model owns it
  assert.deepEqual([g.plan.expect.elements, g.plan.expect.refElements, g.plan.expect.connectors, g.plan.expect.refConnectors, g.plan.expect.noteLinks], [3, own.model.elements.length, 1, own.model.connectors.length, 1]);
  assert.deepEqual(g.model.root.references, [{ entry: "EX-CONCEPT", fingerprint: own.plan.fingerprint }]); // recorded in the written model
  // XMI: the conceptual elements of EX-CONCEPT are pointed at, never re-emitted, and they are defined by the prerequisite XMI.
  const id = `EAID_${guid("EX-CONCEPT", "element", "bo-alpha").replace(/-/g, "_")}`;
  assert.ok(!g.xmi.includes(`xmi:id="${id}"`) && g.xmi.includes(`subject="${id}"`) && own.xmi.includes(`xmi:id="${id}"`));
  // Without the prerequisite artefacts, or with an XMI that lacks the referenced objects, verification fails.
  const alone = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: own.plan.fingerprint }] });
  assert.ok(alone.results.some((r) => !r.ok && /prerequisite artefacts/.test(r.check)));
  const other = generate(fromBundle(entry("EX-ERD")));
  const wrong = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js, other.xmi)]);
  assert.ok(wrong.some((r) => !r.ok && /prerequisite XMI of EX-CONCEPT: engram_entry: got EX-ERD/.test(r.detail)));
  // GUIDs do not depend on the fingerprint: an XMI of the right entry but of another bundle state is refused too.
  const stale = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js, own.xmi.split(own.plan.fingerprint).join(FP2))]);
  assert.deepEqual(stale.filter((r) => !r.ok && !/mock run/.test(r.check)).map((r) => r.detail), [`artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: manifest: EX-CONCEPT @ ${own.plan.fingerprint}; builder: EX-CONCEPT @ ${own.plan.fingerprint}; XMI: EX-CONCEPT @ ${FP2})`, `prerequisite XMI of EX-CONCEPT: engram_fingerprint: got ${FP2}, expected ${own.plan.fingerprint}`]);
  assert.ok(stale.filter((r) => /mock run/.test(r.check)).every((r) => !r.ok && /not run/.test(r.detail))); // a static check: no builder runs
  // Each referenced object is looked up in the XMI of its own owner entry, not in the union of the files.
  const holed = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js, own.xmi.split(`EAID_${guid("EX-CONCEPT", "element", "bo-delta").replace(/-/g, "_")}`).join("EAID_X"))]);
  assert.ok(holed.some((r) => !r.ok && /\(EX-CONCEPT\/bo-delta\) is not defined inside the root package of the prerequisite XMI of EX-CONCEPT/.test(r.detail)));
  // Provenance belongs to the root package: the two tagged values moved to another object of the file prove nothing,
  // an extra tagged value on the root is not R-A, and an object defined outside the root package is not in the import.
  const rootId = `EAPK_${own.plan.rootGuid.replace(/-/g, "_")}`, deltaRefId = `EAID_${guid("EX-CONCEPT", "element", "bo-delta").replace(/-/g, "_")}`;
  const against = (xmi) => verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js, xmi)]).filter((r) => !r.ok).map((r) => r.detail).join("\n");
  const [entryTag, printTag] = [/<tag [^>]*name="engram_entry"[^>]*\/>/, /<tag [^>]*name="engram_fingerprint"[^>]*\/>/].map((re) => re.exec(own.xmi)[0]);
  assert.equal(against(own.xmi), "");
  const moved = own.xmi.split(`modelElement="${rootId}"`).join(`modelElement="${deltaRefId}"`);
  assert.notEqual(moved, own.xmi);
  assert.match(against(moved), /prerequisite XMI of EX-CONCEPT: the root package carries \[\], exactly engram_entry and engram_fingerprint expected/);
  const extra = own.xmi.replace(/(<tag [^>]*name="engram_fingerprint"[^>]*\/>)/, `$1\n<tag xmi:id="X_tv9" name="autre" value="1" modelElement="${rootId}"/>`);
  assert.match(against(extra), /the root package carries \[engram_entry, engram_fingerprint, autre\]/);
  const outside = own.xmi.replace("</uml:Model>", `<ownedComment xmi:type="uml:Comment" xmi:id="EAID_OUTSIDE" body="x"/>\n</uml:Model>`).split(deltaRefId).join("EAID_TMP").replace('xmi:id="EAID_OUTSIDE"', `xmi:id="${deltaRefId}"`);
  // Every element directly under the model counts, not only packagedElement: a second direct object is refused.
  assert.match(against(outside), /prerequisite XMI of EX-CONCEPT: 2 object\(s\) directly under uml:Model \(uml:Package, uml:Comment\), exactly one root package expected/);
  assert.match(against(own.xmi.replace("</uml:Model>", "<ownedComment body=\"x\"/>\n</uml:Model>")), /2 object\(s\) directly under uml:Model \(uml:Package, untyped\)/);
  // Names are resolved through their namespace bindings: the spelling "uml:" or "xmi:" alone establishes nothing.
  const UML = 'xmlns:uml="http://schema.omg.org/spec/UML/2.1"', XMI = 'xmlns:xmi="http://schema.omg.org/spec/XMI/2.1"';
  assert.ok(own.xmi.includes(UML) && own.xmi.includes(XMI));
  assert.match(against(own.xmi.replace(UML, 'xmlns:uml="urn:autre"')), /prerequisite XMI of EX-CONCEPT: 0 Model element\(s\) of the namespace http:\/\/schema\.omg\.org\/spec\/UML\/2\.1/);
  assert.match(against(own.xmi.replace(XMI, 'xmlns:xmi="urn:autre"')), /the document element is \{urn:autre\}XMI, XMI in the namespace http:\/\/schema\.omg\.org\/spec\/XMI\/2\.1 expected/);
  const rootOpen = `<packagedElement xmi:type="uml:Package" xmi:id="${rootId}"`;
  assert.match(against(own.xmi.replace(rootOpen, `<packagedElement xmlns:x="urn:autre" xmi:type="x:Package" xmi:id="${rootId}"`)), /the object under uml:Model is \{urn:autre\}Package with id/);
  assert.match(against(own.xmi.replace(rootOpen, `<packagedElement xmlns:y="urn:autre" xmi:type="uml:Package" y:id="${rootId}"`)), /is uml:Package with id "", a uml:Package with an id expected/);
  const deltaRefOpen = `<packagedElement xmi:type="uml:Class" xmi:id="${deltaRefId}"`;
  assert.match(against(own.xmi.replace(deltaRefOpen, `<packagedElement xmlns:uml="urn:autre" xmi:type="uml:Class" xmi:id="${deltaRefId}"`)), /\(EX-CONCEPT\/bo-delta\) is not defined inside the root package of the prerequisite XMI of EX-CONCEPT/);
  // Provenance is read only where the loader emits it: XMI > xmi:Extension > elements > element (the root package) >
  // tags > tag, all but the first two in no namespace, the tag naming the element that holds it.
  const tagsOpen = /(<element xmi:idref="EAPK_[0-9A-F_]+"[^>]*>(?:\n(?!<\/element>).*)*?\n)<tags>/;
  assert.ok(tagsOpen.test(own.xmi));
  const noProvenance = /prerequisite XMI of EX-CONCEPT: the root package carries \[\], exactly engram_entry and engram_fingerprint expected/;
  assert.match(against(own.xmi.replace(tagsOpen, '$1<tags xmlns="urn:autre">')), noProvenance); // "tag" of a foreign namespace
  assert.match(against(own.xmi.replace(entryTag, entryTag.replace("<tag ", '<tag xmlns="urn:autre" ')).replace(printTag, printTag.replace("<tag ", '<tag xmlns="urn:autre" '))), noProvenance);
  const bothTags = entryTag + "\n" + printTag;
  assert.ok(own.xmi.includes(bothTags));
  const without = own.xmi.replace(bothTags, "");
  assert.match(against(without), noProvenance);
  // The same two tags, naming the root package, anywhere else: outside the extension, under another extension
  // element, directly under "elements", under a connector.
  assert.match(against(without.replace("</xmi:XMI>", `<elements>\n<element xmi:idref="${rootId}">\n<tags>\n${bothTags}\n</tags>\n</element>\n</elements>\n</xmi:XMI>`)), noProvenance);
  assert.match(against(without.replace("</uml:Model>", `</uml:Model>\n<tags>\n${bothTags}\n</tags>`)), noProvenance);
  assert.match(against(without.replace("<connectors>", `<connectors>\n<connector xmi:idref="${rootId}">\n<tags>\n${bothTags}\n</tags>\n</connector>`)), noProvenance);
  const otherElement = new RegExp(`(<element xmi:idref="${deltaRefId}"[^>]*>(?:\\n(?!</element>).*)*?\\n<tags>\\n)`);
  assert.ok(otherElement.test(without));
  assert.match(against(without.replace(otherElement, "$1" + bothTags + "\n")), noProvenance); // held by another element than the one they name
  // A referenced object must be a UML definition in a valid position: a packagedElement or ownedComment of a package,
  // a generalization of a class, in no namespace. The same id on anything else is not the object.
  const notDefined = /\(EX-CONCEPT\/bo-delta\) is not defined inside the root package of the prerequisite XMI of EX-CONCEPT/;
  const deltaRefDef = new RegExp(`<packagedElement xmi:type="uml:Class" xmi:id="${deltaRefId}"([^>]*)>\\n</packagedElement>`);
  assert.ok(deltaRefDef.test(own.xmi));
  const deltaRefAs = (text) => against(own.xmi.replace(deltaRefDef, text));
  assert.match(deltaRefAs(`<packagedElement xmi:type="uml:Class" xmi:id="EAID_WRAP">\n<packagedElement xmi:type="uml:Class" xmi:id="${deltaRefId}"$1>\n</packagedElement>\n</packagedElement>`), notDefined); // nested in a class
  assert.match(deltaRefAs(`<ownedComment xmi:type="uml:Class" xmi:id="${deltaRefId}"$1>\n</ownedComment>`), notDefined); // a class in the role of a comment
  assert.match(deltaRefAs(`<ownedAttribute xmi:type="uml:Class" xmi:id="${deltaRefId}"$1>\n</ownedAttribute>`), notDefined); // not a definition element
  assert.match(deltaRefAs(`<packagedElement xmlns="urn:autre" xmi:type="uml:Class" xmi:id="${deltaRefId}"$1>\n</packagedElement>`), notDefined); // element of a foreign namespace
  assert.match(deltaRefAs(`<packagedElement xmi:type="uml:Package" xmi:id="EAPK_INNER">\n<packagedElement xmi:type="uml:Class" xmi:id="${deltaRefId}"$1>\n</packagedElement>\n</packagedElement>`), /^$/); // in a nested package: valid
  assert.match(against(without.replace("</xmi:XMI>", `<xmi:Extension extender="x">\n<packagedElement xmi:type="uml:Class" xmi:id="EAID_ELSEWHERE"/>\n</xmi:Extension>\n</xmi:XMI>`).split(deltaRefId).join("EAID_TMP").replace("EAID_ELSEWHERE", deltaRefId)), /root package carries \[\]/);
  // The root itself must be a definition: a packagedElement in no namespace. Its type, id and tags alone do not make it one.
  const notRoot = /XMI: the object under uml:Model is not a packagedElement \(in no namespace\) defining the root uml:Package/;
  const foreignRoot = own.xmi.replace(rootOpen, `<packagedElement xmlns="urn:autre" xmi:type="uml:Package" xmi:id="${rootId}"`);
  const renamedRoot = own.xmi.replace(rootOpen, `<ownedMember xmi:type="uml:Package" xmi:id="${rootId}"`).replace("</packagedElement>\n</uml:Model>", "</ownedMember>\n</uml:Model>");
  assert.ok(foreignRoot !== own.xmi && renamedRoot.includes("</ownedMember>\n</uml:Model>"));
  for (const xmi of [foreignRoot, renamedRoot]) {
    assert.match(against(xmi), notRoot); // at the verification boundary
    assert.throws(() => inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi }), notRoot); // at the in-memory loading boundary
    const store = scratch(); // at the file loading boundary, with a manifest that describes the files exactly
    const modelText = JSON.stringify(own.model);
    for (const [ext, text] of [["model.json", modelText], ["js", own.js], ["xmi", xmi], ["set.json", JSON.stringify(setManifest("EX-CONCEPT", "EX-CONCEPT", own.plan.fingerprint, { "model.json": modelText, js: own.js, xmi }))]]) writeFileSync(join(store, "EX-CONCEPT." + ext), text);
    assert.throws(() => loadPrerequisite(store, "EX-CONCEPT"), notRoot);
    writeFileSync(join(store, "EX-CONCEPT.xmi"), own.xmi);
    writeFileSync(join(store, "EX-CONCEPT.set.json"), JSON.stringify(setManifest("EX-CONCEPT", "EX-CONCEPT", own.plan.fingerprint, { "model.json": modelText, js: own.js, xmi: own.xmi })));
    assert.equal(loadPrerequisite(store, "EX-CONCEPT").fingerprint, own.plan.fingerprint); // the same store with the real XMI loads
  }
  // ... and the same document under other prefixes is the same document.
  const reprefixed = own.xmi.replace("xmlns:uml=", "xmlns:u=").replace("xmlns:xmi=", "xmlns:m=").split("uml:").join("u:").split("xmi:").join("m:");
  assert.ok(!reprefixed.includes("uml:") && !reprefixed.includes("xmi:"));
  assert.equal(against(reprefixed), "");
  // The root must be a real uml:Package with an id; the two tagged values may come in either order.
  const rootTag = `<packagedElement xmi:type="uml:Package" xmi:id="${rootId}"`;
  assert.ok(own.xmi.includes(rootTag));
  assert.match(against(own.xmi.replace(rootTag, `<packagedElement xmi:type="uml:Class" xmi:id="${rootId}"`)), /prerequisite XMI of EX-CONCEPT: the object under uml:Model is uml:Class with id "EAPK_[0-9A-F_]+", a uml:Package with an id expected/);
  assert.match(against(own.xmi.replace(rootTag, `<packagedElement xmi:id="${rootId}"`)), /the object under uml:Model is untyped with id/);
  assert.match(against(own.xmi.replace(rootTag, '<packagedElement xmi:type="uml:Package"')), /is uml:Package with id "", a uml:Package with an id expected/);
  const swappedTags = own.xmi.replace(entryTag, "@@").replace(printTag, entryTag).replace("@@", printTag);
  assert.ok(swappedTags !== own.xmi && swappedTags.indexOf(printTag) < swappedTags.indexOf(entryTag));
  assert.equal(against(swappedTags), "");
  assert.match(against(own.xmi.replace(printTag, entryTag.replace('xmi:id="', 'xmi:id="X'))), /the root package carries \[engram_entry, engram_entry\]/);
  // A referenced GUID must be carried by the kind of object this file takes it for.
  const classTag = `<packagedElement xmi:type="uml:Class" xmi:id="${deltaRefId}"`;
  assert.ok(own.xmi.includes(classTag));
  assert.match(against(own.xmi.replace(classTag, `<packagedElement xmi:type="uml:Package" xmi:id="${deltaRefId}"`)), /\(EX-CONCEPT\/bo-delta\) is a uml:Package in the prerequisite XMI of EX-CONCEPT, uml:Class expected/);
  const linkId = `EAID_${guid("EX-CONCEPT", "connector", "r-alpha-bravo").replace(/-/g, "_")}`, linkTag = `<packagedElement xmi:type="uml:Association" xmi:id="${linkId}"`;
  assert.ok(own.xmi.includes(linkTag));
  assert.match(against(own.xmi.replace(linkTag, `<packagedElement xmi:type="uml:Realization" xmi:id="${linkId}"`)), /\(EX-CONCEPT\/r-alpha-bravo\) is a uml:Realization in the prerequisite XMI of EX-CONCEPT, uml:Association expected/);
  // A referenced specialization is a generalization nested in its specific class. EX-CONCEPT carries none: the case runs
  // on a copy of EX-CONCEPT with one specialization added.
  const specBase = fromBundle(entry("EX-CONCEPT"));
  assert.ok(!specBase.connectors.some((c) => c.type === "Specialization"));
  specBase.elements.push({ id: "bo-entente", package: null, name: "Entente", type: "BusinessObject", notes: "", tags: { engram_id: "bo-entente" }, attributes: [] });
  specBase.connectors.push({ id: "r-entente-contexte", type: "Specialization", source: "bo-entente", target: "bo-context", name: "est une sorte de", sourceCard: "", targetCard: "", notes: "" });
  specBase.diagrams[0].elements.push("bo-entente");
  const specOwn = generate(specBase);
  allOk(specOwn);
  const specId = `EAID_${guid("EX-CONCEPT", "connector", "r-entente-contexte").replace(/-/g, "_")}`, specTag = `<generalization xmi:type="uml:Generalization" xmi:id="${specId}"`;
  assert.ok(specOwn.xmi.includes(specTag)); // nested in its class
  const specG = generate(overlay(specBase), { references: [{ entry: "EX-CONCEPT", fingerprint: specOwn.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: specOwn.js, xmi: specOwn.xmi })] });
  allOk(specG); // found as a generalization
  assert.ok(specG.plan.connectors.some((c) => c.id === "r-entente-contexte" && c.ref));
  const specAgainst = (xmi) => verify(specG.plan, specG.js, specG.xmi, [pre("EX-CONCEPT", specOwn.js, xmi)]).filter((r) => !r.ok).map((r) => r.detail).join("\n");
  assert.equal(specAgainst(specOwn.xmi), "");
  assert.match(specAgainst(specOwn.xmi.replace(specTag, `<generalization xmi:type="uml:Association" xmi:id="${specId}"`)), /\(EX-CONCEPT\/r-entente-contexte\) is not defined inside the root package of the prerequisite XMI of EX-CONCEPT/);
  const twoRoots = own.xmi.replace("</uml:Model>", '<packagedElement xmi:type="uml:Package" xmi:id="EAPK_OTHER" name="x"/>\n</uml:Model>');
  assert.match(against(twoRoots), /prerequisite XMI of EX-CONCEPT: 2 object\(s\) directly under uml:Model \(uml:Package, uml:Package\), exactly one root package expected/);
  // root.references in the model and the caller's list are one list; a fingerprint is mandatory.
  const declared = overlay(); declared.root.references = [{ entry: "EX-CONCEPT", fingerprint: own.plan.fingerprint }];
  assert.deepEqual(generate(declared, { prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi: own.xmi })] }).plan.needs, g.plan.needs);
  declared.root.references = ["EX-CONCEPT"];
  assert.throws(() => generate(declared), /reference EX-CONCEPT: the fingerprint this model was built against is required/);
  declared.root.references = [{ entry: "EX-CONCEPT", fingerprint: FP2 }];
  assert.throws(() => generate(declared, { references: [{ entry: "EX-CONCEPT", fingerprint: own.plan.fingerprint }] }), /two different fingerprints/);
});
