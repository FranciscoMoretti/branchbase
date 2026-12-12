import type { ProjectStatus } from "../../project/status-contract";
import { Button } from "../components/ui/button";
import { FormFeedback } from "./async-state";
import { useProductCommand } from "./data";
import { CopyButton } from "./primitives";

/** Retained runs remain stoppable even when configuration cannot be loaded. */
export const CleanupAppGroups = ({ status }: { status: ProjectStatus }) => {
  const command = useProductCommand();
  const invalid = status.configuration.state === "invalid";
  if (!invalid && status.retainedCleanupTargets.length === 0) {
    return null;
  }
  return (
    <section className="space-y-3 rounded-lg border p-4">
      {invalid && (
        <div className="space-y-1">
          <h2>Project configuration needs repair</h2>
          <p>Fix the configuration file to restore managed starts and logs.</p>
          <div className="inline-flex max-w-full items-center gap-2">
            <code className="min-w-0 break-all">
              {status.repoPath}/.branchbase.json
            </code>
            <CopyButton
              label="Copy project configuration path"
              value={`${status.repoPath}/.branchbase.json`}
            />
          </div>
          {status.configuration.error && (
            <p className="product-muted">{status.configuration.error}</p>
          )}
        </div>
      )}
      {status.retainedCleanupTargets.length > 0 && (
        <div>
          <h2>Retained app groups</h2>
          <p>
            These runs were started with the previous configuration. You can
            still stop them individually.
          </p>
        </div>
      )}
      {status.retainedCleanupTargets.map((group) => {
        const worktree = status.worktrees.find(
          (item) => item.path === group.worktreePath
        );
        return (
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-t py-2"
            key={group.instanceId}
          >
            <div className="min-w-0">
              <strong>{group.name}</strong>
              {worktree && <span> · {worktree.branch}</span>}
              <p className="product-muted break-all">{group.worktreePath}</p>
              {!worktree && (
                <p className="product-muted">The worktree is unavailable.</p>
              )}
            </div>
            <Button
              aria-label={`Stop ${group.name} in ${worktree?.branch ?? group.worktreePath}`}
              disabled={command.isPending || !worktree}
              onClick={() =>
                worktree &&
                command.mutate({
                  appGroupName: `cleanup:${group.instanceId}`,
                  command: "stop-apps",
                  repoPath: status.repoPath,
                  worktreeId: worktree.id,
                })
              }
              variant="outline"
            >
              Stop
            </Button>
          </div>
        );
      })}
      <FormFeedback error={command.error} />
    </section>
  );
};
