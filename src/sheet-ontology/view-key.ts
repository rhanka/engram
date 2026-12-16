// A2 (NOTE §3): the view-scoped row key `<bucket>:<N>:<viewId>:<id>` where `N` is the viewId's UTF-16
// length in positive canonical decimal, so a delimiter-bearing viewId or id round-trips under the
// retained §1 alphabet and its 200-unit ceiling: the prefix, never a delimiter, decides the boundary.
// Every refusal is a closed code; this module never throws.
export const VIEW_KEY_MAX_UNITS = 200;
/** §1 key grammar, with the ceiling checked separately so an over-long key names its own refusal. */
const KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
/** The bucket token stays delimiter-free: its `:` is the first one the grammar spends. */
const BUCKET = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
/** Positive canonical decimal: no sign, no leading zero, no fractional part. */
const LENGTH = /^[1-9][0-9]*$/;

export type ViewKeyRefusal = "invalid-key" | "malformed-length" | "key-too-long";
export interface ViewKeyParts { readonly bucket: string; readonly viewId: string; readonly id: string }
export type ViewKeyBuild = { readonly ok: true; readonly key: string } | { readonly ok: false; readonly code: ViewKeyRefusal };
export type ViewKeyRead = { readonly ok: true; readonly parts: ViewKeyParts } | { readonly ok: false; readonly code: ViewKeyRefusal };

/** §1: alphabet first, then the ceiling over the whole key, bucket prefix and view scope included. */
function keyCode(key: string): ViewKeyRefusal | null {
  if (key.length > VIEW_KEY_MAX_UNITS) return "key-too-long";
  return KEY.test(key) ? null : "invalid-key";
}

/** §3 encode: the prefix is the viewId's own length, so no delimiter inside a viewId or id can split it. */
export function encodeViewKey(parts: ViewKeyParts): ViewKeyBuild {
  if (parts === null || typeof parts !== "object" || Array.isArray(parts)) return { ok: false, code: "invalid-key" };
  const { bucket, viewId, id } = parts;
  if (typeof bucket !== "string" || typeof viewId !== "string" || typeof id !== "string") return { ok: false, code: "invalid-key" };
  // `N` is positive, so an empty viewId has no spelling at all.
  if (viewId === "") return { ok: false, code: "malformed-length" };
  if (!BUCKET.test(bucket) || id === "") return { ok: false, code: "invalid-key" };
  const key = `${bucket}:${viewId.length}:${viewId}:${id}`, code = keyCode(key);
  return code === null ? { ok: true, key } : { ok: false, code };
}

/** §3 decode: the first `:` ends the bucket, `N` then names exactly how many units the viewId takes. */
export function decodeViewKey(key: string): ViewKeyRead {
  if (typeof key !== "string") return { ok: false, code: "invalid-key" };
  const code = keyCode(key);
  if (code !== null) return { ok: false, code };
  const cut = key.indexOf(":");
  if (cut < 1) return { ok: false, code: "invalid-key" };
  const head = key.slice(cut + 1), next = head.indexOf(":");
  // An absent or unterminated length field is a malformed length, never a bare `view:` key.
  if (next < 1) return { ok: false, code: "malformed-length" };
  const digits = head.slice(0, next);
  if (!LENGTH.test(digits)) return { ok: false, code: "malformed-length" };
  const bucket = key.slice(0, cut), tail = head.slice(next + 1), units = Number(digits);
  // The declared length must land on the `:` closing the viewId: shorter, longer and overflowed refuse.
  if (!BUCKET.test(bucket) || units > VIEW_KEY_MAX_UNITS || tail.length <= units || tail[units] !== ":") return { ok: false, code: "malformed-length" };
  const id = tail.slice(units + 1);
  if (id === "") return { ok: false, code: "invalid-key" };
  return { ok: true, parts: { bucket, viewId: tail.slice(0, units), id } };
}
