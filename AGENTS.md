## graphify

This project has a graphify knowledge graph at .graphify/.

Rules:
- For codebase or architecture questions, when `.graphify/graph.json` exists, first run `graphify query "<question>"` (or `graphify path "<A>" "<B>"` / `graphify explain "<concept>"`); read `.graphify/GRAPH_REPORT.md` only for broad architecture review or when those commands don't surface enough context
- If .graphify/wiki/index.md exists, navigate it instead of reading raw files
- In Codex, the reliable explicit skill invocation is `$graphify ...`; do not rely on `/graphify ...`
- If the user asks to build, update, query, path, or explain the graph, use the installed `graphify` skill instead of ad-hoc file traversal
- If .graphify/needs_update exists or .graphify/branch.json has stale=true, warn before relying on semantic results and rebuild/update the graph when appropriate
- Before deep graph traversal, prefer `graphify summary --graph .graphify/graph.json` for compact first-hop orientation
- For review impact on changed files, use `graphify review-delta --graph .graphify/graph.json` instead of generic traversal
- After modifying code files in this session, run `npx graphify hook-rebuild` to keep the graph current

## npm Trusted Publishers (owner rule, 16/12/2026)

The conductor of this repo configures the npm Trusted Publishers of ALL packages published from this repo, including future ones: add, edit and delete, in the owner's Chrome (CDP 9222), clicks included (« Add trusted publisher » / « Set up connection », « Save changes »). The owner only touches the 2FA security key; never ask the owner to click.
Fields: GitHub Actions, organization `rhanka`, repository = this repo, workflow file = this repo's publish workflow, environment empty unless the workflow declares one.
Owner verbatims: « tu as le mandat pour le faire pour TOUS les paquets y compris futurs du repo comme TOUS les conductors » ; « je fais que le 2FA et c'est la méthode depuis 12 mois ».
This rule is specific to repos that publish npm packages; it is not part of the generic h2a harness.
