import {
  createEngramMesh,
  meshTextJsonClient,
} from "@sentropic/engram/llm-mesh";

if (typeof createEngramMesh !== "function") {
  throw new Error("Missing ESM mesh export: createEngramMesh");
}
if (typeof meshTextJsonClient !== "function") {
  throw new Error("Missing ESM mesh export: meshTextJsonClient");
}

console.log("ESM mesh runtime exports verified");
