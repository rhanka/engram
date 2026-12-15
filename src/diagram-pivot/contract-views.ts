// Closed validation helpers and view checks.
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join, missing, unknownFields } from "./check-internal.js";
import { DIGEST_PATTERN } from "./keys.js";
import {
  VIEW_EDGE_END_FIELDS,
  VIEW_EDGE_FIELDS,
  VIEW_FIELDS, VIEW_FIELDS_0_2_0,
  VIEW_NODE_FIELDS, VIEW_NODE_FIELDS_0_2_0,
  VIEW_NODE_REQUIRED, ZONE_FIELDS, ZONE_REQUIRED,
} from "./contract-fields.js";

export function checkObject(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[],
  path: string,
  diagnostics: CodecDiagnostic[],
): value is Record<string, unknown> {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, `${path || "pivot"} is an object`));
    return false;
  }
  unknownFields(value, allowed, path, diagnostics);
  for (const field of required) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) {
      diagnostics.push(missing(join(path, field), `${field} is required`));
    }
  }
  return true;
}

export function checkNonBlank(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(invalid(path, `${path} is a non-blank string`));
  }
}

export function checkOptNonBlank(
  obj: Record<string, unknown>,
  field: string,
  base: string,
  diagnostics: CodecDiagnostic[],
): void {
  if (obj[field] !== undefined) checkNonBlank(obj[field], join(base, field), diagnostics);
}

export function checkDigest(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value)) {
    diagnostics.push(invalid(path, `${path} is 64 lower-case hex characters`));
  }
}

export function readViews(value: unknown, path: string, diagnostics: CodecDiagnostic[], is020 = false): void {
  if (!Array.isArray(value)) { diagnostics.push(invalid(path, "views is an array")); return; }
  value.forEach((v, i) => {
    const vp = `${path}[${i}]`;
    if (!checkObject(v, is020 ? VIEW_FIELDS_0_2_0 : VIEW_FIELDS, VIEW_FIELDS, vp, diagnostics)) return;
    if (v.view !== undefined) checkNonBlank(v.view, `${vp}.view`, diagnostics);
    if (v.name !== undefined) checkNonBlank(v.name, `${vp}.name`, diagnostics);
    if (v.kind !== undefined) checkNonBlank(v.kind, `${vp}.kind`, diagnostics);
    if (v.nodes !== undefined) {
      if (!Array.isArray(v.nodes)) diagnostics.push(invalid(`${vp}.nodes`, "nodes is an array"));
      else v.nodes.forEach((n, ni) => {
        const np = `${vp}.nodes[${ni}]`;
        if (!checkObject(n, is020 ? VIEW_NODE_FIELDS_0_2_0 : VIEW_NODE_FIELDS, VIEW_NODE_REQUIRED, np, diagnostics)) return;
        if (n.occurrence !== undefined) checkNonBlank(n.occurrence, `${np}.occurrence`, diagnostics);
        if (n.entity !== undefined) checkNonBlank(n.entity, `${np}.entity`, diagnostics);
        checkOptNonBlank(n, "parent", np, diagnostics);
        if (is020) checkOptNonBlank(n, "nestedBy", np, diagnostics);
        if (is020 && n.collapsed !== undefined && n.collapsed !== true) diagnostics.push(invalid(`${np}.collapsed`, `${np}.collapsed is true when present; omission opens the box`));
      });
    }
    if (v.edges !== undefined) {
      if (!Array.isArray(v.edges)) diagnostics.push(invalid(`${vp}.edges`, "edges is an array"));
      else v.edges.forEach((e, ei) => {
        const ep = `${vp}.edges[${ei}]`;
        if (!checkObject(e, VIEW_EDGE_FIELDS, VIEW_EDGE_FIELDS, ep, diagnostics)) return;
        if (e.occurrence !== undefined) checkNonBlank(e.occurrence, `${ep}.occurrence`, diagnostics);
        if (e.relation !== undefined) checkNonBlank(e.relation, `${ep}.relation`, diagnostics);
        if (e.ends !== undefined) {
          if (!Array.isArray(e.ends) || e.ends.length !== 2) {
            diagnostics.push(invalid(`${ep}.ends`, "edge ends has length 2"));
          } else e.ends.forEach((end, ki) => {
            const kp = `${ep}.ends[${ki}]`;
            if (!checkObject(end, VIEW_EDGE_END_FIELDS, VIEW_EDGE_END_FIELDS, kp, diagnostics)) return;
            if (end.role !== undefined) checkNonBlank(end.role, `${kp}.role`, diagnostics);
            if (end.occurrence !== undefined) checkNonBlank(end.occurrence, `${kp}.occurrence`, diagnostics);
          });
        }
      });
    }
    if (is020 && v.zones !== undefined) {
      if (!Array.isArray(v.zones)) diagnostics.push(invalid(`${vp}.zones`, "zones is an array"));
      else v.zones.forEach((z, zi) => { const zp = `${vp}.zones[${zi}]`; if (!checkObject(z, ZONE_FIELDS, ZONE_REQUIRED, zp, diagnostics)) return;
        if (z.zone !== undefined) checkNonBlank(z.zone, `${zp}.zone`, diagnostics);
        if (z.label !== undefined && typeof z.label !== "string") diagnostics.push(invalid(`${zp}.label`, "label is a string"));
        if (!Array.isArray(z.members)) diagnostics.push(invalid(`${zp}.members`, "members is an array"));
        else z.members.forEach((m, mi) => checkNonBlank(m, `${zp}.members[${mi}]`, diagnostics));
      });
    }
  });
}

