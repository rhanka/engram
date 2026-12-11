// EM-M1b1 (L11a, SPEC §3:164-219) duplicate groups, split commitments and exposure flags of
// `engram.eval.dataset/v1`. SPEC §3: all members of a duplicate/alias group share one partition,
// and D-GRP (NOTE-D-GRP-cluster-nesting): a group is a cluster nested in exactly one stratum, so
// neither the split boundary nor the strata table may split one. NOTE-D-L11b §3: groups and
// exposure flags are `dev` only — a custody partition publishes a group commitment, never rows.
import { isDigest } from "../ontology-guardian/types.js";
import { devItemIds, parseItemIds } from "./dataset-blocks.js";
import { closed, closedArray, need, text } from "./dataset-closed.js";
import type { DuplicateGroup, ExposureFlag, PartitionItems, SplitCommitment, StratumRow } from "./dataset-types.js";

const GROUP_KEYS: readonly string[] = ["groupId", "stratumId", "partition", "memberIds"];
const SPLIT_KEYS: readonly string[] = ["splitId", "commitment"];
const EXPOSURE_KEYS: readonly string[] = ["itemId", "exposed"];

function parseGroup(value: unknown, strata: readonly StratumRow[], devIds: readonly string[]): DuplicateGroup {
  const group = closed(value, GROUP_KEYS, "duplicate group");
  need(text(group.groupId), "groups", "duplicate group groupId must be a trimmed non-empty string");
  const groupId = group.groupId;
  need(text(group.stratumId), "groups", `duplicate group ${groupId} stratumId must be a trimmed non-empty string`);
  const stratumId = group.stratumId;
  need(strata.some((row) => row.stratumId === stratumId), "groups",
    `duplicate group ${groupId} must name a stratum of the strata table`);
  need(group.partition === "dev", "groups",
    `duplicate group ${groupId} must be a dev group: a custody group is committed, never listed`);
  const memberIds = parseItemIds(group.memberIds, `duplicate group ${groupId} memberIds`);
  need(memberIds.length > 0, "groups", `duplicate group ${groupId} must hold at least one member`);
  for (const member of memberIds) {
    need(devIds.includes(member), "groups", `duplicate group ${groupId} member ${member} is not an item of dev`);
  }
  return Object.freeze({ groupId, stratumId, partition: "dev", memberIds });
}

export function parseGroups(value: unknown, strata: readonly StratumRow[],
  partitions: readonly PartitionItems[]): readonly DuplicateGroup[] {
  const devIds = devItemIds(partitions);
  const groupStratum = new Map<string, string>();
  const owned = new Map<string, string>();
  const groups: DuplicateGroup[] = [];
  for (const entry of closedArray(value, "duplicateGroups")) {
    const group = parseGroup(entry, strata, devIds);
    const seenStratum = groupStratum.get(group.groupId);
    if (seenStratum !== undefined && seenStratum !== group.stratumId) {
      throw Object.assign(new RangeError(`groupId ${group.groupId} cannot span multiple strata`), { code: "groups" });
    }
    need(!groupStratum.has(group.groupId), "groups", `duplicate group ${group.groupId} listed twice: groupId must be unique`);
    for (const member of group.memberIds) {
      need(!owned.has(member), "groups", `member ${member} belongs to two duplicate groups`);
      owned.set(member, group.groupId);
    }
    groupStratum.set(group.groupId, group.stratumId);
    groups.push(group);
  }
  need(groups.every((group, index) => index === 0 || groups[index - 1]!.groupId < group.groupId), "groups",
    "duplicateGroups must be sorted by groupId");
  return Object.freeze(groups);
}

export function parseSplitCommitments(value: unknown): readonly SplitCommitment[] {
  const entries = closedArray(value, "splitCommitments");
  need(entries.length > 0, "commitments", "splitCommitments must be a non-empty array");
  const splits: SplitCommitment[] = [];
  for (const entry of entries) {
    const split = closed(entry, SPLIT_KEYS, "split commitment");
    need(text(split.splitId), "commitments", "splitCommitments[].splitId must be a trimmed non-empty string");
    const splitId = split.splitId;
    need(isDigest(split.commitment), "commitments", "splitCommitments[].commitment must be 64-hex");
    const commitment = split.commitment;
    const previous = splits.at(-1);
    need(previous === undefined || previous.splitId < splitId, "commitments",
      "splitCommitments must be sorted by splitId and distinct");
    splits.push(Object.freeze({ splitId, commitment }));
  }
  return Object.freeze(splits);
}

export function parseExposures(value: unknown, partitions: readonly PartitionItems[]): readonly ExposureFlag[] {
  const dev = new Set(devItemIds(partitions));
  const flags: ExposureFlag[] = [];
  for (const entry of closedArray(value, "exposures")) {
    const flag = closed(entry, EXPOSURE_KEYS, "exposure flag");
    need(text(flag.itemId), "exposure", "exposures[].itemId must be a trimmed non-empty item id");
    const itemId = flag.itemId;
    need(typeof flag.exposed === "boolean", "exposure", `exposure flag ${itemId}.exposed must be boolean`);
    const exposed = flag.exposed;
    need(dev.has(itemId), "exposure",
      `exposure flag ${itemId} must resolve into dev: the ledger is dev-only and names no custody item`);
    const previous = flags.at(-1);
    need(previous === undefined || previous.itemId < itemId, "exposure", "exposures must be sorted by itemId and distinct");
    flags.push(Object.freeze({ itemId, exposed }));
  }
  return Object.freeze(flags);
}
