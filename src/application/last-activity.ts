import { readGitActivity } from "../adapters/git/last-activity";
import type { ResolvedWorktree } from "../adapters/git/project-worktrees";
import { pathInside } from "../adapters/host/ports";
import type { CodexIntegrationAdapterSnapshot } from "../codex/codex-integration";
import type { ActivityEvent, LastActivity } from "../project/catalog-contract";
import type { ClaudeSession } from "../project/remote-contract";

export type ActivityTarget = ResolvedWorktree & { repoPath: string };
interface Sources {
  targets: (path?: string) => Promise<ActivityTarget[]>;
  events: (path?: string) => ActivityEvent[];
  codex: (
    targets: ActivityTarget[]
  ) => Promise<CodexIntegrationAdapterSnapshot>;
  claude: () => Promise<ClaudeSession[]>;
}
interface Scan {
  root?: string;
  results: LastActivity[];
  expires: number;
  pending?: Promise<void>;
}

export const latestByRow = (items: LastActivity[], repoPath?: string) => {
  const rows = new Map<string, LastActivity>();
  for (const item of items) {
    const key = repoPath ? item.worktreeId : item.repoPath;
    if (!key || (repoPath && repoPath !== item.repoPath)) {
      continue;
    }
    const at = Date.parse(item.at);
    const previous = rows.get(key);
    if (at > 0 && (!previous || at > Date.parse(previous.at))) {
      rows.set(key, item);
    }
  }
  return [...rows.values()].toSorted(
    (a, b) => Date.parse(b.at) - Date.parse(a.at)
  );
};

const add = (
  items: LastActivity[],
  target: ActivityTarget,
  at: number,
  source: LastActivity["source"],
  message: string
) => {
  if (!Number.isFinite(at) || at <= 0 || at > 8_640_000_000_000_000) {
    return;
  }
  items.push({
    at: new Date(at).toISOString(),
    message,
    repoPath: target.repoPath,
    source,
    worktreeId: target.id,
    worktreeName: target.branch ?? undefined,
  });
};

const addCodex = (
  items: LastActivity[],
  targets: ActivityTarget[],
  snapshot: CodexIntegrationAdapterSnapshot
) => {
  const byPath = new Map(targets.map((target) => [target.path, target]));
  for (const { task, worktreePath } of snapshot.tasks) {
    const target = byPath.get(worktreePath);
    if (!target) {
      continue;
    }
    add(
      items,
      target,
      Date.parse(task.updatedAt),
      "codex",
      "Codex task updated"
    );
    if (task.activity) {
      add(
        items,
        target,
        Date.parse(task.activity.observedAt),
        "codex",
        "Codex activity observed"
      );
    }
  }
};

const waitFor = async (pending: Promise<void>, ms: number) => {
  const timeout: PromiseWithResolvers<void> = Promise.withResolvers();
  const timer = setTimeout(timeout.resolve, ms);
  try {
    await Promise.race([pending, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
};

// Independent from the durable event feed. Only a visible column or an explicit
// CLI/SDK query asks for Git and local agent observations.
export class LastActivityReader {
  private readonly sources: Sources;
  private readonly cache = new Map<string, Scan>();
  private readonly claudeActivity = new Map<string, LastActivity>();
  private closed = false;
  constructor(sources: Sources) {
    this.sources = sources;
  }
  close() {
    this.closed = true;
    this.cache.clear();
    this.claudeActivity.clear();
  }
  async read(repoPath?: string, mode: "quick" | "wait" = "wait") {
    const key = repoPath ?? "";
    const scan: Scan = this.cache.get(key) ?? { expires: 0, results: [] };
    if (!scan.pending && Date.now() >= scan.expires) {
      this.cache.set(key, scan);
      scan.pending = this.refresh(scan, repoPath);
    }
    if (scan.pending) {
      await waitFor(scan.pending, mode === "quick" ? 200 : 8500);
    }
    const scope = scan.root ?? repoPath;
    const events = this.sources
      .events(scope)
      .map(({ at, message, repoPath: path, worktreeId, worktreeName }) => ({
        at,
        message,
        repoPath: path,
        source: "branchbase" as const,
        worktreeId,
        worktreeName,
      }));
    return {
      items: latestByRow([...events, ...scan.results], scope),
      pending: Boolean(scan.pending),
    };
  }
  private async refresh(scan: Scan, repoPath?: string) {
    try {
      const targets = await this.sources.targets(repoPath);
      if (!targets.length || this.closed) {
        scan.results = [];
        return;
      }
      scan.root = repoPath ? targets[0].repoPath : undefined;
      const items: LastActivity[] = [];
      if (!scan.results.length) {
        scan.results = items;
      }
      const queue = targets.values();
      const worker = async () => {
        for (const target of queue) {
          if (this.closed) {
            return;
          }
          // oxlint-disable-next-line no-await-in-loop -- Limit concurrent worktree scans.
          const activity = await readGitActivity(target.path, target.head);
          if (activity) {
            add(items, target, activity.at, activity.source, activity.message);
          }
        }
      };
      const codex = async () =>
        addCodex(items, targets, await this.sources.codex(targets));
      const claude = async () =>
        this.addClaude(items, targets, await this.sources.claude());
      await Promise.allSettled([
        codex(),
        claude(),
        ...Array.from({ length: Math.min(4, targets.length) }, worker),
      ]);
      scan.results = latestByRow(items, scan.root);
    } catch {
      // A missing checkout still has its recorded BranchBase history.
    } finally {
      scan.pending = undefined;
      scan.expires = Date.now() + (repoPath ? 15_000 : 60_000);
      for (const [key, value] of this.cache) {
        if (this.cache.size <= 16) {
          break;
        }
        if (!value.pending) {
          this.cache.delete(key);
        }
      }
    }
  }
  private addClaude(
    items: LastActivity[],
    targets: ActivityTarget[],
    sessions: ClaudeSession[]
  ) {
    const sorted = targets.toSorted((a, b) => b.path.length - a.path.length);
    for (const session of sessions) {
      const target = sorted.find((tree) => pathInside(session.cwd, tree.path));
      if (!target) {
        continue;
      }
      const working = session.state === "working";
      const signals: LastActivity[] = [];
      add(
        signals,
        target,
        working ? Date.now() : session.startedAt,
        "claude",
        working ? "Claude Code observed working" : "Claude Code session started"
      );
      const [event] = signals;
      const previous = this.claudeActivity.get(target.id);
      if (event && (!previous || event.at > previous.at)) {
        this.claudeActivity.delete(target.id);
        this.claudeActivity.set(target.id, event);
        const oldest = this.claudeActivity.keys().next();
        if (this.claudeActivity.size > 512 && !oldest.done) {
          this.claudeActivity.delete(oldest.value);
        }
      }
    }
    for (const { id, repoPath } of targets) {
      const event = this.claudeActivity.get(id);
      if (event) {
        items.push({ ...event, repoPath });
      }
    }
  }
}
