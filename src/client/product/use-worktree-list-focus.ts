import { useLayoutEffect, useRef } from "react";
import type { FocusEvent } from "react";

import type { WorktreeSnapshot } from "../../project/worktree-status-contract";

interface RowFocus {
  row: HTMLElement;
  control: HTMLElement;
  groupId?: string;
}

const focusReturnedRow = (container: HTMLElement, previous: RowFocus) => {
  const rows = container.querySelectorAll<HTMLElement>("[data-worktree-id]");
  const row = [...rows].find(
    (item) => item.dataset.worktreeId === previous.row.dataset.worktreeId
  );
  const groups = row?.querySelectorAll<HTMLElement>("[data-group-id]") ?? [];
  const group = [...groups].find(
    (item) => item.dataset.groupId === previous.groupId
  );
  const button =
    group?.querySelector<HTMLButtonElement>(
      "[data-lifecycle-action]:enabled"
    ) ??
    row?.querySelector<HTMLButtonElement>(".product-branch-button:enabled");
  button?.focus();
};

/** Preserve the worktree a keyboard user was operating when polling clears an attention row. */
export const useWorktreeListFocus = (
  filter: string | undefined,
  worktrees: WorktreeSnapshot[]
) => {
  const container = useRef<HTMLDivElement>(null);
  const focused = useRef<RowFocus | null>(null);
  const recovered = useRef<RowFocus | null>(null);

  const trackFocus = (event: FocusEvent<HTMLDivElement>) => {
    const row = event.target.closest<HTMLElement>("[data-worktree-id]");
    if (row) {
      focused.current = {
        control: event.target,
        groupId:
          event.target.closest<HTMLElement>("[data-group-id]")?.dataset.groupId,
        row,
      };
      recovered.current = null;
    }
  };

  const trackBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (
      event.relatedTarget
        ? !event.currentTarget.contains(event.relatedTarget)
        : event.target.isConnected
    ) {
      focused.current = null;
    }
  };

  useLayoutEffect(() => {
    const previous = focused.current;
    if (
      filter === "attention" &&
      previous &&
      !worktrees.some((tree) => tree.id === previous.row.dataset.worktreeId)
    ) {
      focused.current = null;
      if (document.activeElement !== document.body) {
        return;
      }
      recovered.current = previous;
      const showAll =
        container.current?.querySelector<HTMLButtonElement>(
          "[data-show-all-worktrees]"
        ) ?? document.querySelector("#worktree-filter-all");
      showAll?.focus();
    }
    if (
      previous &&
      previous.row.isConnected &&
      !previous.control.isConnected &&
      document.activeElement === document.body &&
      container.current
    ) {
      focused.current = null;
      focusReturnedRow(container.current, previous);
    }
    if (filter === "all" && recovered.current && container.current) {
      const target = recovered.current;
      recovered.current = null;
      if (
        document.activeElement === document.body ||
        document.activeElement?.id === "worktree-filter-all"
      ) {
        focusReturnedRow(container.current, target);
      }
    }
  }, [filter, worktrees]);

  return {
    onBlurCapture: trackBlur,
    onFocusCapture: trackFocus,
    ref: container,
  };
};
