import { expect, it } from "vitest";
import { LinkedRefusal, type RefusalCode } from "../src/retrieval/linked/index.js";
import { pgRead } from "../src/retrieval/linked/pg-read.js";
import type { projectionReader } from "../src/retrieval/linked/projection.js";

const generation = "a".repeat(64), other = "c".repeat(64);
const set = { partition: "garden", selectionDigest: "b".repeat(64), generation };
const entry = "engram:example-catalog/ALPHA/entry/";
const block = { entry, block: "terms" };
const authority = async () => ({ fence: "spring", storeIds: ["db/a"], erased: [] as string[] });
const begin = "BEGIN ISOLATION LEVEL REPEATABLE READ";
async function refused(pending: Promise<unknown>, code: RefusalCode) {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toHaveProperty("code", code);
}

function recording(onQuery: (sql: string) => void = () => {}) {
  const calls: string[] = [];
  const state = { head: generation as string | undefined, row: { ...set, ...block } };
  const client = { async query(sql: string) {
    calls.push(sql);
    onQuery(sql);
    if (sql.startsWith("SELECT")) return { rows: state.head ? [{ generation: state.head }] : [] };
    return { rows: [{ data: state.row, ord: 1 }] };
  } };
  return { calls, state, client };
}

it("linked-pg-stale refuses a changed head between batches before issuing the next index query", async () => {
  const { calls, state, client } = recording();
  await refused(pgRead(client, set, authority, async read => {
    await read.members([entry]);
    state.head = other;
    return read.lexical([block]);
  }), "stale_snapshot");
  expect(calls.filter(s => s.startsWith("WITH"))).toHaveLength(1);
  expect([calls[0], calls.at(-1)]).toEqual([begin, "ROLLBACK"]);
});

it.each([undefined, other])("rejects an absent or superseded head %s", async head => {
  const { calls, state, client } = recording();
  state.head = head;
  await refused(pgRead(client, set, authority, read => read.records([])), "stale_snapshot");
  expect(calls.map(s => s.split(" ")[0])).toEqual(["BEGIN", "SELECT", "ROLLBACK"]);
});

it("rejects mixed rows even with an unchanged head", async () => {
  const { state, client } = recording();
  state.row.partition = "other";
  await refused(pgRead(client, set, authority, read => read.lexical([block])), "stale_snapshot");
});

it("checks the head outside repeatable read before releasing lexical hits", async () => {
  const { calls, state, client } = recording(sql => { if (sql === "COMMIT") state.head = other; });
  await refused(pgRead(client, set, authority, read => read.lexical([block])), "stale_snapshot");
  expect(calls.slice(-2).map(s => s.split(" ")[0])).toEqual(["COMMIT", "SELECT"]);
});

it.each(["fence", "store", "erasure"])("rechecks live %s after commit even if the head stays pinned", async change => {
  const access = await authority();
  const { calls, client } = recording(sql => {
    if (sql !== "COMMIT") return;
    if (change === "fence") access.fence = "winter";
    if (change === "store") access.storeIds.pop();
    if (change === "erasure") access.erased.push(entry);
  });
  await refused(pgRead(client, set, async () => access, read => read.lexical([block])), "stale_snapshot");
  expect(calls).not.toContain("ROLLBACK");
});

it.each(["BEGIN", "SELECT", "WITH", "COMMIT", "ROLLBACK", "live"])("hides driver errors at %s", async phase => {
  let committed = false;
  const { calls, client, state } = recording(sql => {
    if (sql.startsWith(phase) || (phase === "live" && committed)) throw new Error("driver failure");
    if (sql === "COMMIT") committed = true;
  });
  if (phase === "ROLLBACK") state.head = undefined;
  await refused(pgRead(client, set, authority, read => read.records([])), "unavailable_data");
  expect(calls.includes("ROLLBACK")).toBe(phase !== "live");
});

it("refuses reads through a retained callback reader", async () => {
  const { calls, client } = recording();
  const escaped = await pgRead(client, set, authority, async read => read);
  const before = calls.length;
  await refused(escaped.members([entry]), "closed_session");
  expect(calls).toHaveLength(before);
});

it("closes the callback reader on synchronous failure", async () => {
  const { client } = recording();
  let retained: ReturnType<typeof projectionReader> | undefined;
  await refused(pgRead(client, set, authority, read => {
    retained = read;
    throw new LinkedRefusal("permission_loss");
  }), "permission_loss");
  await refused(retained!.members([entry]), "closed_session");
});

it.each(["before", "head", "last head"])("observes cancellation at %s", async phase => {
  const controller = new AbortController();
  let heads = 0;
  const { calls, client } = recording(sql => {
    if (sql.startsWith("SELECT") && ++heads === (phase === "head" ? 1 : 2)) controller.abort();
  });
  if (phase === "before") controller.abort();
  await refused(pgRead(client, set, authority, read => read.members([entry], controller.signal)), "cancellation");
  expect(heads).toBe(phase === "before" ? 0 : phase === "head" ? 1 : 2);
  expect(calls.some(s => s.startsWith("WITH"))).toBe(phase === "last head");
  expect(calls.at(-1)).toBe("ROLLBACK");
});

it.each([
  { partition: 1 as never },
  { partition: "" },
  { selectionDigest: "!" },
  { generation: "!" },
])("refuses invalid %j before authorization or SQL even without reads", async invalid => {
  const { calls, client } = recording();
  const authorize = async () => { calls.push("authorize"); return authority(); };
  const work = async () => { calls.push("work"); };
  await refused(pgRead(client, { ...set, ...invalid }, authorize, work), "stale_snapshot");
  expect(calls).toEqual([]);
});

it("treats an uninitialized head table like an absent head", async () => {
  const { calls, client } = recording(sql => {
    if (sql.startsWith("SELECT")) throw Object.assign(new Error(), { code: "42P01" });
  });
  await refused(pgRead(client, set, authority, read => read.members([entry])), "stale_snapshot");
  expect(calls.at(-1)).toBe("ROLLBACK");
});

it("does not roll back an unrelated transaction if authorization fails before BEGIN", async () => {
  const { calls, client } = recording();
  const deny = async () => { throw new LinkedRefusal("permission_loss"); };
  await refused(pgRead(client, set, deny, read => read.members([entry])), "permission_loss");
  expect(calls).toEqual([]);
});
