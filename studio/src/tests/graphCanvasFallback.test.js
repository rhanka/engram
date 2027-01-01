import { createGraphRenderer } from "@sentropic/graph";
import { mount, tick, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import GraphCanvas from "../components/GraphCanvas.svelte";

vi.mock("@sentropic/graph", async (importOriginal) => {
  const graph = await importOriginal();
  return { ...graph, createGraphRenderer: vi.fn(graph.createGraphRenderer) };
});

vi.mock("svelte", async (importOriginal) => {
  const svelte = await importOriginal();
  return { ...svelte, tick: vi.fn(svelte.tick) };
});

const { tick: flush } = await vi.importActual("svelte");
const { createGraphRenderer: createRenderer } = await vi.importActual("@sentropic/graph");

const scene = {
  nodes: [
    { id: "fixture-a", label: "Invented A", x: 5000, y: 5000 },
    { id: "fixture-b", label: "Invented B", x: 5040, y: 5000 },
  ],
  edges: [],
};

let target;
let instance;
let contexts;
let getContext;

const surface = () => target.querySelector(".canvas-element");
const badge = () => target.querySelector(".render-indicator");
const centers = (canvas) => contexts.get(canvas)?.arc.mock.calls.map(([x, y]) => [x, y]);

function boot(props = {}) {
  target = document.body.appendChild(document.createElement("div"));
  instance = mount(GraphCanvas, { target, props: { scene, ...props } });
}

function simulateWebGL(canvas, options) {
  // Use the real Canvas2D drawing path as a recorder for the simulated WebGL renderer.
  const renderer = createRenderer(canvas, { ...options, backend: "canvas2d" });
  const snapshot = renderer.snapshot.bind(renderer);
  vi.spyOn(renderer, "snapshot").mockImplementation(() => ({ ...snapshot(), backend: "webgl" }));
  vi.spyOn(renderer, "destroy");
  return renderer;
}

function pointer(canvas, type, clientX, clientY) {
  canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }));
}

function lose(canvas) {
  canvas.dispatchEvent(new Event("webglcontextlost"));
}

beforeEach(() => {
  contexts = new Map();
  getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (type) {
    if (type !== "2d") return null;
    if (!contexts.has(this)) {
      const ctx = {
        clearRect: vi.fn(() => ctx.arc.mockClear()),
        arc: vi.fn(),
        setLineDash() {},
        save() {},
        restore() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        stroke() {},
        fill() {},
      };
      contexts.set(this, ctx);
    }
    return contexts.get(this);
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, width: 800, height: 600,
  });
});

afterEach(async () => {
  if (instance) await unmount(instance);
  instance = null;
  target?.remove();
  createGraphRenderer.mockReset();
  tick.mockReset();
  vi.restoreAllMocks();
});

