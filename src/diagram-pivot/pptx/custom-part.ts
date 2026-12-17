import { canonicalBytes, sha256Hex, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { invalid, refuse } from "../check-internal.js";
import { compareCodePoints } from "../order.js";
import { writeXml } from "../xml-write.js";
import { preparePools } from "./bindings.js";
import type { Pptx } from "./contracts.js";
import { element, R } from "./xml.js";

export const PPTX_FORMAT = "engram.pptx/0.1.0";
export const CUSTOM_NAMESPACE = "urn:engram:pptx:0.1.0";
export const CUSTOM_NAME = "customXml/item1.xml";
const bad = (message: string) => refuse([invalid("customXml", message)]);

/** One presentation relationship covers all sections and the deck's retired owners. */
export const sealCustomPart: Pptx["sealCustomPart"] = (sections, retirements = []) => {
  const records = [...sections].sort((a, b) => compareCodePoints(a.sectionId, b.sectionId));
  const retired = [...retirements].sort((a, b) => compareCodePoints(a.foreignId, b.foreignId));
  for (const [i, record] of records.entries()) {
    const { sectionId, original, slot } = record;
    if (sectionId !== original.sectionId || sectionId !== slot.sectionId || sectionId === records[i - 1]?.sectionId) {
      return bad("expected one record per section with matching slot and original");
    }
  }
  const live = records.flatMap(record => record.carrier.ledger);
  if (live.some(row => row.retired) || retired.some(row => !row.retired)) {
    return bad("only live rows belong in carriers and only retired rows belong in retired");
  }
  const ledger = preparePools([...live, ...retired]);
  if (ledger.status !== "ok") return ledger;

  const body = { format: PPTX_FORMAT, records, retired };
  const bytes = tryCanonicalBytes(body);
  if (bytes === null) return bad("expected RFC 8785 section records");
  const text = canonicalBytes({ body, digest: sha256Hex(bytes) });
  const xml = writeXml(element("deck", { xmlns: CUSTOM_NAMESPACE }, [text], CUSTOM_NAMESPACE));
  if (xml.status !== "ok") return xml;
  return {
    name: CUSTOM_NAME, bytes: xml.bytes, contentType: "application/xml",
    relId: "engramDeck", relType: R + "/customXml",
  };
};
