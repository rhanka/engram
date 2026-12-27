import type { Command } from "commander";
import type Graph from "graphology";
import { resolveGraphInputPath } from "../paths.js";
import { blockedBy, criticalPath, readyVsIdle, wsjfRank } from "./index.js";

function table(headings: string[], rows: unknown[][]): string {
  const cells = [headings, ...rows.map(row => row.map(value => {
    if (typeof value === "string") return value.replace(/[\x00-\x1f\x7f]/g, " ");
    return value == null ? "" : JSON.stringify(value);
  }))];
  const widths = headings.map((_, column) => cells.reduce(
    (width, row) => Math.max(width, row[column]?.length ?? 0), 0,
  ));
  return cells.map(row => row.map((cell, column) => cell.padEnd(widths[column] ?? 0))
    .join("  ").trimEnd()).join("\n");
}

type Result = ReturnType<typeof blockedBy | typeof criticalPath | typeof readyVsIdle | typeof wsjfRank>;

function format(result: Result): string {
  const sections: string[] = [];
  if ("reason" in result && result.reason !== undefined) {
    sections.push(result.reason);
    if ("cycle" in result && result.cycle) sections.push(result.cycle.join(" → "));
  } else if ("impacted" in result) {
    sections.push(table(["ID", "Label", "Type", "Depth", "Done"], result.impacted.map(
      row => [row.id, row.label, row.type, row.depth, row.done],
    )));
  } else if ("path" in result) {
    sections.push(table(["ID", "Label", "Weight", "Source"], result.path.map(
      row => [row.id, row.label, row.weight, row.source],
    )), `Total ${result.total}`);
  } else if ("ranked" in result) {
    sections.push(table(["ID", "Score", "Basis"], result.ranked.map(row =>
      "score" in row ? [row.id, row.score, row.derived ? "derived" : "explicit"] : [row.id, "", row.reason],
    )));
  } else if ("ready" in result) {
    sections.push(
      table(["Ready work package"], result.ready.map(id => [id])),
      table(["Resource", "Engine", "Account", "Kind", "Capacity", "Used", "Free", "Blocked by"], result.idle.map(
        row => [row.id, row.engine, row.account, row.kind, row.capacity, row.used, row.free,
          "blockedBy" in row ? row.blockedBy.join(", ") : ""],
      )),
      table(["Work package", "Resource", "Unconstrained"], result.pairs.map(
        row => [row.workPackage, row.resource, row.unconstrained],
      )),
    );
  }
  if (result.warnings.length) sections.push(table(["Warnings"], result.warnings.map(warning => [warning])));
  return sections.join("\n\n");
}

export function registerPlanCommands(program: Command, loadGraph: (path: string) => Graph): void {
  const plan = program.command("plan").description("Query a planning graph");
  const query = (name: string, description: string) => plan.command(name).description(description)
    .option("--graph <path>", "Graph JSON to query (defaults to .engram/graph.json)")
    .option("--json", "Print the result as JSON");
  type Flags = { graph?: string; json?: boolean };
  const show = (result: Result, flags: Flags) =>
    console.log(flags.json ? JSON.stringify(result, null, 2) : format(result));

  query("blocked-by <id>", "Show the transitive impact of a blocker")
    .action((id: string, flags: Flags) => show(blockedBy(loadGraph(resolveGraphInputPath(flags.graph)), id), flags));
  query("critical-path <goal>", "Find the longest dependency path to a goal")
    .action((goal: string, flags: Flags) => show(criticalPath(loadGraph(resolveGraphInputPath(flags.graph)), goal), flags));
  query("ready", "Show ready work, idle resources, and compatible pairs")
    .action((flags: Flags) => show(readyVsIdle(loadGraph(resolveGraphInputPath(flags.graph))), flags));
  query("rank", "Rank ready work by weighted shortest job first (WSJF)")
    .action((flags: Flags) => show(wsjfRank(loadGraph(resolveGraphInputPath(flags.graph))), flags));
}