describe("GraphCanvas WebGL fallback", () => {
  it.each(["unavailable", "initialization failure"])(
    "draws the fitted graph inside the mounted Canvas2D surface after WebGL is %s",
    async (failure) => {
      if (failure === "initialization failure") {
        getContext.mockImplementationOnce(() => ({ createShader: () => null }));
      }
      boot();
      await flush();
      await flush();

      expect(badge()?.textContent).toContain("WebGL2 unavailable");
      const canvas = surface();
      expect([canvas.width, canvas.height]).toEqual([800, 600]);
      const points = centers(canvas);
      expect(new Set(points?.map(([x, y]) => `${x},${y}`)).size).toBe(2);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(canvas.width);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(canvas.height);
      }
    },
  );

  it.each(["pan", "drag"])("preserves the view and ends an active %s on context loss", async (gesture) => {
    createGraphRenderer.mockImplementationOnce(simulateWebGL);
    const nodes = Array.from({ length: 82 }, (_, i) => ({
      id: `fixture-${i}`, label: `Invented ${i}`, x: 5000 + (i % 10) * 40, y: 5000 + Math.floor(i / 10) * 40,
    }));
    const edges = nodes.map((node, i) => ({
      source: node.id, target: nodes[(i + 1) % nodes.length].id, type: "invented",
    }));
    boot({ scene: { nodes, edges }, labelMode: "plain" });
    await flush();

    const original = surface();
    original.setPointerCapture = vi.fn();
    expect(target.querySelectorAll(".node-label")).toHaveLength(nodes.length);
    const [x, y] = gesture === "pan" ? [10, 10] : centers(original)[0];
    const initial = centers(original);
    pointer(original, "pointerdown", x, y);
    pointer(original, "pointermove", x + 25, y + 10);
    await flush();
    expect(target.querySelector(".node-label")).toBeNull();
    const moved = centers(original);
    expect(moved).not.toEqual(initial);

    lose(original);
    await flush();
    await flush();

    const replacement = surface();
    expect(replacement).not.toBe(original);
    expect(centers(replacement)).toEqual(moved);
    expect(target.querySelectorAll(".node-label")).toHaveLength(nodes.length);
    pointer(replacement, "pointermove", 10, 10);
    expect(centers(replacement)).toEqual(moved);
  });

  it("ignores a context loss event on a replaced canvas after WebGL is restored", async () => {
    createGraphRenderer.mockImplementationOnce(simulateWebGL);
    boot();
    await flush();
    const original = surface();
    lose(original);
    await flush();
    await flush();

    createGraphRenderer.mockImplementationOnce(simulateWebGL);
    badge().click();
    await flush();
    await flush();
    const restored = surface();
    expect(restored).not.toBe(original);

    lose(original);
    await flush();
    await flush();
    expect(surface()).toBe(restored);
    expect(badge().textContent).toBe("Render: WebGL2 (beta)");
  });

  it("does not create a fallback renderer after unmount", async () => {
    let completeWait;
    tick.mockImplementationOnce(() => new Promise((resolve) => { completeWait = resolve; }));
    boot();
    await flush();
    expect(completeWait).toBeTypeOf("function");
    await unmount(instance);
    instance = null;

    completeWait();
    await flush();
    expect(createGraphRenderer).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("keeps the focused badge and accepts one retry when WebGL recovery is %s", async (recovers) => {
    boot();
    await flush();
    await flush();
    const indicator = badge();
    indicator.focus();
    const fallback = surface();
    createGraphRenderer.mockClear();
    if (recovers) createGraphRenderer.mockImplementationOnce(simulateWebGL);

    indicator.click();
    indicator.click();
    await vi.waitFor(() => {
      expect(createGraphRenderer.mock.calls.map(([, options]) => options.backend))
        .toEqual(recovers ? ["webgl"] : ["webgl", "canvas2d"]);
    });

    expect(badge()).toBe(indicator);
    expect(document.activeElement).toBe(indicator);
    expect(surface()).not.toBe(fallback);
    expect(indicator.textContent).toBe(recovers ? "Render: WebGL2 (beta)" : "WebGL2 unavailable — Canvas2D");
  });

  it("releases a fallback whose DOM flush rejects", async () => {
    const error = new Error("Invented DOM flush failure");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    tick.mockImplementationOnce(async () => {
      await flush();
      throw error;
    });
    boot();

    await vi.waitFor(() => expect(log.mock.calls.flat()).toContain(error));
    createGraphRenderer.mockImplementationOnce(simulateWebGL);
    badge().click();
    await flush();
    await flush();
    expect(badge().textContent).toBe("Render: WebGL2 (beta)");
  });

  it("logs a Canvas2D creation failure and clears the pending startup fit", async () => {
    const error = new Error("Invented Canvas2D failure");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    createGraphRenderer
      .mockImplementationOnce(createRenderer)
      .mockImplementationOnce(() => { throw error; });
    boot();
    await flush();
    await flush();

    expect(log.mock.calls.flat()).toContain(error);

    createGraphRenderer.mockImplementationOnce(simulateWebGL);
    badge().click();
    await flush();
    await flush();
    const original = surface();
    target.querySelector(".reset-view-button").click();
    original.setPointerCapture = vi.fn();
    const fitted = centers(original);
    pointer(original, "pointerdown", 10, 10);
    pointer(original, "pointermove", 35, 20);
    const panned = centers(original);
    expect(panned).not.toEqual(fitted);
    lose(original);
    await flush();
    await flush();

    expect(centers(surface())).toEqual(panned);
  });

  it.each(["switch", "context loss"])("releases the old renderer and clears its overlay after a failed %s", async (cause) => {
    const error = new Error("Invented Canvas2D switch failure");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    createGraphRenderer
      .mockImplementationOnce(simulateWebGL)
      .mockImplementationOnce(() => { throw error; });
    boot();
    await flush();
    const renderer = createGraphRenderer.mock.results[0].value;
    const overlay = contexts.get(target.querySelector(".canvas-overlay"));
    overlay.clearRect.mockClear();

    if (cause === "switch") {
      window.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true, shiftKey: true, code: "KeyX" }));
    } else {
      lose(surface());
    }
    await flush();
    await flush();

    expect(log.mock.calls.flat()).toContain(error);
    expect(overlay.clearRect).toHaveBeenCalled();
    createGraphRenderer.mockImplementationOnce(simulateWebGL);
    badge().click();
    await flush();
    await flush();
    expect(badge().textContent).toBe("Render: WebGL2 (beta)");
    expect(renderer.destroy).toHaveBeenCalledTimes(1);
  });
});
