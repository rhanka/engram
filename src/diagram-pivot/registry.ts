// engram.codec-port/0.1 — codec registry (`listCodecs` of r3 §2, lot E1 row).
// One descriptor per id; the published list is sorted by Unicode code point,
// frozen and byte-stable. Unknown and duplicate ids are refused by name, and a
// descriptor declaring another contract is refused rather than coerced. A
// descriptor is a closed shape: a field its table does not name is refused, and
// a value that is not an object is refused rather than throwing. E1 ships no
// codec: the module registry starts empty.
import { CODEC_PORT_CONTRACT } from "./codes.js";
import type { CodecDescriptor, CodecDiagnostic, Refused } from "./port.js";
import { CODEC_DIRECTIONS, CREATE_CAPABILITIES, GRAPHICAL_CLASSES, PIVOT_CLASSES } from "./port.js";
import { compareCodePoints } from "./order.js";
import { invalid, isRecord, refuse, unknownFields } from "./check-internal.js";

export type RegistryResult = { readonly status: "ok"; readonly descriptor: CodecDescriptor } | Refused;

export interface CodecRegistry {
  readonly register: (descriptor: CodecDescriptor) => RegistryResult;
  readonly resolve: (id: string) => RegistryResult;
  readonly list: () => readonly CodecDescriptor[];
}

/** The exact field set of a descriptor; `unknownFields` refuses the rest. Frozen:
 * the closed shape of a descriptor is not data a caller may widen. */
export const DESCRIPTOR_FIELDS = Object.freeze([
  "contract",
  "create",
  "directions",
  "graphical",
  "id",
  "name",
  "needsShapes",
  "pivot",
  "rejects",
  "repeats",
  "version",
] as const);

/** Erratum M1.1: never a definitive `failed`; 5xx is never definitive either. */
const RETRYABLE_REJECTS = new Set([408, 409, 425, 429]);

function readRejects(value: unknown, diagnostics: CodecDiagnostic[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length === 0) {
    diagnostics.push(invalid("rejects", "rejects is a non-empty array of rejection statuses"));
    return;
  }
  const seen = new Set<number>();
  for (const [index, status] of value.entries()) {
    const retryable = !Number.isInteger(status) || status < 400 || status > 499 || RETRYABLE_REJECTS.has(status);
    if (retryable) diagnostics.push(invalid(`rejects[${index}]`, "a definitive rejection is a non-retryable 4xx"));
    else if (seen.has(status)) diagnostics.push(invalid(`rejects[${index}]`, "rejects holds no duplicate status"));
    else seen.add(status);
  }
}

function descriptorDiagnostics(descriptor: unknown): CodecDiagnostic[] {
  if (!isRecord(descriptor)) return [invalid("", "a codec descriptor is an object")];
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(descriptor, DESCRIPTOR_FIELDS, "", diagnostics);
  for (const field of ["id", "name", "version"] as const) {
    if (typeof descriptor[field] !== "string" || (descriptor[field] as string).trim().length === 0) {
      diagnostics.push(invalid(field, `${field} is a non-empty string`));
    }
  }
  if (descriptor.contract !== CODEC_PORT_CONTRACT) {
    diagnostics.push({
      kind: "refused",
      code: "codec-contract-unsupported",
      message: `a codec must implement ${CODEC_PORT_CONTRACT}`,
      path: "contract",
    });
  }
  const directions = descriptor.directions;
  if (!Array.isArray(directions) || directions.length === 0) {
    diagnostics.push(invalid("directions", "directions is a non-empty array"));
  } else {
    if (new Set(directions).size !== directions.length) diagnostics.push(invalid("directions", "no duplicate direction"));
    directions.forEach((direction, index) => {
      if (!(CODEC_DIRECTIONS as readonly unknown[]).includes(direction)) {
        diagnostics.push(invalid(`directions[${index}]`, "a direction is import or export"));
      }
    });
  }
  for (const field of ["needsShapes", "repeats"] as const) {
    if (typeof descriptor[field] !== "boolean") diagnostics.push(invalid(field, `${field} is a boolean`));
  }
  if (!(PIVOT_CLASSES as readonly unknown[]).includes(descriptor.pivot)) {
    diagnostics.push(invalid("pivot", "pivot is full, partial or none"));
  }
  if (!(GRAPHICAL_CLASSES as readonly unknown[]).includes(descriptor.graphical)) {
    diagnostics.push(invalid("graphical", "graphical is native, unverified or picture"));
  }
  if (descriptor.create !== undefined && !(CREATE_CAPABILITIES as readonly unknown[]).includes(descriptor.create)) {
    diagnostics.push(invalid("create", "create is idempotent or adopt-only"));
  }
  readRejects(descriptor.rejects, diagnostics);
  return diagnostics;
}

/** Every nested value is a primitive or a frozen array, so the copy is deep. */
function freezeDescriptor(descriptor: CodecDescriptor): CodecDescriptor {
  const frozen: Record<string, unknown> = { ...descriptor };
  frozen.directions = Object.freeze([...descriptor.directions]);
  if (descriptor.rejects) frozen.rejects = Object.freeze([...descriptor.rejects]);
  return Object.freeze(frozen) as unknown as CodecDescriptor;
}

export function createCodecRegistry(): CodecRegistry {
  const codecs = new Map<string, CodecDescriptor>();
  return {
    register(descriptor) {
      const diagnostics = descriptorDiagnostics(descriptor);
      if (diagnostics.length > 0) return refuse(diagnostics);
      if (codecs.has(descriptor.id)) {
        return refuse([{
          kind: "refused",
          code: "codec-duplicate",
          message: `codec already registered: ${descriptor.id}`,
          path: "codec",
        }]);
      }
      const stored = freezeDescriptor(descriptor);
      codecs.set(stored.id, stored);
      return { status: "ok", descriptor: stored };
    },
    resolve(id) {
      const found = codecs.get(id);
      if (!found) {
        return refuse([{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${id}`, path: "codec" }]);
      }
      return { status: "ok", descriptor: found };
    },
    list() {
      return Object.freeze([...codecs.values()].sort((left, right) => compareCodePoints(left.id, right.id)));
    },
  };
}

/** Registers each descriptor in order; the first refusal stops and is returned closed. */
export function registerDescriptors(registry: CodecRegistry, descriptors: readonly CodecDescriptor[]): RegistryResult {
  let registered: RegistryResult | undefined;
  for (const descriptor of descriptors) { registered = registry.register(descriptor); if (registered.status !== "ok") return registered; }
  return registered ?? refuse([invalid("descriptors", "at least one descriptor")]);
}

const defaultRegistry = createCodecRegistry();

export function registerCodec(descriptor: CodecDescriptor): RegistryResult {
  return defaultRegistry.register(descriptor);
}

export function resolveCodec(id: string): RegistryResult {
  return defaultRegistry.resolve(id);
}

export function listCodecs(): readonly CodecDescriptor[] {
  return defaultRegistry.list();
}
