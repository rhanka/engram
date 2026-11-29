import { decodeStrictObject, privacyRefusal } from "../engram-memory/dist/privacy/pseudonym.js";
import { type Result } from "./session-front-contracts.js";
import { deepFreeze } from "./ontology-profile.js";
import type { Extraction } from "./types.js";

const TRACK_REVIEW = [
  [
    null,
    "stays-proposed",
    {
      reviewStatus: "proposed",
      substrateState: "pending",
    },
  ],
  [
    "allow",
    "accepted",
    {
      reviewStatus: "recorded-bounded-type",
      substrateState: "accepted_current",
    },
  ],
  [
    "flag-for-borne-review",
    "stays-proposed",
    {
      reviewStatus: "promotion-draft-awaiting-third-party",
      substrateState: "pending",
    },
  ],
  [
    "flag-for-borne-review",
    "accepted",
    {
      reviewStatus: "approved",
      substrateState: "accepted_current",
    },
  ],
  [
    "block",
    "refused",
    {
      reviewStatus: "rejected",
      substrateState: "rejected",
    },
  ],
] as const;

export type ProjectReviewState = (typeof TRACK_REVIEW)[number][2];

function refusal(
  code: Parameters<typeof privacyRefusal>[1],
  message: string,
  retryable = false,
): Result<never> {
  return deepFreeze(privacyRefusal<never>("capture", code, message, retryable));
}

const invalid = (message: string) => refusal("INVALID_SCHEMA", message);

/** Interpret the Track control record. Extraction itself can only propose. */
export function projectTrackReview(input: unknown): Result<ProjectReviewState> {
  const fields = ["verdictAuthority", "verdict", "proposalDisposition"];
  try {
    const record = decodeStrictObject(snapshot(input), "trackControl", fields, fields);
    if (record.verdictAuthority === "track") {
      const row = TRACK_REVIEW.find(
        ([verdict, disposition]) =>
          verdict === record.verdict && disposition === record.proposalDisposition,
      );
      if (row)
        return deepFreeze({
          ok: true,
          value: { ...row[2] },
        });
    }
  } catch {
    // Malformed objects and unreadable proxies are the same wire refusal.
  }
  return invalid("Invalid Track control verdict.");
}

function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid extraction input");
}

/** Detach each data descriptor once, even when two parts of the input share the same object. */
function snapshot(raw: unknown, seen = new WeakMap<object, object | null>()): unknown {
  if (raw === null || typeof raw !== "object") return raw;
  if (seen.has(raw)) {
    const prior = seen.get(raw);
    requireValue(prior);
    return prior;
  }
  seen.set(raw, null);
  if (!Array.isArray(raw)) {
    const copy = shallowRecord(raw, (value) => snapshot(value, seen));
    seen.set(raw, copy);
    return copy;
  }
  requireValue(Object.getPrototypeOf(raw) === Array.prototype);
  const keys = Reflect.ownKeys(raw);
  const count = keys.length - 1;
  requireValue(
    keys[count] === "length" && Reflect.getOwnPropertyDescriptor(raw, "length")?.value === count,
  );
  const copy: unknown[] = [];
  for (const key of keys) {
    if (key === "length") continue;
    requireValue(key === String(copy.length));
    const descriptor = Reflect.getOwnPropertyDescriptor(raw, key);
    requireValue(descriptor?.enumerable && "value" in descriptor);
    copy.push(snapshot(descriptor.value, seen));
  }
  seen.set(raw, copy);
  return Object.freeze(copy);
}

function shallowRecord(raw: unknown, read = (value: unknown) => value): Record<string, unknown> {
  requireValue(raw !== null && typeof raw === "object" && !Array.isArray(raw));
  const proto = Object.getPrototypeOf(raw);
  requireValue(proto === null || proto === Object.prototype);
  const record: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(raw)) {
    requireValue(typeof key === "string" && key !== "__proto__");
    const member = Reflect.getOwnPropertyDescriptor(raw, key);
    requireValue(member?.enumerable && "value" in member);
    Object.defineProperty(record, key, {
      value: read(member.value),
      enumerable: true,
    });
  }
  return Object.freeze(record);
}
