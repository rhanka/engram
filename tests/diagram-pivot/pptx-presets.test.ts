import { expect, it, vi } from "vitest";
import { nodePreset } from "../../src/diagram-pivot/pptx/presets.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { connectionSite } from "../../src/diagram-pivot/pptx/sites.js";
import { attr, child, children, ids, page, slot, style } from "./pptx-node-fixture.js";

// Independent catalogue. English labels are the PascalCase forms of the type IDs.
const catalogue = [
  ["application-collaboration", "rect", "application", "collaboration", "Collaboration applicative"],
  ["application-component", "rect", "application", "component", "Composant applicatif"],
  ["application-event", "roundRect", "application", "event", "Événement applicatif"],
  ["application-function", "roundRect", "application", "function", "Fonction applicative"],
  ["application-interaction", "roundRect", "application", "interaction", "Interaction applicative"],
  ["application-interface", "rect", "application", "interface", "Interface applicative"],
  ["application-process", "roundRect", "application", "process", "Processus applicatif"],
  ["application-service", "roundRect", "application", "service", "Service applicatif"],
  ["artifact", "foldedCorner", "technology", "artifact", "Artefact"],
  ["assessment", "octagon", "motivation", "assessment", "Évaluation"],
  ["business-actor", "rect", "business", "actor", "Acteur métier"],
  ["business-collaboration", "rect", "business", "collaboration", "Collaboration métier"],
  ["business-event", "roundRect", "business", "event", "Événement métier"],
  ["business-function", "roundRect", "business", "function", "Fonction métier"],
  ["business-interaction", "roundRect", "business", "interaction", "Interaction métier"],
  ["business-interface", "rect", "business", "interface", "Interface métier"],
  ["business-object", "rect", "business", "object", "Objet métier"],
  ["business-process", "roundRect", "business", "process", "Processus métier"],
  ["business-role", "rect", "business", "role", "Rôle métier"],
  ["business-service", "roundRect", "business", "service", "Service métier"],
  ["capability", "roundRect", "strategy", "capability", "Capacité"],
  ["communication-network", "rect", "technology", "communication-network", "Réseau de communication"],
  ["constraint", "octagon", "motivation", "constraint", "Contrainte"],
  ["contract", "rect", "business", "contract", "Contrat"],
  ["course-of-action", "roundRect", "strategy", "course-of-action", "Ligne de conduite"],
  ["data-object", "rect", "application", "object", "Objet de données"],
  ["deliverable", "flowChartDocument", "implementation", "representation", "Livrable"],
  ["device", "cube", "technology", "device", "Dispositif"],
  ["distribution-network", "rect", "physical", "distribution-network", "Réseau de distribution"],
  ["driver", "octagon", "motivation", "driver", "Facteur de motivation"],
  ["equipment", "cube", "physical", "equipment", "Équipement"],
  ["facility", "cube", "physical", "facility", "Installation"],
  ["gap", "flowChartDocument", "implementation", "gap", "Écart"],
  ["goal", "octagon", "motivation", "goal", "Objectif"],
  ["grouping", "rect", "grouping", undefined, "Regroupement"],
  ["implementation-event", "roundRect", "implementation", "event", "Événement de mise en œuvre"],
  ["junction", "ellipse", "junction", "junction-and", "Jonction"],
  ["location", "rect", "location", "location", "Lieu"],
  ["material", "rect", "physical", "material", "Matériau"],
  ["meaning", "octagon", "motivation", "meaning", "Signification"],
  ["node", "cube", "technology", "node", "Nœud"],
  ["outcome", "octagon", "motivation", "outcome", "Résultat"],
  ["path", "rect", "technology", "path", "Chemin"],
  ["plateau", "rect", "implementation", "plateau", "Plateau"],
  ["principle", "octagon", "motivation", "principle", "Principe"],
  ["product", "rect", "business", "product", "Produit"],
  ["representation", "flowChartDocument", "business", "representation", "Représentation"],
  ["requirement", "octagon", "motivation", "requirement", "Exigence"],
  ["resource", "rect", "strategy", "resource", "Ressource"],
  ["stakeholder", "octagon", "motivation", "role", "Partie prenante"],
  ["system-software", "rect", "technology", "system-software", "Logiciel système"],
  ["technology-collaboration", "rect", "technology", "collaboration", "Collaboration technologique"],
  ["technology-event", "roundRect", "technology", "event", "Événement technologique"],
  ["technology-function", "roundRect", "technology", "function", "Fonction technologique"],
  ["technology-interaction", "roundRect", "technology", "interaction", "Interaction technologique"],
  ["technology-interface", "rect", "technology", "interface", "Interface technologique"],
  ["technology-process", "roundRect", "technology", "process", "Processus technologique"],
  ["technology-service", "roundRect", "technology", "service", "Service technologique"],
  ["value", "octagon", "motivation", "value", "Valeur"],
  ["value-stream", "roundRect", "strategy", "value-stream", "Chaîne de valeur"],
  ["work-package", "roundRect", "implementation", "work-package", "Lot de travaux"],
] as const;

