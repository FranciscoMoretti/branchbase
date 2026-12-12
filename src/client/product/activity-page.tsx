import {
  ChevronRightIcon,
  CircleCheckIcon,
  CircleAlertIcon,
  CircleIcon,
} from "lucide-react";
import { useState } from "react";

import type { ActivityEvent } from "../../project/catalog-contract";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { QueryContent } from "./async-state";
import { hrefFor, useActivity } from "./data";
import { Blank, PageHeading, Search } from "./primitives";

const activityIcons = {
  info: CircleIcon,
  success: CircleCheckIcon,
  warning: CircleAlertIcon,
};

const ActivityRow = ({
  event,
  scoped,
}: {
  event: ActivityEvent;
  scoped: boolean;
}) => {
  const Icon = activityIcons[event.severity];
  const context = [
    !scoped && event.repoPath.split("/").at(-1),
    event.worktreeName,
    event.groupId,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <a
      className="product-event"
      href={hrefFor(
        event.worktreeId
          ? {
              group: event.groupId,
              repo: event.repoPath,
              worktree: event.worktreeId,
            }
          : { repo: event.repoPath }
      )}
    >
      <Icon data-severity={event.severity} aria-hidden="true" />
      <div>
        <span className="sr-only">{event.severity} </span>
        <strong>{event.message}</strong>
        {context && <p className="product-muted">{context}</p>}
      </div>
      <span className="event-kind">{event.kind}</span>
      <time dateTime={event.at}>
        {new Date(event.at).toLocaleString(undefined, {
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          month: "short",
        })}
      </time>
      <ChevronRightIcon aria-hidden="true" />
    </a>
  );
};

export const activityPeriodStart = (
  period: string,
  selectedAt: number,
  refreshedAt: number
): number =>
  period === "all"
    ? 0
    : Math.max(selectedAt, refreshedAt) -
      (period === "day" ? 1 : 7) * 86_400_000;

export const ActivityPage = ({
  repoPath,
  groupId,
  worktreeId,
}: {
  repoPath?: string;
  groupId?: string;
  worktreeId?: string;
}) => {
  const activity = useActivity(repoPath);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(50);
  const [period, setPeriod] = useState("all");
  const [worktree, setWorktree] = useState("all");
  const [initialNow, setInitialNow] = useState(() => Date.now());
  const worktrees = [
    ...new Map(
      (activity.data ?? [])
        .filter((event) => event.worktreeId)
        .map((event) => [
          event.worktreeId ?? "",
          event.worktreeName ?? event.worktreeId ?? "",
        ])
    ).entries(),
  ];
  const since = activityPeriodStart(period, initialNow, activity.dataUpdatedAt);
  const [kind, setKind] = useState("all");
  const events = (activity.data ?? []).filter(
    (event) =>
      (!groupId || event.groupId === groupId) &&
      (!worktreeId || event.worktreeId === worktreeId) &&
      (worktree === "all" || event.worktreeId === worktree) &&
      new Date(event.at).getTime() >= since &&
      (kind === "all" || event.kind === kind) &&
      `${event.message} ${event.worktreeName ?? ""} ${event.repoPath}`
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  return (
    <>
      {!worktreeId && (
        <PageHeading
          description="Starts, stops, failures, and changes across your worktrees."
          title="Activity"
        />
      )}

      <div className="product-filterbar">
        <Search
          onChange={setSearch}
          placeholder="Search activity…"
          value={search}
        />
        <Select onValueChange={(value) => setKind(value ?? "all")} value={kind}>
          <SelectTrigger aria-label="Event type">
            <SelectValue>
              {
                (
                  {
                    all: "All events",
                    command: "Commands",
                    configuration: "Configuration",
                    discovery: "Discoveries",
                    runtime: "Runtime",
                  } as Record<string, string>
                )[kind]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            <SelectItem value="command">Commands</SelectItem>
            <SelectItem value="runtime">Runtime</SelectItem>
            <SelectItem value="discovery">Discoveries</SelectItem>
            <SelectItem value="configuration">Configuration</SelectItem>
          </SelectContent>
        </Select>
        <Select
          onValueChange={(value) => {
            setInitialNow(Date.now());
            setPeriod(value ?? "all");
          }}
          value={period}
        >
          <SelectTrigger aria-label="Time range">
            <SelectValue>
              {
                (
                  {
                    all: "All time",
                    day: "Last 24 hours",
                    week: "Last 7 days",
                  } as Record<string, string>
                )[period]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All time</SelectItem>
            <SelectItem value="day">Last 24 hours</SelectItem>
            <SelectItem value="week">Last 7 days</SelectItem>
          </SelectContent>
        </Select>
        {worktreeId ? null : (
          <Select
            onValueChange={(value) => setWorktree(value ?? "all")}
            value={worktree}
          >
            <SelectTrigger aria-label="Worktree">
              <SelectValue>
                {worktree === "all"
                  ? "All worktrees"
                  : (worktrees.find(([id]) => id === worktree)?.[1] ??
                    "Worktree")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All worktrees</SelectItem>
              {worktrees.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <QueryContent
        label="Activity"
        query={activity}
        resetKey={repoPath ?? "all"}
      >
        <div className="product-event-list">
          {events.slice(0, limit).map((event) => (
            <ActivityRow
              key={event.id}
              event={event}
              scoped={Boolean(repoPath)}
            />
          ))}
        </div>
        {events.length === 0 ? (
          <Blank
            description={
              activity.data?.length
                ? "Try another search or change the filters."
                : "Starts, stops and configuration changes will appear here."
            }
            title={
              activity.data?.length ? "No matching activity" : "No activity yet"
            }
          />
        ) : null}
        {events.length > limit ? (
          <Button onClick={() => setLimit(limit + 50)} variant="ghost">
            Load earlier activity
          </Button>
        ) : null}
      </QueryContent>
    </>
  );
};
