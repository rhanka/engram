// node --test scripts/sparx/test/verify-only-readback.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { populate, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { RELEASED_RUNTIMES, RUNTIME, TAIL } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite } from "../sparx.mjs";
import { entry, overlay, sample } from "./helpers.mjs";

test("verify-only and read-back: the connector inventory, the owning package of each element, the bounds of the diagram objects", () => {
  const root = generate(fromBundle(entry("EX-CONCEPT")));
  const verifyOnly = (js, mock) => {
    const before = mock.snapshot();
    const r = runInMock(js, { mock, globals: { ENGRAM_SPARX_VERIFY: true } });
    assert.equal(mock.snapshot(), before, "verify-only changed the repository");
    return r;
  };
  const imported = () => { const m = createEaMock({}); populate(m); runInMock(root.js, { mock: m }); return m; };
  const el = (m, name) => m.saved.elements.find((e) => !e.$deleted && e.$db.Name === name && e.$package.$db.Name.startsWith("EX-CONCEPT"));
  const link = (m, from, to, tag) => { const c = el(m, from).Connectors.AddNew("ajout", "Association"); c.SupplierID = el(m, to).ElementID; c.Update(); if (tag) { const t = c.TaggedValues.AddNew("engram_id", tag); t.Update(); } };
  const failed = (r, ...patterns) => {
    assert.match(r.verdict, /^engram-sparx VERIFY: FAILED - EX-CONCEPT - /);
    for (const p of patterns) assert.ok(r.mock.output.some((l) => p.test(l)), String(p) + "\n" + r.mock.output.filter((l) => /ERROR/.test(l)).join("\n"));
  };
  // N1. An extra connector inside the import, without identity.
  let m = imported();
  link(m, "Alpha", "Bravo");
  failed(verifyOnly(root.js, m), /^ERROR \[readback\] inventory: connector \d+ 'ajout' \(Association, engram_id none\) from element \d+ to element \d+: not a connector of the plan, between two elements of the import$/);
  // ... an identity of the plan carried again, between other ends.
  m = imported();
  link(m, "Alpha", "Charlie", "r-alpha-bravo");
  failed(verifyOnly(root.js, m), /^ERROR \[readback\] inventory: connector \d+ 'ajout' \(Association, engram_id r-alpha-bravo\) .*: not a connector of the plan, between two elements of the import$/, /^ERROR \[readback\] r-alpha-bravo: engram_id r-alpha-bravo carried by 2 connectors with an end in the import$/);
  // ... a link to content outside any import.
  m = imported();
  const outside = m.saved.elements.find((e) => e.$db.Name === "Autre");
  const c = el(m, "Alpha").Connectors.AddNew("ajout", "Association"); c.SupplierID = outside.ElementID; c.Update();
  failed(verifyOnly(root.js, m), /: not a connector of the plan, to an element outside any import$/);
  // N4. A connector to another import is accepted only on positive proof: the plan of a dependent, given to the
  // verifier as its builder file, requires this entry with this fingerprint, its import is there with its own
  // fingerprint, and it declares that connector, identity and ends.
  const gap = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: root.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: root.js, xmi: root.xmi })] });
  const withGap = () => { const w = createEaMock({ fileSystem: true }); populate(w); runInMock(root.js, { mock: w }); assert.match(runInMock(gap.js, { mock: w }).verdict, /^engram-sparx RESULT: OK /); w.files.set("C:\\sets\\EX-GAP.js", { text: gap.js }); return w; };
  const given = (js, w, files) => { const before = w.snapshot(); const r = runInMock(js, { mock: w, globals: { ENGRAM_SPARX_VERIFY: files } }); assert.equal(w.snapshot(), before); assert.equal(r.context.ENGRAM_SPARX_VERIFY, false); return r; };
  // Without the dependent's plan, its connectors are unverifiable: FAILED, never OK.
  m = withGap();
  failed(verifyOnly(root.js, m), /: not a connector of the plan, to an element of EX-GAP, declared by no dependent plan given to the verifier \(unverifiable\)$/);
  // With it: its two connectors to EX-CONCEPT (a realization and a note link) are proven and left out.
  const proven = given(root.js, m, ["C:\\sets\\EX-GAP.js"]);
  assert.match(proven.verdict, /^engram-sparx VERIFY: OK - EX-CONCEPT - 0 error\(s\), 0 warning\(s\) /);
  assert.ok(proven.mock.output.includes("engram-sparx: 2 connector(s) declared by the dependent plan(s) given, left out of the comparison"));
  assert.match(verifyOnly(gap.js, m).verdict, /^engram-sparx VERIFY: OK - EX-GAP - 0 error\(s\), 0 warning\(s\) /);
  // ... a connector the dependent's plan does not declare, even between its import and this one, stays an error.
  m = withGap();
  const person = m.saved.elements.find((e) => !e.$deleted && e.$db.Name === "Person");
  let x = person.Connectors.AddNew("ajout", "Association"); x.SupplierID = el(m, "Bravo").ElementID; x.Update();
  failed(given(root.js, m, ["C:\\sets\\EX-GAP.js"]), /: not a connector of the plan, to an element of EX-GAP, declared by no dependent plan given to the verifier \(unverifiable\)$/);
  // ... so does the dependent's own verification.
  const dep = verifyOnly(gap.js, m);
  assert.match(dep.verdict, /^engram-sparx VERIFY: FAILED - EX-GAP - /);
  assert.ok(dep.mock.output.some((l) => /: not a connector of the plan, to an element of EX-CONCEPT, which this import references$/.test(l)));
  // ... and a declared identity carried again on the declared ends: the second one is not proven, and the identity is counted.
  m = withGap();
  const real = m.saved.connectors.find((c) => !c.$deleted && c.TaggedValues.all.some((t) => t.$db.Value === "real-1"));
  const person2 = m.saved.elements.find((e) => !e.$deleted && e.$db.Name === "Person");
  x = person2.Connectors.AddNew("copie", "Realisation"); x.SupplierID = real.$db.SupplierID; x.Update(); const t = x.TaggedValues.AddNew("engram_id", "real-1"); t.Update();
  failed(given(root.js, m, ["C:\\sets\\EX-GAP.js"]), /'copie' \(Realisation, engram_id real-1\) .*: not a connector of the plan, to an element of EX-GAP, declared by no dependent plan given to the verifier \(unverifiable\)$/);
  // N6. The same dependent import given twice - the same path, or another path to the same plan - is refused by its
  // package, and a declaration proves one connector only: the copy stays unverifiable either way.
  m.files.set("C:\\autre\\copie-GAP.js", { text: gap.js });
  for (const files of [["C:\\sets\\EX-GAP.js", "C:\\sets\\EX-GAP.js"], ["C:\\sets\\EX-GAP.js", "C:\\autre\\copie-GAP.js"]]) {
    const twice = given(root.js, m, files);
    failed(twice, /'copie' \(Realisation, engram_id real-1\) .*: not a connector of the plan, to an element of EX-GAP, declared by no dependent plan given to the verifier \(unverifiable\)$/,
      new RegExp("^ERROR \\[verify\\] dependent " + files[1].replace(/\\/g, "\\\\").replace(/\./g, "\\.") + ": its import .* is already given by C:\\\\sets\\\\EX-GAP\\.js$"));
    assert.ok(twice.mock.output.includes("engram-sparx: 2 connector(s) declared by the dependent plan(s) given, left out of the comparison"));
  }
  // ... and with the repeated path alone, without the copy, the repetition still fails the verification.
  const clean = withGap();
  clean.files.set("C:\\autre\\copie-GAP.js", { text: gap.js });
  failed(given(root.js, clean, ["C:\\sets\\EX-GAP.js", "C:\\autre\\copie-GAP.js"]), /is already given by C:\\sets\\EX-GAP\.js$/);
  // Two independent imports, a connector added by hand between them, reusing an identity of A: unverifiable in A,
  // and the identity is counted across imports.
  const mlde = generate(fromBundle(entry("EX-ERD")));
  m = imported();
  runInMock(mlde.js, { mock: m });
  const entity = m.saved.elements.find((e) => !e.$deleted && e.$package.$db.Name.startsWith("EX-ERD"));
  x = el(m, "Alpha").Connectors.AddNew("ajout", "Association"); x.SupplierID = entity.ElementID; x.Update();
  const tv = x.TaggedValues.AddNew("engram_id", "r-alpha-bravo"); tv.Update();
  failed(verifyOnly(root.js, m), /: not a connector of the plan, to an element of EX-ERD, declared by no dependent plan given to the verifier \(unverifiable\)$/, /^ERROR \[readback\] r-alpha-bravo: engram_id r-alpha-bravo carried by 2 connectors with an end in the import$/);
  // ... and giving the plan of B, which requires nothing of A, proves nothing: refused by name.
  const fsMock = createEaMock({ fileSystem: true }); populate(fsMock); runInMock(root.js, { mock: fsMock }); runInMock(mlde.js, { mock: fsMock });
  fsMock.files.set("C:\\sets\\EX-ERD.js", { text: mlde.js });
  failed(given(root.js, fsMock, ["C:\\sets\\EX-ERD.js"]), /^ERROR \[verify\] dependent C:\\sets\\EX-ERD\.js: its plan EX-ERD does not require EX-CONCEPT with fingerprint sha256:[0-9a-f]{64}$/);
  // A file that is not a builder, or whose literal is code, is refused before anything is evaluated.
  fsMock.files.set("C:\\sets\\x.js", { text: gap.js.replace('"name": ', '"name": (function () { return ""; })() + ') });
  failed(given(root.js, fsMock, ["C:\\sets\\x.js"]), /^ERROR \[verify\] dependent C:\\sets\\x\.js: C:\\sets\\x\.js: the PLAN literal is not JSON data \(unexpected character at character \d+\)$/);
  // N8. Read by a strict JSON parser, nothing evaluated: arithmetic the json2 test let through is refused, so are a
  // trailing comma, a duplicate key, a leading zero, a single-quoted string and data after the literal.
  const literal = (js, edit) => { const at = js.indexOf("\nvar PLAN = "), end = js.indexOf("\n};\n", at); return js.slice(0, at + 12) + edit(js.slice(at + 12, end + 2)) + js.slice(end + 2); };
  for (const [edit, why] of [
    [(l) => l.replace(/"b": (\d+)/, '"b": $1-1'), /',' or '}' expected/],
    [(l) => l.replace(/"b": (\d+)/, '"b": 1+$1'), /',' or '}' expected/],
    [(l) => l.replace(/\n}$/, ",\n}"), /key expected/],
    [(l) => l.replace(/^{\n/, '{\n "entry": "EX-GAP",\n'), /key 'entry' refused/],
    [(l) => l.replace(/"b": (\d+)/, '"b": 0$1'), /',' or '}' expected/],
    [(l) => l.replace(/"entry": "EX-GAP"/, "\"entry\": 'EX-GAP'"), /unexpected character/],
    [(l) => l + " 1", /data after the value/]]) {
    const edited = literal(gap.js, edit);
    assert.notEqual(edited, gap.js, String(why));
    fsMock.files.set("C:\\sets\\z.js", { text: edited });
    failed(given(root.js, fsMock, ["C:\\sets\\z.js"]), new RegExp("^ERROR \\[verify\\] dependent C:\\\\sets\\\\z\\.js: C:\\\\sets\\\\z\\.js: the PLAN literal is not JSON data \\(" + why.source));
  }
  // ... and the parser reads the real literal as JSON.parse does (escapes, \\u sequences, numbers included).
  fsMock.files.set("C:\\sets\\u.js", { text: literal(gap.js, (l) => l.replace(/"entry": "EX-GAP"/, '"entry": "EX\\u002dGAP"')) });
  const sameAsParse = given(root.js, fsMock, ["C:\\sets\\u.js"]);
  assert.ok(sameAsParse.mock.output.some((l) => /^engram-sparx: dependent EX-GAP given, not imported in this repository$/.test(l)), sameAsParse.mock.output.join("\n"));
  fsMock.files.set("C:\\sets\\y.js", { text: "Repository.Models.DeleteAt(0, false);" });
  failed(given(root.js, fsMock, ["C:\\sets\\y.js"]), /is not a engram-sparx builder$/);
  // N2. An element moved to another package of the same import: same counts, identity and properties.
  const g = generate(sample());
  const gm = createEaMock({});
  runInMock(g.js, { mock: gm });
  const pkgOf = (name) => gm.saved.packages.find((p) => p.$db.Name === name);
  const moved = gm.saved.elements.find((e) => e.$db.Name === "Donnée");
  pkgOf("Enfant").Elements.all.splice(pkgOf("Enfant").Elements.all.indexOf(moved), 1);
  pkgOf("Parent").Elements.all.push(moved);
  moved.$db.PackageID = pkgOf("Parent").PackageID;
  const mv = verifyOnly(g.js, gm);
  assert.match(mv.verdict, new RegExp(`^engram-sparx VERIFY: FAILED - DEMO - 1 error\\(s\\), .* - first error: ERROR \\[readback\\] do: is in the package ${pkgOf("Parent").PackageID}, expected p-child \\(${pkgOf("Enfant").PackageID}\\) - \\d+ ms$`));
  // N3. A diagram object moved by hand: its bounds differ from the plan, a warning (cosmetic).
  m = imported();
  const box = m.saved.diagramObjects.find((o) => !o.$deleted && o.$db.ElementID === el(m, "Alpha").ElementID);
  box.$db.left += 15;
  const geo = verifyOnly(root.js, m);
  assert.match(geo.verdict, /^engram-sparx VERIFY: OK - EX-CONCEPT - 0 error\(s\), 1 warning\(s\) /);
  assert.ok(geo.mock.output.some((l) => /^WARN  \[readback\] \S+: 1 object\(s\) not at the bounds of the plan \(cosmetic\); first: bo-alpha at l=\d+;r=\d+;t=-\d+;b=-\d+; planned l=\d+;r=\d+;t=\d+;b=\d+ \(top and bottom with the inverted sign on this diagram\)$/.test(l)), geo.mock.output.filter((l) => /WARN/.test(l)).join("\n"));
  // N5. top and bottom: the planned pair, or both inverted, one convention per diagram - never each value on its own.
  const bounds = (edit) => { const b = imported(); edit(b); return verifyOnly(root.js, b); };
  const objectsOf = (b) => b.saved.diagramObjects.filter((o) => !o.$deleted && o.$diagram.$package.$db.Name.startsWith("EX-CONCEPT"));
  const half = bounds((b) => { const o = objectsOf(b).find((d) => d.$db.ElementID === el(b, "Alpha").ElementID); o.$db.bottom = -o.$db.bottom; });
  assert.match(half.verdict, /^engram-sparx VERIFY: OK - EX-CONCEPT - 0 error\(s\), 1 warning\(s\) /);
  assert.ok(half.mock.output.some((l) => /^WARN  \[readback\] \S+: 1 object\(s\) not at the bounds of the plan \(cosmetic\); first: bo-alpha at l=\d+;r=\d+;t=-\d+;b=\d+;/.test(l)));
  const flipped = bounds((b) => { for (const o of objectsOf(b)) { o.$db.top = -o.$db.top; o.$db.bottom = -o.$db.bottom; } });
  assert.match(flipped.verdict, /^engram-sparx VERIFY: OK - EX-CONCEPT - 0 error\(s\), 0 warning\(s\) /); // the planned pair everywhere
  const mixed = bounds((b) => { const o = objectsOf(b).find((d) => d.$db.ElementID === el(b, "Alpha").ElementID); o.$db.top = -o.$db.top; o.$db.bottom = -o.$db.bottom; });
  assert.match(mixed.verdict, /^engram-sparx VERIFY: OK - EX-CONCEPT - 0 error\(s\), 1 warning\(s\) /); // one object of another convention
});