it("covers 61 distinct concrete types", () => expect(new Set(catalogue.map(r => r[0])).size).toBe(61));

it.each(catalogue)("renders %s as one editable %s in both locales", (type, preset, layer, icon, fr) => {
  const p = page(type);
  const visual = nodePreset(p.pivot.elements[0]!, style);
  if (visual.status !== "ok") throw Error(JSON.stringify(visual));
  expect(visual.icon).toBe(icon);
  const en = type.split("-").map(word => word[0]!.toUpperCase() + word.slice(1)).join("");
  for (const locale of ["fr", "en"] as const) {
    const result = render(slot, p, ids, { ...style, locale });
    if ("status" in result) throw Error(JSON.stringify(result));
    expect(result.objects.map(o => o.name)).toEqual(["p:sp", "p:sp"]);
    const node = result.objects[1]!;
    const props = child(node, "p:spPr");
    expect(attr(child(props, "a:prstGeom"), "prst")).toBe(preset);
    expect(attr(child(child(props, "a:solidFill"), "a:srgbClr"), "val")).toBe(style.layerColours[layer]);
    const dash = children(child(props, "a:ln"), "a:prstDash").map(d => attr(d, "val"));
    expect(dash).toEqual(type === "grouping" ? ["dash"] : []);
    const paragraphs = children(child(node, "p:txBody"), "a:p");
    expect(paragraphs.map(para => child(child(para, "a:r"), "a:t").children))
      .toEqual([[locale === "fr" ? fr : en], ["Équipe & <A>"]]);
    const band = ["business-object", "data-object", "contract", "product"].includes(type);
    expect(result.approximations.key).toEqual([...(icon ? ["icon-dropped"] : []), ...(band ? ["style-dropped"] : [])]);
  }
});

it.each(["and", "or"])("resolves junction operator %s", operator => {
  const junction = page("junction", { operator }).pivot.elements[0]!;
  expect(nodePreset(junction, style)).toMatchObject({ status: "ok", icon: `junction-${operator}` });
});

it("refuses unknown types and unresolved layer colours", () => {
  expect(render(slot, page("other"), ids, style)).toHaveProperty("status", "refused");
  expect(render(slot, page(), ids, { ...style, layerColours: {} })).toHaveProperty("status", "refused");
});

it("rejects a changed notation digest even when the table is available", async () => {
  vi.resetModules();
  vi.doMock("../../src/diagram-pivot/notation-table.js", () => ({
    NOTATION_TABLE: {
      pin: { id: "diagram-notation", version: "2", contentDigest: "0".repeat(64) },
      rows: [{
        profile: "archimate@2", type: "business-actor", role: "notation-node", shape: "rect-square",
        label: { en: "BusinessActor", fr: "Acteur métier" }, layerToken: "business", icon: "actor",
      }],
    },
  }));
  try {
    const fresh = await import("../../src/diagram-pivot/pptx/shapes.js");
    expect(fresh.render(slot, page(), ids, style)).toMatchObject({ status: "refused", diagnostics: [{ path: "pin" }] });
  } finally {
    vi.doUnmock("../../src/diagram-pivot/notation-table.js");
    vi.resetModules();
  }
});

it("selects cardinal connection sites, skipping diagonal sites", () => {
  for (const preset of ["rect", "roundRect", "foldedCorner", "flowChartDocument", "cube", "octagon", "ellipse"] as const) {
    const sites = (["top", "left", "bottom", "right"] as const).map(side => connectionSite(preset, side));
    expect(sites).toEqual(preset === "octagon" || preset === "ellipse" ? [0, 2, 4, 6] : [0, 1, 2, 3]);
  }
});
