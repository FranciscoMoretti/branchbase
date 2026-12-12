import { ArrowLeftIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { BranchBaseConfigSchema } from "../../configuration/branchbase-schema";
import type { BranchBaseConfig } from "../../configuration/branchbase-schema";
import {
  clearConfigDraft,
  loadConfigDraft,
  saveConfigDraft,
} from "../config-draft";
import { FormFeedback } from "../product/async-state";
import { Button } from "./ui/button";
import { Disclosure } from "./ui/disclosure";
import { Textarea } from "./ui/textarea";

export const RepositoryConfigPage = ({
  config,
  configPath,
  error: saveError,
  navigationRequest,
  onClose,
  onDirtyChange,
  onSave,
  pending,
}: {
  config: BranchBaseConfig;
  configPath: string;
  error: Error | null;
  navigationRequest: number;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (value: BranchBaseConfig) => Promise<void>;
  pending: boolean;
}) => {
  const original = useMemo(() => JSON.stringify(config, null, 2), [config]);
  const [source, setSource] = useState(
    () => loadConfigDraft(configPath, original) ?? original
  );
  const [discardRequested, setDiscardRequested] = useState(false);
  const [ignoredNavigationRequest, setIgnoredNavigationRequest] =
    useState(navigationRequest);
  const parsed = useMemo(() => {
    try {
      return BranchBaseConfigSchema.safeParse(JSON.parse(source));
    } catch (error) {
      return {
        message: error instanceof Error ? error.message : "Invalid JSON",
        success: false as const,
      };
    }
  }, [source]);
  const dirty = source !== original;

  useEffect(() => {
    if (dirty) {
      saveConfigDraft(configPath, original, source);
    } else {
      clearConfigDraft(configPath);
    }
  }, [configPath, dirty, original, source]);
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  const discardOpen =
    discardRequested || (dirty && navigationRequest > ignoredNavigationRequest);

  let validationMessage: string | null = null;
  if (!parsed.success) {
    validationMessage =
      "message" in parsed
        ? parsed.message
        : parsed.error.issues
            .slice(0, 4)
            .map(
              (issue) => `${issue.path.join(".") || "config"}: ${issue.message}`
            )
            .join("\n");
  }

  const requestClose = () => {
    if (dirty) {
      setDiscardRequested(true);
    } else {
      onClose();
    }
  };

  const keepEditing = (): void => {
    setDiscardRequested(false);
    setIgnoredNavigationRequest(navigationRequest);
  };

  const saveConfiguration = async (): Promise<void> => {
    if (!parsed.success) {
      return;
    }
    try {
      await onSave(parsed.data);
      clearConfigDraft(configPath);
    } catch {
      // The parent presents the save error; retain the editable draft.
    }
  };

  const discardChanges = (): void => {
    clearConfigDraft(configPath);
    onClose();
  };

  return (
    <section className="bg-background flex min-w-0 flex-col">
      <header className="bg-background shrink-0 border-b">
        <div className="mx-auto flex w-full max-w-5xl items-start gap-3 pb-4">
          <Button
            aria-label="Back to project settings"
            onClick={requestClose}
            size="icon"
            variant="ghost"
          >
            <ArrowLeftIcon />
          </Button>
          <div>
            <h1 className="font-heading text-xl font-medium">Configuration</h1>
            <p className="text-muted-foreground text-sm">
              Checked-in App groups, lifecycle commands, environment templates,
              and readiness.
            </p>
          </div>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 py-4">
          <div>
            <p className="font-medium wrap-anywhere">{configPath}</p>
            <Disclosure
              className="product-diagnostics"
              summary="Ports, URLs and infrastructure"
            >
              <p className="text-muted-foreground text-sm">
                HTTP Apps receive stable Friendly URLs and dynamic backing
                ports. Use tokens such as {"{apps.web.port}"} and{" "}
                {"{apps.web.url}"} in group environment variables. Set an app
                group&apos;s category to &quot;infrastructure&quot; to include
                its instances in the Infrastructure tab.
              </p>
            </Disclosure>
          </div>
          <Textarea
            aria-invalid={!parsed.success}
            aria-describedby={
              parsed.success ? undefined : "configuration-errors"
            }
            aria-label="BranchBase configuration JSON"
            className="bg-muted field-sizing-fixed h-[clamp(16rem,calc(100dvh-22rem),48rem)] resize-y rounded-lg p-4 font-mono text-sm"
            onChange={(event) => setSource(event.target.value)}
            spellCheck={false}
            value={source}
          />
          {validationMessage && (
            <div
              role="alert"
              id="configuration-errors"
              className="config-error-list"
            >
              <strong>Configuration needs attention</strong>
              <ul>
                {[...new Set(validationMessage.split("\n"))].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          <FormFeedback
            error={saveError}
            title="Could not save configuration"
          />
        </div>
      </div>
      <footer className="bg-background shrink-0 border-t">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-end gap-2 py-4">
          {discardOpen ? (
            <>
              <p className="text-muted-foreground mr-auto">
                Discard unsaved configuration changes?
              </p>
              <Button onClick={keepEditing} variant="outline">
                Keep editing
              </Button>
              <Button onClick={discardChanges} variant="destructive">
                Discard changes
              </Button>
            </>
          ) : (
            <>
              <Button onClick={requestClose} variant="outline">
                Cancel
              </Button>
              <Button
                disabled={!(dirty && parsed.success) || pending}
                onClick={saveConfiguration}
              >
                {pending ? "Saving…" : "Save configuration"}
              </Button>
            </>
          )}
        </div>
      </footer>
    </section>
  );
};
