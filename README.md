# BranchBase

BranchBase is an open-source, macOS-first local development control plane for Git worktrees. It keeps each worktree's apps, ports, processes, logs, and Codex tasks in one place, so parallel work does not turn into a collection of terminals and forgotten conversations.

Use it when you regularly create worktrees, run several copies of the same app, or have multiple Codex tasks working in the same repository.

[Website](https://branchbase.vercel.app) · [Documentation](https://branchbase-docs.vercel.app) · [Remote machines](https://branchbase-docs.vercel.app/guides/remote-machines)

## What it gives you

- One dashboard for every worktree in a repository.
- Independently startable app groups, such as product apps and local infrastructure.
- Stable Friendly URLs, collision-free backing ports, listener detection, process ownership, and managed logs. App groups can be isolated per worktree or use explicitly selected named instances.
- Command review and trust before repository setup or lifecycle commands run.
- Every non-archived Codex task associated with each exact worktree path.
- Direct **Open task** and **New task** links into the Codex desktop app.
- Optional live Codex activity and automatic BranchBase context through the bundled plugin.

The core model is:

```text
repository
  -> worktrees
       -> app groups
            -> apps, ports, processes, and logs
       -> associated Codex tasks
```

## Quick start

### Requirements

- Core BranchBase: macOS, Git, [Bun](https://bun.sh/) 1.3 or newer, and `lsof` (included with macOS).
- Codex task discovery: a compatible Codex CLI or ChatGPT desktop app bundle.
- **Open task** and **New task**: ChatGPT desktop, which handles `codex://` links.
- Live status and automatic context: the bundled BranchBase plugin installed in Codex, with its hooks trusted.

Codex is optional, and the integration does not require an OpenAI API key.

### Run from a source checkout

Source commands always target this checkout's development session. Use the installed `branchbase` or `bbase` CLI for production, even inside the checkout.

```sh
git clone https://github.com/FranciscoMoretti/BranchBase.git
cd BranchBase
bun install --frozen-lockfile
bun run dev
```

Open the printed URL. The **Dev** badge and browser tab identify the development dashboard. BranchBase asks you to review repository commands before trusting them.

For background development, use `bun run daemon:start` instead of `bun run dev`. Both modes share one session per checkout. Manage either mode from this checkout with these commands.

```sh
bun run daemon:status
bun scripts/daemon.ts dashboard --repo /path/to/your/repository
bun run daemon:stop
```

### Package installation

The npm package is named `branchbase` and requires Bun 1.3 or newer:

```sh
bun add --global branchbase
branchbase start --repo /path/to/your/repository
```

The package also installs `bbase` as a shorter CLI alias. Both commands use the same daemon, configuration, and state:

```sh
bbase start --repo /path/to/your/repository
bbase project list --json
bbase stop
```

When `branchbase` is installed as a project dependency, both commands are also available in package scripts. The package name and configuration import remain `branchbase` and `branchbase/config`.

### CLI-only use

Starting the daemon does not open a browser. The CLI and dashboard share the same daemon, command validation, and command-fingerprint approval rules.

```sh
bun scripts/daemon.ts daemon start
bun scripts/daemon.ts project list --json
bun scripts/daemon.ts project status --repo /path/to/repository --json
bun scripts/daemon.ts app start --repo /path/to/repository --worktree WORKTREE_ID --group APP_GROUP_ID
bun scripts/daemon.ts logs --repo /path/to/repository --worktree WORKTREE_ID --group APP_GROUP_ID
bun scripts/daemon.ts dashboard --repo /path/to/repository
```

`execute` exposes the same commands as the dashboard, including configuration and trust approval. Review the configuration and fingerprints in Project status before approving commands. Failed requests are not automatically retried, avoiding accidental duplicate mutations. The daemon must be running for queries and commands; `help` lists the interface.

After upgrading or switching installations, daemon startup, status, dashboard opening, and CLI requests check the running daemon's build identity. The identity includes the canonical installation path and installed source/assets, so different builds of the same version are detected. A mismatch (including an older daemon without build identity support) exits with a restart instruction before sending application requests. Run `bbase daemon stop`, wait for the old daemon to exit, then `bbase daemon start` using the intended installation. For a source checkout, use `bun scripts/daemon.ts` in place of `bbase`. Build checks never stop the daemon or managed apps automatically, and `stop` remains available across build mismatches.

### Shared TypeScript SDK

The dashboard and CLI use `branchbase/sdk`. In a browser served by the BranchBase daemon, requests use the current origin.

```ts
import { createBranchBase } from "branchbase/sdk";

const bb = createBranchBase();
const projects = await bb.query("projects", {});
const status = await bb.query("project-status", {
  repoPath: "/path/to/repository",
});
const { machines } = await bb.remote({ action: "list" });
```

Outside the browser, supply a `transport(path, init)` that returns a `Promise<Response>`. The bundled CLI supplies a transport that verifies the daemon build. See [Architecture](docs/architecture.md) for the registry, CLI routes and parity tests.

## Interactive terminals

Open **Machines → Terminal** on a worktree, or choose **Terminal** in a local app group's **Logs** tab. Type directly at the prompt. The local shell starts in the selected checkout and closes with its window. A remote shell runs in tmux and survives detaching. Managed app logs remain read-only.

```sh
branchbase terminal --repo /absolute/path/to/project
branchbase terminal --machine cloud-pc --path /home/alex/atlas
```

To send one line to an already open BranchBase terminal, choose **Machines → Open terminals** or use a second CLI. Match the ID shown in the terminal before sending.

```sh
branchbase terminal list
branchbase terminal send TERMINAL_ID -- 'git status --short'
```

Sending appends Enter to the current input, including any text already at the prompt. Check whether a shell, Claude Code, or another program is listening. Keep secrets out of command arguments. Press **Ctrl+]** to close a CLI shell or detach from SSH. Run `branchbase terminal --help` for more targets.

## Remote machines

**Machines → All machines** lists local and connected remote worktrees together. Search by machine, repository, branch, or port. Select **Inspect** for a local worktree or **Terminal** for a remote worktree. Select a machine name for session and connection controls.

Open **Machines → Add machine** on your Mac to connect to a trusted Linux host. BranchBase 0.7 uses your system SSH client. You can use a Tailscale name, an SSH alias, or `user@hostname`. The host needs no BranchBase installation, public dashboard, or extra inbound port.

1. Verify the host key in your terminal and confirm your normal SSH login works without a prompt. For example, run `ssh -o BatchMode=yes cloud-pc true` after the first login. Keep custom ports, keys, and jump hosts in `~/.ssh/config`.
2. Install Git and tmux on the remote machine. Add lsof to detect listening ports automatically. For Debian and Ubuntu, use `sudo apt install git tmux lsof`. Interactive terminals need [Bun 1.3.5 or newer](https://bun.com/blog/bun-v1.3.5) on the Mac.
3. Enter a machine name and SSH destination. Optionally add absolute repository paths, one per line. Leave the list empty for existing tmux sessions or previews by port. **Save and connect** checks the connection before saving. Use **Refresh** after adding worktrees or starting services.
4. Choose **Terminal** on a worktree to start or resume its tmux session. Run `claude` there. **Detach** leaves the session running. **Attach** opens an existing tmux session for the same SSH user. A process started outside tmux cannot be attached this way. Sessions survive browser disconnects while the remote tmux server stays up.
5. Click a detected port for a web app or enter a port from 1024 to 65535 under **Private previews**. Detection finds TCP listeners and can include non-web services. SSH must permit local forwarding to the remote loopback address. Use the local preview link for applications serving HTTP on remote IPv4 loopback. Apps that hardcode another host, port, or WebSocket URL may need their development server configuration adjusted.

Each preview uses a stable Portless hostname such as `cloud-pc-3000-a1b2c3d4.preview.localhost:1355`. Its backing port may change. Keep the machine name and dashboard profile the same to reuse bookmarks. BranchBase refreshes connected inventories and retries dropped SSH tunnels. Terminals retry transport errors up to six times without replaying input. **Disconnect** cancels retries and closes the local clients. After a dashboard restart, connect again and reopen the same port.

Only use machines and web apps you trust. Terminal input runs as your SSH user with that user's normal shell privileges. BranchBase saves connection names, destinations, and repository paths in the current profile's `machines.json`. SSH handles credentials. Terminal output and worktree snapshots stay in memory. Remote inventory uses read-only Git inspection and does not execute repository recipes. Keep the BranchBase daemon on loopback.

## Claude Code sessions

In BranchBase 0.9, open **Machines → All machines → Show sessions**. The dashboard checks `claude agents --json` on this Mac and each connected machine while the panel is visible. **Needs attention** brings blocked sessions, dialogs and failures to the top. Only session metadata is displayed. No transcript indexing, API key or Claude plugin is required.

Use **Attach** for a remote background session or an interactive session inside tmux. For a background session on this Mac, copy the attach command to your terminal. See the [Claude Code guide](https://branchbase-docs.vercel.app/guides/claude-code) for setup, privacy and limitations.

## Codex integration

BranchBase matches Codex tasks to worktrees using the task's exact canonical working directory. It exposes every matching non-archived top-level task; the UI may emphasize the newest one, but the backend does not discard the others.

### Task discovery and desktop links

No plugin is required for the basic integration:

1. Start BranchBase for a repository.
2. Open that repository in the dashboard.
3. Select a worktree to see all of its associated Codex tasks.
4. Use **Open task** to continue an existing conversation or **New task** to open Codex at that worktree's path.

BranchBase starts a private `codex app-server` process and decodes only task names, IDs, timestamps, Git metadata, and exact working directories. Although a task-list response can contain a preview, BranchBase does not retain, project, or expose it, and it never requests full turns or transcripts with `thread/read`. If task discovery is unavailable, the rest of BranchBase continues to work; the **New task** link is still rendered and works when ChatGPT desktop is installed.

### Optional live status and automatic context

Install the bundled BranchBase plugin to add **Working**, **Waiting for approval**, **Ready**, and **Unknown** activity plus automatic BranchBase context:

```sh
codex plugin marketplace add FranciscoMoretti/BranchBase --ref main
codex plugin add branchbase@branchbase
```

Then restart the ChatGPT desktop app, keep the BranchBase daemon running, and open or resume a Codex task at a worktree whose root contains a valid `.branchbase.json`. Review and trust the BranchBase plugin hooks when Codex asks.

The context uses an explicit allowlist: canonical worktree path, branch, app and group labels, ports, URLs, and process/readiness state. This helps Codex use the correct running app instead of starting a competing server. Managed logs, environment values, repository command definitions, prompts, transcripts, and tool arguments or results are omitted. Hooks are fail-open: if BranchBase is stopped or the plugin is disabled, Codex continues normally and live activity eventually becomes Unknown.

See the official [Codex plugin](https://learn.chatgpt.com/docs/plugins) and [hook](https://learn.chatgpt.com/docs/hooks) documentation for the underlying installation and trust model.

## Discover projects without configuration

Use **Add project → Development folder** to watch a folder containing Git repositories, or choose **Single project** to add one repository. BranchBase includes linked worktrees even when their checkouts live outside that folder. No `.branchbase.json` is needed for observation.

On macOS, observed projects show associated TCP listeners, process start times, and sampled CPU and memory. Verified HTTP listeners have Open links; other listeners have copyable addresses. Processes are associated by working directory and Git root. BranchBase does not infer app groups, claim who launched a process, retrieve an external process's logs, or take control of it.

Development-folder scans run every 30 seconds while the dashboard is active; **Development folders → Scan now** refreshes them immediately. Scans go three levels deep, skip hidden and dependency directories and symlinks, and stop traversing once a repository is found. Each folder scan is limited to 2,000 visited directories and 100 repositories; up to 20 development folders can be watched. Removing a folder keeps discovered projects. Removing a project suppresses its rediscovery until it is explicitly added again.

**Configure app groups** creates a reviewed starter configuration. Command approval remains a separate step before Start or Setup can execute anything.

## Last activity

In **Repositories** or **Worktrees**, choose **Display → Last activity**. Sort by the column or hover over a timestamp to see the reason, branch and precise time. Keyboard users can focus the timestamp. A dash means no signal is available.

The latest signal wins. BranchBase compares its recorded events, the commit time of each worktree's HEAD, modified times of existing uncommitted files (including staged and untracked files), Codex task updates and local Claude Code session activity. Ignored build output, deleted files and symlinks are excluded from file checks. Agent activity does not establish who changed a file.

Run `bbase last-activity` for saved repositories or `bbase last-activity --repo .` for worktrees. The Activity page and `bbase activity` still show the recorded BranchBase history. Only the optional column and the new query request additional signals.

## Disk, RAM, and CPU

In **Repositories**, enable **Display → Disk usage** to measure the repositories matching the current filters. The column and footer total are hidden by default. Your browser remembers the setting. For a single size, open **Repository details** or run `bbase project disk --repo .`. The total includes all worktree folders, even for repositories without `.branchbase.json`. Opening a repository still measures its worktrees automatically.

Disk scans run in the background, with at most two folders measured at once and a 30-second limit per folder. At most 64 scans wait in the queue; queued scans expire after 30 seconds without a status read, and the cache retains at most 512 folders. The daemon saves up to 512 recent measurements in `disk-usage.json` in its own state directory. It checks folder identity before reusing a saved size. After a restart, sizes under five minutes old are immediately available. Older sizes appear as updating while a fresh scan runs. Values refresh every five minutes while viewed. Turning the column off stops new requests. Scans already submitted may finish and populate the cache. Initial and partial measurements are labeled rather than presented as complete totals.

Sizes include dependencies, build output, and ignored files inside each folder. Symlinks and mounted filesystems are not traversed. External caches and container volumes outside the folders are excluded. The primary folder includes shared Git data. Project totals sum folder estimates; shared files or nested worktrees may be counted more than once, and filesystem storage sharing means measured size is not guaranteed space reclaimed.

Use a linked worktree's actions menu to **Delete worktree** when appropriate. The confirmation includes its path and measured size. BranchBase takes a fresh service observation before removal, protects the primary worktree, and never forces Git removal. A shared service owned by another worktree does not block deletion of an idle consumer. External processes can still start after the observation; BranchBase cannot lock launches from unrelated terminals. Dirty or locked worktrees are refused. Deletion removes ignored local files too, but keeps the Git branch.

## Repository configuration

Commit `.branchbase.json` at the repository root. The setup command prepares one worktree; each app group can then be started and stopped independently.

```json
{
  "$schema": "https://raw.githubusercontent.com/FranciscoMoretti/BranchBase/main/schema/branchbase.schema.json",
  "version": 1,
  "setup": { "argv": ["bun", "install"] },
  "appGroups": {
    "Product Apps": {
      "instances": { "mode": "per-worktree" },
      "start": { "argv": ["bun", "run", "dev:branchbase"] },
      "stop": "process",
      "env": {
        "WEB_PORT": "{apps.Web.port}",
        "API_PORT": "{apps.API.port}",
        "API_URL": "{apps.API.url}"
      },
      "apps": {
        "Web": { "protocol": "http", "readiness": "tcp" },
        "API": {
          "protocol": "http",
          "readiness": { "type": "http", "path": "/health" }
        }
      }
    },
    "Local Infrastructure": {
      "category": "infrastructure",
      "instances": { "mode": "selectable" },
      "start": { "argv": ["docker", "compose", "up", "-d"] },
      "stop": { "argv": ["docker", "compose", "down"] },
      "env": {
        "PGHOST": "{apps.Postgres.host}",
        "PGPORT": "{apps.Postgres.port}"
      },
      "apps": {
        "Postgres": { "protocol": "tcp", "readiness": "tcp" }
      }
    }
  }
}
```

Important configuration behavior:

- The Primary worktree's `.branchbase.json` is the Project default. Every worktree inherits it unless **This worktree** is selected as its Configuration source in App-group details → Configuration.
- A worktree-specific selection reads `.branchbase.json` from that worktree, so a branch can test different commands or App groups without changing its siblings. If the selected file is missing or invalid, BranchBase visibly falls back to the Project default while preserving the worktree-specific preference.
- Commands are argv arrays and run from the selected worktree root.
- With `"stop": "process"`, Start must remain in the foreground. BranchBase owns that process and terminates it on Stop.
- A command-based Stop is useful for detached infrastructure such as Docker Compose.
- Set `"category": "infrastructure"` on an App group to include its instances in the Infrastructure tab. The default is `"application"`; names do not determine category. Shared instances appear once, with their selecting worktrees.
- App groups default to `"instances": { "mode": "per-worktree" }`, which gives every worktree its own stable endpoints without any slot or port setup.
- `"mode": "selectable"` creates a shared Default instance and lets each worktree select or create named alternatives—for example, an isolated Docker Compose database for a migration experiment.
- BranchBase assigns each instance collision-free loopback backing ports and keeps them stable across Stop and Restart.
- HTTP Apps receive stable `*.localhost` Friendly URLs through Portless. TCP Apps expose their assigned host and port to command templates.
- App-group environment values can be literals or templates such as `{apps.Web.port}`, `{apps.Web.directUrl}`, and `{apps.Web.url}`. A group may reference another selected instance's host, port, direct URL, or Friendly URL with tokens such as `{appGroups.Local Infrastructure.apps.Postgres.port}`.

For a repository without configuration, BranchBase can prepare a starter file based on common runtime markers. Undetected commands are clearly labeled and require editing for the project. Creating the file does not approve commands; you review and trust the resulting fingerprint before anything runs.

### Repository tooling API

Bun scripts can reuse BranchBase's checked-in configuration contract:

```ts
import {
  findBranchBaseConfig,
  loadBranchBaseConfig,
  resolveStartCommand,
  type ResolvedBranchBaseAppGroups,
  type BranchBaseConfig,
} from "branchbase/config";
```

The public API exposes configuration schemas and types, discovery/loading, and command resolution against an active run's endpoint values. Endpoint allocation, Portless routing, process ownership, command execution, trust, and controller internals remain private.

## Architecture

Maintained decisions and compatibility notes live in:

- [ADR 0001: Portless runtime](docs/adr/0001-portless-runtime.md)
- [ADR 0002: Repository schema and local state](docs/adr/0002-repository-schema-and-local-state.md)
- [ADR 0003: Adopt the BranchBase namespace](docs/adr/0003-branchbase-namespace.md)

## Development

```sh
bun install
bun run dev
bun run lint
bun run test:types
bun run test
bun run test:integration
bun run build
```

The installed daemon uses `~/.branchbase/`. Each source checkout uses `~/.branchbase/development/<checkout-id>/`, keyed by its canonical path. The two can run together. They keep separate repository catalogs, state, command approvals, PID files, managed-process records, logs, routes, and Codex hook capabilities. Stopping development releases its session and stops its own Portless proxy. Codex task discovery can still see the same tasks.

The checkout chooses available ports. To pin them, set `BRANCHBASE_PORT` and `BRANCHBASE_PORTLESS_PORT`. The default production ports 3999 and 1355 are reserved. On macOS, optional loopback entries in `/etc/hosts` and a local Portless proxy can provide `http://dev.branchbase.local/` and `http://branchbase.local/`. The CLI checks the destination PID before advertising an alias and otherwise prints the direct URL. BranchBase does not install those aliases.

Development checks for verified production runs before starting or restarting an app group, running a custom Stop command, setting up a worktree, or removing it. Both environments still operate on real files and services. Use separate worktrees and separate database, container, and external service configurations when testing changes that could affect production.

Git, configuration, port inspection, process ownership, and command rules stay behind `WorkspaceController` and its internal modules.

## Worktree endpoint profiles

Keep one shared configuration while giving a chosen worktree exact local ports. Add an optional section to `.branchbase.json`, using existing group and app IDs:

```json
"endpointProfiles": {
  "localhost": {
    "name": "Localhost",
    "ports": { "Product Apps": { "Web": 3000, "API": 8000 } }
  }
}
```

In the worktree view, select **Endpoint profile → Localhost → Apply endpoints**. Other worktrees keep their selections and assignments. Worktrees on Project default use literal configured ports, or stable automatic assignments when no literal port is declared. Existing environment and argv bindings such as `{apps.Web.port}` receive the assigned value.

The same operation is available without the dashboard:

```sh
bbase execute select-endpoint-profile --input '{"repoPath":"/path/to/project","worktreeId":"WORKTREE_ID","profileId":"localhost"}'
```

Use `"profileId":null` to return to Project default. Find worktree IDs with `bbase project status --repo /path/to/project --json`.

Apply only after stopping the affected apps and releasing `bbase exec` command contexts. All requested ports are checked before the selection changes; a conflict leaves the previous assignments intact. Another worktree's reservations are protected even while stopped. Stop and Restart retain the selection. Changes do not start apps or alter Friendly URLs. Profiles support per-worktree application groups; shared and infrastructure endpoints retain their existing configuration. A profile cannot contradict an app's literal `port`.

Direct URLs continue to use `127.0.0.1`. A tool configured for `localhost` can use the selected port, but the two hostnames remain different browser origins; authentication-origin configuration is separate.

## Resource profiles

Use shared project infrastructure, isolated resources per worktree, or existing services on your machine. Profiles support branch rules, connection previews, dependency startup, and explicit restarts when switching. See the [resource profiles guide](docs/resource-profiles.md) for configuration and Docker Compose examples.

Declare infrastructure definition files in `.branchbase.json` under `managedResources` to discover them automatically. Named managed resources can also serve applications across projects, with independent lifecycle commands, fixed ports, connection outputs, and command approval. See the [managed resources guide](docs/managed-resources.md).

## Documentation site

The [Blume](https://useblume.dev) site is a private Bun workspace in `website/`. Edit pages in `website/content/` and adjust each section’s `meta.ts` to order the sidebar. Contributor notes stay in `docs/`.

Use Bun 1.3.11 and Node.js 22.19 or newer. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run docs:dev
```

Open the URL printed by Blume. For a different port, run `bun run docs:dev --port 4500`.

| Command | What it does |
| --- | --- |
| `bun run docs:validate` | Check internal links, images, and anchors in strict mode. |
| `bun run docs:verify` | Validate and build in `website/.blume-verify/dist/` while the docs dev server runs. |
| `bun run docs:build` | Validate and build the static site in `website/dist/` with the docs dev server stopped. |
| `bun run docs:preview` | Build or restore the site, then serve the static output locally. |
| `bun run build:all` | Build the dashboard, homepage, and docs together, as in CI. |

Turborepo caches the builds and link checks. The CLI packaging workflow uses `bun run build` for the dashboard alone. Blume and generated docs stay out of the published CLI.

The product homepage is a separate Vite workspace in `site/`. Use `bun run site:dev` and `bun run site:build`. Deploy only the generated `site/dist/` and `website/dist/` folders to their respective Vercel projects. The local dashboard and its API are never part of the public sites.

## License

Apache-2.0
