import { tick, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import GraphCanvas from "../components/GraphCanvas.svelte";

const scene = {
  nodes: [
    { id: "fixture-a", label: "Invented A", x: -20, y: 0 },
    { id: "fixture-b", label: "Invented B", x: 20, y: 0 },
  ],
  edges: [],
};

let target;
let instance;

afterEach(async () => {
  if (instance) await unmount(instance);
  instance = null;
  target?.remove();
  vi.restoreAllMocks();
});

describe("GraphCanvas WebGL fallback", () => {
  it.each(["unavailable", "initialization failure"])(
    "draws on the mounted Canvas2D surface after WebGL is %s",
    async (failure) => {
      const fills = new Map();
      const webglCanvases = new Set();
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (type) {
        if (type !== "2d") {
          if (failure !== "initialization failure") return null;
          webglCanvases.add(this);
          return { createShader: () => null };
        }
        if (webglCanvases.has(this)) return null;
        if (!fills.has(this)) fills.set(this, vi.fn());
        return {
          clearRect() {},
          setLineDash() {},
          save() {},
          restore() {},
          beginPath() {},
          arc() {},
          stroke() {},
          fill: fills.get(this),
        };
      });
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        width: 800,
        height: 600,
      });
      target = document.body.appendChild(document.createElement("div"));
      instance = mount(GraphCanvas, { target, props: { scene } });
      await tick();
      await tick();

      expect(target.querySelector(".render-indicator")?.textContent).toContain("WebGL2 unavailable");
      const canvas = target.querySelector(".canvas-element");
      expect([canvas.width, canvas.height]).toEqual([800, 600]);
      expect(fills.get(canvas)?.mock.calls.length ?? 0).toBeGreaterThan(0);
    },
  );
});
