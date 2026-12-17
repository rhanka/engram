import { checkLimit } from "../bounds.js";
import { compareCodePoints } from "../order.js";
import type { Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { writeXml } from "../xml-write.js";
import { writeZip, type ZipWriteEntry } from "../zip-write.js";

export interface Entry {
  readonly name: string;
  readonly body: XmlElement | Uint8Array;
}

/** Keep supplied carrier bytes intact. writeZip owns name checks, CRC and the DOS epoch. */
export function archive(parts: readonly Entry[]): Uint8Array | Refused {
  const count = checkLimit("archive.entries", parts.length);
  if (count.status === "refused") return count;
  const entries: ZipWriteEntry[] = [];
  for (const { name, body } of [...parts].sort((a, b) => compareCodePoints(a.name, b.name))) {
    if (body instanceof Uint8Array) entries.push({ name, bytes: body });
    else {
      const written = writeXml(body);
      if (written.status === "refused") return written;
      entries.push({ name, bytes: written.bytes });
    }
  }
  const result = writeZip(entries);
  return result.status === "ok" ? result.bytes : result;
}
