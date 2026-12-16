// @ts-check
// The identities of a plan: deterministic GUIDs, owner identities, persisted engram_ids, referenced entries and the
// one-connector-per-identity check.
import { createHash } from "node:crypto";
import { TAG_MAX } from "./model.mjs";

// Identifier parts after [owner entry, kind]: an attribute is named by its element id and its own name.
const KINDS = { root: 1, package: 1, element: 1, attribute: 2, connector: 1, diagram: 1 };

/**
 * Deterministic GUID of an engram object: name-based (SHA-1, RFC 4122 version 5 layout) over the canonical tuple
 * [owner entry, kind, ...ids], JSON-encoded so that no two tuples share an encoding ("a/b" + "c" is not "a" + "b/c",
 * and the attribute ["e.a", "b"] is not ["e", "a.b"]).
 * @param {string} entry the owner entry
 * @param {string} kind root, package, element, attribute, connector or diagram
 * @param {...string} ids
 * @returns {string}
 */
export function guid(entry, kind, ...ids) {
  if (!Object.hasOwn(KINDS, kind)) throw new Error(`guid: unknown kind ${kind}`);
  if (ids.length !== KINDS[kind] || ids.some((id) => typeof id !== "string")) throw new Error(`guid: a ${kind} is identified by ${KINDS[kind]} string(s)`);
  const h = createHash("sha1").update(JSON.stringify([entry, kind, ...ids]), "utf8").digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex").toUpperCase();
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/**
 * Canonical identity { entry, id } of an element, computed once; its GUID and its persisted engram_id both come
 * from it. The identity string is tags.engram_id when the model gives one, else the model id; it reads "<id>" or
 * "<entry>/<id>". Owner entry (the entry that DEFINES the id, not the file that emits it): 1. the "entry" field;
 * 2. the "<entry>/" prefix; 3. the model's entry. Refused: an engram_id key that is not a non-empty string (only an
 * absent key falls back to the model id), an empty entry or id part, a second "/", an "entry" field that contradicts
 * the prefix.
 * @param {any} element a model element
 * @param {string} rootEntry
 * @returns {{ entry: string, id: string }}
 */
export function identityOf(element, rootEntry) {
  const tags = element.tags ?? {};
  const tagged = typeof tags === "object" && Object.hasOwn(tags, "engram_id");
  const raw = tagged ? tags.engram_id : element.id;
  if (tagged && (typeof raw !== "string" || raw === "")) throw new Error(`element ${element.id}: engram_id ${JSON.stringify(raw)} is empty (absent, the identity is the model id; given, it is a non-empty string)`);
  const cut = raw.indexOf("/");
  const prefix = cut < 0 ? "" : raw.slice(0, cut), id = cut < 0 ? raw : raw.slice(cut + 1);
  if (cut === 0 || id === "" || id.includes("/")) throw new Error(`element ${element.id}: engram_id "${raw}" is not "<id>" or "<entry>/<id>" with non-empty parts`);
  if (element.entry && prefix && element.entry !== prefix) throw new Error(`element ${element.id}: entry ${element.entry} contradicts engram_id ${raw}`);
  return { entry: element.entry || prefix || rootEntry, id };
}

/**
 * The engram_id of an object in an import of `rootEntry`: bare for what that entry owns, "<owner>/<id>" for an object
 * defined by another entry that is not referenced (created on its behalf, or owned by the model: root.ownership). A
 * referenced object is not written: it is looked up by its bare id, which is the value its owner persisted, so that
 * is the form whose length is checked.
 * @param {{ entry: string, id: string }} identity
 * @param {string} rootEntry
 * @param {string} what names the object in the refusal
 * @param {boolean} [referenced]
 * @returns {string}
 */
export function persistedId(identity, rootEntry, what, referenced = false) {
  const value = referenced || identity.entry === rootEntry ? identity.id : `${identity.entry}/${identity.id}`;
  if (value.length > TAG_MAX) throw new Error(`${what}: engram_id is ${value.length} characters long, a tagged value holds ${TAG_MAX}`);
  return value;
}

/**
 * One list of referenced entries, from the caller (CLI) and from root.references; a fingerprint is mandatory.
 * @param {any} model the normalised model
 * @param {{ entry: string, fingerprint: string }[]} [extra]
 * @returns {{ entry: string, fingerprint: string }[]}
 */
export function effectiveReferences(model, extra = []) {
  const byEntry = new Map();
  for (const r of [...model.root.references, ...extra]) {
    const known = byEntry.get(r.entry);
    if (known && known.fingerprint && r.fingerprint && known.fingerprint !== r.fingerprint) throw new Error(`reference ${r.entry}: two different fingerprints declared`);
    byEntry.set(r.entry, { entry: r.entry, fingerprint: r.fingerprint || known?.fingerprint || "" });
  }
  return [...byEntry.values()];
}

/**
 * One connector identity, one connector, checked once ownership is resolved: two connectors (two view relations, or
 * two connectors of a model) that resolve to one identity are refused, both named. An unbound view relation "r-1"
 * and one bound to { entry: <the model's entry>, id: "r-1" } are such a pair; so are two engramIds of one owner.
 * Each face of the identity is compared: the canonical identity (owner entry, id), the GUID seed, and the engram_id
 * where it is read - the model's own import for a created connector, the owner's import for a referenced one, so a
 * connector created here never takes the identity of a connector resolved from a referenced import. The resolution
 * rules make the faces one-to-one images of each other (README, Identity); each is still checked, so that a change
 * of those rules cannot let two connectors share one. `list`: [{ id, owner, key, ref, seed: [entry, id],
 * engramId (null for a note link) }]; `noun` names them in the message.
 * @param {any[]} list
 * @param {string} entry
 * @param {string} [noun]
 * @returns {void}
 */
export function assertConnectorIdentities(list, entry, noun = "connector") {
  const where = (c) => (c.ref ? `referenced, found in the import of ${c.owner}` : `created by ${entry}`);
  const faces = [
    ["identity", (c) => `${c.owner}/${c.key}`],
    ["GUID seed", (c) => JSON.stringify([c.seed[0], "connector", c.seed[1]])],
    // The engram_id as read: a created connector is in this model's import (a bare value is its own entry's).
    ["engram_id", (c) => (c.engramId === null ? null : c.ref || c.engramId.includes("/") ? `${c.ref ? `${c.owner}/` : ""}${c.engramId}` : `${entry}/${c.engramId}`)],
  ];
  for (const [face, of] of faces) {
    const seen = new Map();
    for (const c of list) {
      const value = of(c);
      if (value === null) continue;
      const first = seen.get(value);
      if (first) throw new Error(`connector identity collision: ${noun} ${first.id} (${where(first)}) and ${noun} ${c.id} (${where(c)}) resolve to the same ${face} ${value}; one identity is one connector: give one of them another id or binding`);
      seen.set(value, c);
    }
  }
}
