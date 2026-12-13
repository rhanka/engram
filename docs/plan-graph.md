# Planning graph queries

Ingest planning records with `engram build --fragment plan.json`. The query
commands read the ordinary graph JSON. Every subcommand accepts
`--graph <path>`, defaulting to `.graphify/graph.json`, and `--json` for
machine-readable output. The default CLI output is a compact table. MCP returns
the same results as JSON text.

| CLI | MCP tool and arguments |
| --- | --- |
| `engram plan blocked-by <id>` | `plan_blocked_by {"id":"blocker-A"}` |
| `engram plan critical-path <goal>` | `plan_critical_path {"goal":"goal-A"}` |
| `engram plan ready` | `plan_ready_idle {}` |
| `engram plan rank` | `plan_wsjf_rank {}` |

## Fragment conventions

Use the node `type` values `Goal`, `Outcome`, `WorkPackage`, `Deliverable`,
`Resource`, and `Constraint`. Use these ordered edge `relation` values.

| Relation | Source → target |
| --- | --- |
| `depends_on` | WorkPackage → prerequisite WorkPackage |
| `blocks` | Constraint or WorkPackage → WorkPackage or Resource |
| `consumes` | WorkPackage → Resource |
| `serves_objective` | WorkPackage or Deliverable → Goal or Outcome |
| `delivers` | WorkPackage → Deliverable |

A WorkPackage is done when its `stage` is `done`, `merged`, `published`,
`preprod`, or `prod`. Done Deliverable states are `merged`, `released`, and
`done`. Done Constraint states are `resolved`, `decided`, `closed`, and
`withdrawn`. WorkPackage `state: "running"` counts toward resource use.
Resource `capacity` defaults to 1 and accepts nonnegative numbers. The
`engine`, `account`, and `kind` attributes are echoed for idle resources.

- Blocker impact follows forward `blocks` and reverse `depends_on` transitively.
  Each row gives the shortest edge path and its depth. A done starting node
  returns `resolved` with an empty impact list. An absent ID returns `unknown-node`.
  Done intermediates appear with `done: true` and stop propagation. Blocked
  resources also appear and stop propagation.
- The critical path includes objective-serving work, work that delivers a
  serving Deliverable, and their prerequisites. It starts at a root dependency.
  Weights use finite `remaining_days`, then `job_size`, then 1. Done nodes weigh
  0. A dependency cycle returns `cycle` with its node IDs. An ID outside the
  Goal and Outcome types returns `not-a-goal`.
- Ready work is unfinished, isn't running, has finished prerequisites, and has
  no unfinished blockers. Idle resources have spare capacity after counting
  distinct running consumers. Ready work without resource requirements pairs
  with all idle resources and is flagged `unconstrained`.
  The `idle` list also shows blocked resources with `blocked: true`, `blockedBy`
  (unfinished blocker IDs), and `free: 0`. These resources receive no pairs.
- Ranking orders ready work by `wsjf`, or by `cod / job_size` when the explicit
  score is missing and job size is positive. Unscored work sorts last. Ties use
  node IDs. The TypeScript options support custom WSJF keys and state values.

Other types and relations are ignored. Results include a `warnings` array for
malformed attributes encountered by the query.

## Worked example

If `lot-2` depends on `lot-1` and serves `goal-A`, give the two lots
`remaining_days` of 2 and 3. Run `engram plan critical-path goal-A --json`.
The path lists `lot-1` then `lot-2` and totals 5. Once `lot-1` is marked
`stage: "done"`, its weight drops to 0 and the path totals 3.
