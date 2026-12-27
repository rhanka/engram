/// <reference types="node" />

/**
 * Bridge between Engram's TextJsonGenerationClient contract and a routed
 * @sentropic/llm-mesh runtime. The host supplies routing identity, planner,
 * adapters, and auth; Engram only executes the resulting capabilities.
 */

import {
  createDefaultProviderAdapters,
  createLlmMesh,
  normalizeProviderError,
  StaticProviderRegistry,
} from "@sentropic/llm-mesh";

import {
  createEngramMeshCore,
  type CreateEngramMeshOptions,
  type EngramMesh,
  type EngramMeshResponseValidator,
  type MeshTextJsonClientOptions,
} from "./llm-mesh-core.js";
import {
  getMeshErrorAttempts,
  isRoutePlanError,
  isSeatAcquisitionError,
  type MeshAttemptCall,
} from "./llm-mesh-errors.js";

const {
  classifyRouteFailure,
  createEngramMesh,
  meshTextJsonClient,
} = createEngramMeshCore({
  createDefaultProviderAdapters,
  createLlmMesh,
  normalizeProviderError,
  StaticProviderRegistry,
});

export {
  classifyRouteFailure,
  createEngramMesh,
  getMeshErrorAttempts,
  isRoutePlanError,
  isSeatAcquisitionError,
  meshTextJsonClient,
};
export type {
  CreateEngramMeshOptions,
  EngramMesh,
  EngramMeshResponseValidator,
  MeshAttemptCall,
  MeshTextJsonClientOptions,
};
