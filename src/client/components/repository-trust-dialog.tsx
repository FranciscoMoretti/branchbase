import { ShieldCheckIcon } from "lucide-react";

import { FormFeedback } from "../product/async-state";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Disclosure } from "./ui/disclosure";

const trustButtonLabel = (pending: boolean, actionLabel: string | null) => {
  if (pending) {
    return "Trusting…";
  }
  return actionLabel
    ? `Trust and ${actionLabel.replace(/^./u, (letter) => letter.toLowerCase())}`
    : "Trust commands";
};

const dismissButtonLabel = (actionLabel: string | null) =>
  actionLabel ? "Cancel" : "Continue without trusting";

const reviewedCommand = (
  value: string
): {
  command: string;
  description: string;
  label: string;
} => {
  const separator = value.indexOf(": ");
  const label = separator === -1 ? "Command" : value.slice(0, separator);
  const command = separator === -1 ? value : value.slice(separator + 2);
  let description = "Starts the App group.";
  if (label === "Setup") {
    description = "Prepares a newly created worktree.";
  } else if (label.endsWith(" Stop")) {
    description = "Stops the App group with its configured command.";
  }
  return { command, description, label };
};

export const RepositoryTrustDialog = ({
  actionLabel,
  commands,
  error,
  onClose,
  onTrust,
  open,
  pending,
  repoPath,
  sources,
}: {
  actionLabel: string | null;
  commands: string[];
  error: Error | null;
  onClose: () => void;
  onTrust: () => Promise<void>;
  open: boolean;
  pending: boolean;
  repoPath: string;
  sources?: {
    directory: string;
    label: string;
    path: string;
    fingerprint: string;
    approved: boolean;
  }[];
}) => {
  const review =
    actionLabel === "Review commands" ||
    actionLabel === "Review worktree commands";
  const approved = review && sources?.every((source) => source.approved);
  let description =
    "You can inspect this repository while its commands await approval.";
  if (actionLabel) {
    description = `To ${actionLabel.toLowerCase()}, approve the commands below.`;
  }
  if (review) {
    description =
      "Review the configuration and exact commands covered by this approval.";
  }
  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!(nextOpen || pending)) {
          onClose();
        }
      }}
      open={open}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {review ? "Command review" : "Trust repository commands?"}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {sources?.length ? (
          <div className="command-sources">
            {sources.map((source) => (
              <div key={source.label + source.path}>
                <strong>{source.label}</strong>
                <span>Execution directory</span>
                <code>{source.directory}</code>
                <span>Configuration source</span>
                <code>{source.path}</code>
                <Disclosure summary="Command fingerprint">
                  <code>{source.fingerprint}</code>
                </Disclosure>
              </div>
            ))}
          </div>
        ) : (
          <code className="bg-muted px-2 py-1.5 break-all">{repoPath}</code>
        )}
        <div className="divide-y">
          {commands.map((value) => {
            const item = reviewedCommand(value);
            return (
              <section
                className="space-y-2 py-3 first:pt-0 last:pb-0"
                key={value}
              >
                <div className="space-y-0.5">
                  <h3 className="font-medium">{item.label}</h3>
                  <p className="text-muted-foreground">{item.description}</p>
                </div>
                <code className="bg-muted block px-2 py-1.5 break-all">
                  {item.command}
                </code>
              </section>
            );
          })}
        </div>
        <p className="text-muted-foreground">
          Trust is saved for this command fingerprint. BranchBase asks again if
          the configured commands change.
        </p>
        <FormFeedback error={error} title="Could not approve commands" />
        <DialogFooter>
          <Button disabled={pending} onClick={onClose} variant="outline">
            {approved ? "Done" : dismissButtonLabel(actionLabel)}
          </Button>
          {!approved && (
            <Button disabled={pending} onClick={onTrust}>
              <ShieldCheckIcon data-icon="inline-start" />
              {trustButtonLabel(pending, review ? null : actionLabel)}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
