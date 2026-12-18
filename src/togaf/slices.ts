import { createHmac, randomBytes } from "node:crypto";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { limit, project, type Inventory } from "./coverage.js";
import { bindDiscovery, canDiscover, opening, requireCurrent, type StudioAccess } from "./offers.js";
import type { ReviewHeader } from "./review.js";

type Read = (request: {
  header: ReviewHeader;
  plateauId: string;
  limit: number;
  signal?: AbortSignal;
}) => Promise<Inventory>;

function checkCancellation(signal?: AbortSignal) {
  if (signal?.aborted) throw new LinkedRefusal("cancellation");
}

/** One reader per authenticated session. No private inventory or permissions are cached. */
export function createContinuumReader(template: unknown, expected: ReviewHeader, authorize: () => StudioAccess, read: Read) {
  const header = bindDiscovery(template, expected);
  const secret = randomBytes(32);

  function current() {
    const access = authorize();
    requireCurrent(header, access.header);
    return access;
  }

  async function load(plateauId: string, signal?: AbortSignal) {
    checkCancellation(signal);
    if (!canDiscover(current(), plateauId)) throw new LinkedRefusal("permission_loss");
    let page: Inventory;
    try {
      page = await read({ header, plateauId, limit, signal });
    } finally {
      checkCancellation(signal);
    }
    const access = current();
    if (!canDiscover(access, plateauId)) throw new LinkedRefusal("permission_loss");
    requireCurrent(header, page.header);
    const handle = (id: string) => createHmac("sha256", secret).update(JSON.stringify([plateauId, id])).digest("hex");
    return { access, ...project(page, access, plateauId, handle) };
  }

  async function open(plateauId: string, signal?: AbortSignal) {
    const access = current();
    const offered = canDiscover(access, plateauId);
    if (!offered || !access.grid) return opening(access, offered, false);
    const result = await load(plateauId, signal);
    return opening(result.access, true, result.slice.blocks.length > 0);
  }

  async function slice(plateauId: string, signal?: AbortSignal) {
    return (await load(plateauId, signal)).slice;
  }

  async function drill(plateauId: string, handle: string, signal?: AbortSignal) {
    const result = await load(plateauId, signal);
    const block = result.slice.blocks.find(b => b.handle === handle);
    if (!block) throw new LinkedRefusal("permission_loss");
    return { id: block.id, type: block.type, label: result.visible.get(block.id)! };
  }

  return { open, slice, drill };
}
