import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import SelectionPanel from "../components/SelectionPanel.svelte";

const focusId = "lantern";
const sceneNode = { id: focusId, label: "Lantern", type: "Component", weight: 2 };
const longPath = `modules/${"lantern".repeat(45)}`;
const literal = "<strong>worker</strong>";

let host;
let instance;
afterEach(() => {
  if (instance) unmount(instance);
  host?.remove();
});

function renderPanel(graph, rawGraph) {
  host = document.createElement("div");
  document.body.appendChild(host);
  instance = mount(SelectionPanel, {
    target: host,
    props: {
      graph, rawGraph, focusId,
      selection: { types: [], communities: [], entities: [focusId] },
      entityCache: { [focusId]: { description: { status: "generated", description: "A component." } } },
    },
  });
  flushSync();
  return host.querySelector('aside[aria-label="Entity detail"]');
}

function findTrigger(panel, title) {
  return [...panel.querySelectorAll("button[aria-expanded]")].find(
    (button) => button.textContent.trim().startsWith(title),
  );
}

describe("EntityPanel Properties", () => {
  it("renders the selected record as text in an open section between Description and Relations", () => {
    const rawGraph = { nodes: [{
      id: focusId,
      kind: "worker",
      attributes: {
        release_role: literal,
        enabled: false,
        stages: { build: ["run-1", "run-2"], test: "unknown", nested: { secret: "hidden" } },
      },
      path: longPath,
    }] };
    const panel = renderPanel({ nodes: [sceneNode] }, rawGraph);
    expect(panel.querySelector(".entity-kicker").textContent).toBe("Component");
    const trigger = findTrigger(panel, "Properties");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const region = document.getElementById(trigger.getAttribute("aria-controls"));
    expect([...region.querySelectorAll("dt")].map((label) => label.textContent)).toEqual([
      "release role", "enabled", "stages", "kind", "path",
    ]);
    expect([...region.querySelectorAll("dd")].map((value) => value.textContent)).toEqual([
      literal, "false", "build: run-1, run-2\ntest: unknown\nnested: …", "worker", longPath,
    ]);
    expect(region.querySelector("strong")).toBeNull();

    const description = panel.querySelector("h3");
    expect(description.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(trigger.compareDocumentPosition(findTrigger(panel, "Relations")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    trigger.click();
    flushSync();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("omits kind when it matches the type displayed by the panel", () => {
    const rawGraph = { nodes: [{ id: focusId, type: "worker", kind: " Component ", role: "worker" }] };
    const panel = renderPanel({ nodes: [sceneNode] }, rawGraph);
    const trigger = findTrigger(panel, "Properties");
    expect(trigger).toBeDefined();
    const region = document.getElementById(trigger.getAttribute("aria-controls"));
    expect([...region.querySelectorAll("dt")].map((label) => label.textContent)).toEqual(["role"]);
    expect(region.querySelector("dd").textContent).toBe("worker");
  });

  it("renders properties when selection and raw graph share the same record", () => {
    const graph = { nodes: [{ ...sceneNode, role: "worker" }] };
    const panel = renderPanel(graph, graph);
    expect(findTrigger(panel, "Properties")).toBeDefined();
    expect(panel.querySelector(".entity-properties dd").textContent).toBe("worker");
  });

  it("keeps the entity detail available when only the scene has the selected node", () => {
    const panel = renderPanel({ nodes: [{ ...sceneNode, scene_field: "scene metadata" }] }, { nodes: [] });
    expect(panel.textContent).toContain("Component");
    expect(findTrigger(panel, "Properties")).toBeUndefined();
    expect(findTrigger(panel, "Relations")).toBeDefined();
  });
});
