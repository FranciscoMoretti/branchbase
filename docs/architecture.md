# Architecture

BranchBase is one modular application with two interaction clients. CLI-only use does not require the dashboard or Codex. Both clients use the local HTTP daemon, which owns lifecycle operations and operational writes.

```text
client/ (dashboard)    adapters/cli/
          \           /
              sdk/
                |
          adapters/http/
                 |
           application/
       commands + WorkspaceController
                 |
  project/ configuration/ app-group/ activity/ codex/
                 |
  adapters/git/ host/ routing/ persistence/

daemon/ composes the production dependencies and writer lease
```

## Module ownership

| Module | Responsibility |
| --- | --- |
| `sdk` | Browser-safe client for queries, commands, remote actions and streaming terminal sessions. |
| `application` | Operation contracts, use-case ordering, explicit refresh/reconciliation, and the `WorkspaceController` facade. |
| `project` | Discovery, catalog metadata, and shared Project status. The configured worktree contract is a detail of that status, not another source of truth. |
| `configuration` | Checked-in configuration resolution, validation, initialization, and fingerprint approval policy. A selected source and its validity are separate facts. |
| `app-group` | Lifecycle serialization, instance/endpoint assignments, readiness, and canonical status rules. |
| `activity` | Derivation of operational history changes; the catalog persists its bounded history and baselines. |
| `codex` | Optional task integration and bounded activity/context metadata. |
| `adapters` | Git, macOS/process inspection, routing, atomic storage, HTTP, and CLI mechanics. |
| `daemon` | Production composition and the process-lifetime single-writer lease. |

## Adding a product operation

Both the dashboard and the CLI call `createBranchBase()` from `branchbase/sdk`. The dashboard uses same-origin HTTP. The CLI supplies the daemon transport that checks the installation and build identity. The daemon owns the operation and its approval policy. Neither client needs to launch the other.

1. Define input and result schemas in the [operation registry](../src/application/operations.ts) or its command and remote contracts. Keep policy in the application and controller modules.
2. Connect the daemon handler and expose a named [CLI route](../src/adapters/cli/routes.ts). The named command parser derives flags from the input schema. Remote actions with custom arguments also need a handler.
3. Call the SDK from the dashboard. Use `query` for reads, `execute` for commands, `remote` for machine actions and `terminal` for a live attachment. The SDK keeps the terminal channel private, serializes writes and reports stream failures through `read()`. Always close an attachment when finished.
4. Exercise both clients. The [route tests](../src/adapters/cli/parity.test.ts) compare registered operations with CLI help and routing. The [dependency tests](../src/application/architecture.test.ts) check for direct endpoint calls in either client. Both run under `bun test`.

Daemon health checks, session negotiation and inbound hooks are transport details. The CLI owns its terminal display and the browser owns its view state.

## Repository performance

A catalog refresh reads Git with up to six concurrent processes. Folder discovery, reconciliation, configuration and observation share the resulting worktree list for each repository. The controller batches activity updates after collecting the rows. The next poll and individual operations read Git again.

The dashboard requests `projects` with `disk: "skip"`. Display and Repository details request `project-disk` for the relevant repositories. The daemon resolves scan targets from Git and keeps a bounded history of completed sizes in its own state directory. A cache entry can provide a display value only after its directory identity matches. A stale value remains marked as pending until a new scan completes.

## Rules that matter

- Dependencies must not point from application/domain/infrastructure back to interaction clients or daemon bootstrap. Browser-reachable contracts must not import host runtime code. Architecture tests enforce these constraints.
- `readProjectStatus` and `readConfiguredStatus` are read operations. `refreshProjectStatus` explicitly performs reconciliation and activity recording; the HTTP query uses this application operation. Legacy `inspect` remains a configured-only compatibility facade with refresh semantics.
- Configuration failures do not erase discovered worktrees or retained runs. Runtime and observation failures are reported independently. The legacy configured-only HTTP endpoint remains for compatibility.
- Reconciliation assigns stable identities, but backing ports are allocated only by lifecycle execution. Status collectors do not mint IDs or update persisted state; application refresh operations may reconcile identities and record observations.
- Setup and App-group actions execute only fingerprint-approved repository commands. Stop uses captured run information and fresh ownership evidence; invalid current configuration does not prevent cleanup.
- Command receipts distinguish `accepted` background Setup work from `completed` operations. Inspect Project status for subsequent Setup success or failure; command acceptance is not a claim that Setup succeeded.
- Restart serializes the complete stop/start operation. Shared instances use the same lock keys regardless of the requesting worktree.
- Infrastructure implementations satisfy narrow consumer interfaces. Do not add empty interfaces, inheritance trees, or generic job frameworks merely to resemble a layered diagram.
- Tests should cover public behavior and seam contracts: partial status, atomic lifecycle behavior, stale ownership, persistent identities, approval drift, and client/daemon parity.

## Validation

```sh
bun lint
bun test:types
bun test
bun run build
bun run test:integration
bun run test:pack
```

The optional live Codex compatibility test is skipped unless explicitly enabled. The Portless integration suite is separate from the default tests because it exercises real host routing resources.
