import {
  classifyRouteFailure,
  createEngramMesh,
  meshTextJsonClient,
  textClientToCallLlm,
} from "@sentropic/engram/llm-mesh";
import type {
  CreateEngramMeshOptions,
  MeshTextJsonClientOptions,
} from "@sentropic/engram/llm-mesh";

const values: readonly Function[] = [
  classifyRouteFailure,
  createEngramMesh,
  meshTextJsonClient,
  textClientToCallLlm,
];
const createOptions = {} as CreateEngramMeshOptions;
const clientOptions = {} as MeshTextJsonClientOptions;

void values;
void createOptions;
void clientOptions;
