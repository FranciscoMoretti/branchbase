import { afterEach, expect, spyOn, test } from "bun:test";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Window } from "happy-dom";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";

import { RecoveryBoundary } from "../components/recovery-boundary";
import { Button } from "../components/ui/button";
import { useRepositoryOpen } from "../use-repository-open";
import { useRepositoryPicker } from "../use-repository-picker";
import { ActivityPage } from "./activity-page";
import { ActionFeedback, FormFeedback, QueryContent } from "./async-state";
import type { QueryState } from "./async-state";
import { InventoryTable } from "./inventory-table";
import { ProjectsPage } from "./projects-page";

const base: QueryState = {
  data: undefined,
  error: null,
  isFetching: true,
  isPending: true,
  refetch: () => {},
};
let activeRoot: Root | null = null;
let activeDom: Window | null = null;
const globalNames = [
  "document",
  "Element",
  "HTMLElement",
  "IS_REACT_ACT_ENVIRONMENT",
  "navigator",
  "Node",
  "window",
] as const;
const activePreviousGlobals = new Map<
  (typeof globalNames)[number],
  PropertyDescriptor | undefined
>();
const mountDom = () => {
  activePreviousGlobals.clear();
  for (const name of globalNames) {
    activePreviousGlobals.set(
      name,
      Object.getOwnPropertyDescriptor(globalThis, name)
    );
  }
  activeDom = new Window({ url: "http://localhost/" });
  Object.assign(globalThis, {
    Element: activeDom.Element,
    HTMLElement: activeDom.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    Node: activeDom.Node,
    document: activeDom.document,
    navigator: activeDom.navigator,
    window: activeDom,
  });
  const container = activeDom.document.createElement("div");
  activeDom.document.body.append(container);
  activeRoot = createRoot(container as unknown as HTMLElement);
  return container;
};
const OpenHarness = () => {
  const state = useRepositoryOpen(() => Promise.resolve());
  return (
    <>
      <Button onClick={() => state.open("/repo")} type="button">
        Open
      </Button>
      <output data-status>{state.pending ? "pending" : "idle"}</output>
      <p>{state.error?.message}</p>
    </>
  );
};
const PickerHarness = () => {
  const state = useRepositoryPicker();
  return (
    <>
      <Button onClick={() => state.handleBrowse()} type="button">
        Browse
      </Button>
      <output data-status>{state.pending ? "pending" : "idle"}</output>
      <p>{state.error}</p>
    </>
  );
};
afterEach(async () => {
  if (activeRoot) {
    await act(() => activeRoot?.unmount());
  }
  activeRoot = null;
  activeDom = null;
  for (const [name, descriptor] of activePreviousGlobals) {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
  activePreviousGlobals.clear();
});
const region = (overrides: Partial<QueryState>) =>
  renderToStaticMarkup(
    <QueryContent label="Projects" query={{ ...base, ...overrides }}>
      <p>Saved project</p>
    </QueryContent>
  );
test("initial load reserves the same content region as initial failure, without claiming an empty list", () => {
  const loading = region({});
  const failed = region({
    error: new TypeError("Failed to fetch"),
    isFetching: false,
    isPending: false,
  });
  for (const html of [loading, failed]) {
    expect(html).toContain("product-query-body");
    expect(html).not.toContain("Saved project");
  }
  expect(loading).toContain('aria-busy="true"');
  expect(failed).toContain("connect to BranchBase");
  expect(failed).toContain("Try again");
  expect(failed).toContain("Technical details");
});
test("background refresh failures preserve content without a refresh banner", () => {
  const html = region({
    data: [1],
    error: new Error("Failed to fetch"),
    isFetching: false,
    isPending: false,
  });
  expect(html).toContain("Saved project");
  expect(html).not.toContain("Showing the last successful update");
  expect(html).not.toContain("Retry");
  expect(html).not.toContain("product-unavailable");
  expect(region({ data: [1], isPending: false })).toContain("Saved project");
});
test("retry stays in the failure panel and disables duplicate retry clicks", () => {
  const html = region({
    error: new Error("Failed to fetch"),
    isFetching: true,
    isPending: false,
  });
  expect(html).toContain("Retrying…");
  expect(html).toContain("disabled");
  expect(html).not.toContain("product-skeleton-row");
});
test("retry recovery stays visible until data arrives and resets for a new query", async () => {
  const container = mountDom();
  const query = {
    ...base,
    error: new Error("Failed to fetch"),
    isFetching: false,
    isPending: false,
  };
  await act(() => {
    activeRoot?.render(
      <QueryContent label="Projects" query={query} resetKey="observation">
        <p>Saved project</p>
      </QueryContent>
    );
  });
  expect(container.textContent).toContain("Try again");
  await act(() => {
    activeRoot?.render(
      <QueryContent
        label="Projects"
        query={{ ...query, error: null, isFetching: true }}
        resetKey="observation"
      >
        <p>Saved project</p>
      </QueryContent>
    );
  });
  expect(container.textContent).toContain("Retrying…");
  await act(() => {
    activeRoot?.render(
      <QueryContent
        label="Projects"
        query={{ ...query, error: null, isFetching: true }}
        resetKey="workspace"
      >
        <p>Saved project</p>
      </QueryContent>
    );
  });
  expect(container.textContent).toContain("Loading projects");
  expect(container.textContent).not.toContain("Try again");
});
test("retry keeps an initial failure visible when no reset key is supplied", async () => {
  const container = mountDom();
  const query = {
    ...base,
    error: new Error("Failed to fetch"),
    isFetching: false,
    isPending: false,
  };
  await act(() => {
    activeRoot?.render(
      <QueryContent label="Projects" query={query}>
        <p>Saved project</p>
      </QueryContent>
    );
  });
  const retry = container.querySelector("button");
  expect(retry).not.toBeNull();
  await act(() => {
    retry?.click();
  });
  await act(() => {
    activeRoot?.render(
      <QueryContent
        label="Projects"
        query={{ ...query, error: null, isFetching: true }}
      >
        <p>Saved project</p>
      </QueryContent>
    );
  });
  expect(container.textContent).toContain("Retrying…");
});
test("DOM feedback exposes loading and mutation failure states", async () => {
  const container = mountDom();
  await act(() => {
    activeRoot?.render(
      <>
        <QueryContent label="Projects" query={base}>
          <p>Saved project</p>
        </QueryContent>
        <FormFeedback error={new Error("Save failed")} title="Could not save" />
      </>
    );
  });
  expect(container.querySelector("output")?.textContent).toContain(
    "Loading projects"
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Could not save"
  );
});
test("action feedback persists, dismisses, and only reappears for a new or reset error", async () => {
  mountDom();
  const show = spyOn(toast, "error").mockReturnValue("test-toast");
  const dismiss = spyOn(toast, "dismiss").mockReturnValue("test-toast");
  const error = new Error("Failed to fetch");
  const render = (current: Error | null, title = "Action failed") =>
    act(() =>
      activeRoot?.render(<ActionFeedback error={current} title={title} />)
    );
  try {
    await render(error);
    expect(show).toHaveBeenCalledTimes(1);
    const options = show.mock.calls[0]?.[1];
    expect(options?.duration).toBe(Number.POSITIVE_INFINITY);
    expect(options?.closeButton).toBe(true);
    const description = options?.description;
    const html = renderToStaticMarkup(
      <div>
        {typeof description === "function" ? description() : description}
      </div>
    );
    expect(html).toContain("The action may have completed");
    expect(html).toContain("Technical details");
    expect(html).not.toContain("Try again");
    options?.onDismiss?.({ id: "test-toast", title: "Action failed" });
    await render(error, "Updated title");
    expect(show).toHaveBeenCalledTimes(1);
    const nextError = new Error("Another failure");
    await render(nextError);
    expect(show).toHaveBeenCalledTimes(2);
    expect(show.mock.calls[1]?.[1]?.id).toBe(options?.id);
    await render(null);
    expect(dismiss).toHaveBeenCalledWith(options?.id);
    await render(error);
    expect(show).toHaveBeenCalledTimes(3);
    await act(() => activeRoot?.unmount());
    activeRoot = null;
    expect(dismiss).toHaveBeenLastCalledWith(options?.id);
  } finally {
    show.mockRestore();
    dismiss.mockRestore();
  }
});
test("strict mode reuses the same toast id when effects remount", async () => {
  mountDom();
  const show = spyOn(toast, "error").mockReturnValue("test-toast");
  const dismiss = spyOn(toast, "dismiss").mockReturnValue("test-toast");
  try {
    await act(() =>
      activeRoot?.render(
        <StrictMode>
          <ActionFeedback error={new Error("Save failed")} />
        </StrictMode>
      )
    );
    expect(show).toHaveBeenCalledTimes(2);
    expect(show.mock.calls[0]?.[1]?.id).toBe(show.mock.calls[1]?.[1]?.id);
    expect(dismiss).toHaveBeenCalledWith(show.mock.calls[0]?.[1]?.id);
    await act(() => activeRoot?.unmount());
    activeRoot = null;
  } finally {
    show.mockRestore();
    dismiss.mockRestore();
  }
});
const page = (
  kind: "projects" | "activity",
  status: "pending" | "error" | "success"
) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const key = kind === "projects" ? ["projects"] : ["activity", "all"];
  if (status === "success") {
    client.setQueryData(key, []);
  }
  if (status === "error") {
    client
      .getQueryCache()
      .build(client, { queryKey: key })
      .setState({
        error: new TypeError("Failed to fetch"),
        fetchStatus: "idle",
        status: "error",
      });
  }
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      {kind === "projects" ? <ProjectsPage /> : <ActivityPage />}
    </QueryClientProvider>
  );
  client.clear();
  return html;
};
test("Projects never turns loading or failed requests into zero projects or an empty state", () => {
  for (const status of ["pending", "error"] as const) {
    const html = page("projects", status);
    expect(html).not.toContain("0 repositories");
    expect(html).not.toContain("No repositories");
  }
  expect(page("projects", "success")).toContain("No repositories yet");
});
test("Activity separates unavailable history from successfully empty history", () => {
  for (const status of ["error", "pending"] as const) {
    const html = page("activity", status);
    expect(html).not.toContain("No matching activity");
    expect(html).not.toContain("No activity yet");
  }
  expect(page("activity", "success")).toContain("No activity yet");
});
test("repository open clears pending state after a rejected request", async () => {
  const container = mountDom();
  await act(() => activeRoot?.render(<OpenHarness />));
  const open = container.querySelector("button");
  expect(open).not.toBeNull();
  await act(() => open?.click());
  expect(container.querySelector("[data-status]")?.textContent).toBe("idle");
  expect(container.textContent).toContain(
    "Connection to BranchBase is unavailable"
  );
});
test("repository picker clears pending state after a rejected request", async () => {
  const container = mountDom();
  await act(() => activeRoot?.render(<PickerHarness />));
  const browse = container.querySelector("button");
  expect(browse).not.toBeNull();
  await act(() => browse?.click());
  expect(container.querySelector("[data-status]")?.textContent).toBe("idle");
  expect(container.textContent).toContain(
    "Connection to BranchBase is unavailable"
  );
});
test("recovery boundary remounts children after a render failure", async () => {
  const container = mountDom();
  let shouldThrow = true;
  const FlakyContent = () => {
    if (shouldThrow) {
      throw new Error("Transient render failure");
    }
    return <p>Recovered content</p>;
  };
  await act(() => {
    activeRoot?.render(
      <RecoveryBoundary
        description="Try again to restore the interface."
        title="The interface stopped"
      >
        <FlakyContent />
      </RecoveryBoundary>
    );
  });
  expect(container.textContent).toContain("Try again");
  shouldThrow = false;
  const retry = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Try again")
  );
  expect(retry).not.toBeNull();
  await act(() => retry?.click());
  expect(container.textContent).toContain("Recovered content");
});

test("worktree table preserves expansion across sorting and refreshed disk measurements", async () => {
  const container = mountDom();
  const client = new QueryClient();
  const render = (bytes: number) =>
    act(() => {
      const rows = [bytes, 1024 ** 3, null].map((size, index) => ({
        actions: null,
        details: <p>Details for {index}</p>,
        disk: {
          bytes: size,
          error: null,
          measuredAt: null,
          state: size === null ? ("pending" as const) : ("ready" as const),
        },
        id: String(index),
        name: String(index),
        path: `/code/${index}`,
        status: "Stopped",
        statusCell: "Stopped",
      }));
      activeRoot?.render(
        <QueryClientProvider client={client}>
          <InventoryTable
            empty={null}
            repoPath="/code"
            rows={rows}
            toolbar={null}
          />
        </QueryClientProvider>
      );
    });
  const order = () =>
    [...container.querySelectorAll("tbody")].map(
      (row) => row.dataset.worktreeId
    );
  await render(900 * 1024 ** 2);
  const header = container.querySelector('th[data-column="disk"]');
  expect(header?.textContent).toBe("Disk usage");
  expect(container.querySelector('th[data-column="cpu"]')).toBeNull();
  await act(() =>
    container.querySelector("tbody")?.querySelector("button")?.click()
  );
  await act(() => header?.querySelector("button")?.click());
  expect(order()).toEqual(["1", "0", "2"]);
  expect(header?.getAttribute("aria-sort")).toBe("descending");
  await render(2 * 1024 ** 3);
  expect(order()).toEqual(["0", "1", "2"]);
  expect(container.querySelector("tbody")?.textContent).toContain(
    "Details for 0"
  );
  await act(() => header?.querySelector("button")?.click());
  expect(order()).toEqual(["1", "0", "2"]);
  expect(header?.getAttribute("aria-sort")).toBe("ascending");
  client.clear();
});

test("repository sizes and footer total are opt-in and respect saved Display settings", async () => {
  const container = mountDom();
  const client = new QueryClient();
  const key = "branchbase:columns:Repositories:v1";
  const disk = {
    bytes: 1024,
    error: null,
    measuredAt: null,
    state: "ready" as const,
  };
  const render = (id: string) =>
    act(() => {
      activeRoot?.render(
        <QueryClientProvider client={client}>
          <InventoryTable
            key={id}
            toolbar={null}
            empty={null}
            rows={[
              {
                actions: null,
                disk,
                id: "/repo",
                name: "Repo",
                path: "/repo",
                status: "Ready",
                statusCell: "Ready",
              },
            ]}
          />
        </QueryClientProvider>
      );
    });
  await render("default");
  expect(container.querySelector('th[data-column="disk"]')).toBeNull();
  expect(container.textContent).not.toContain("on disk");
  expect(
    client.getQueryCache().findAll({ queryKey: ["project-disk"] })
  ).toHaveLength(0);
  window.localStorage.setItem(key, JSON.stringify({ disk: true }));
  client.setQueryData(["project-disk", "/repo", undefined], disk);
  await render("opt-in");
  expect(container.querySelector('th[data-column="disk"]')?.textContent).toBe(
    "Disk usage"
  );
  expect(container.textContent).toContain("on disk");
  window.localStorage.setItem(key, JSON.stringify({ disk: false }));
  await render("opt-out");
  expect(container.textContent).not.toContain("on disk");
  client.clear();
});

test("Last activity explains the source, sorts by timestamp and leaves unknown rows last", async () => {
  const container = mountDom();
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  window.localStorage.setItem(
    "branchbase:columns:Repositories:v1",
    JSON.stringify({ activity: true })
  );
  client.setQueryData(["activity", "all", "latest"], {
    items: [
      {
        at: "2026-09-02T10:00:00Z",
        message: "Git commit · 1234abcd",
        repoPath: "/b",
        source: "commit",
        worktreeName: "main",
      },
      {
        at: "2026-09-01T11:00:00Z",
        message: "File modified · app.ts",
        repoPath: "/a",
        source: "file",
        worktreeName: "feat/test",
      },
    ],
    pending: false,
  });
  const rows = ["/a", "/empty", "/b"].map((path) => ({
    actions: null,
    id: path,
    name: path,
    path,
    status: "Ready",
    statusCell: "Ready",
  }));
  await act(() => {
    activeRoot?.render(
      <QueryClientProvider client={client}>
        <InventoryTable toolbar={null} empty={null} rows={rows} />
      </QueryClientProvider>
    );
  });
  const cells = () =>
    [...container.querySelectorAll('td[data-column="activity"]')].map(
      (el) =>
        el.querySelector("button")?.getAttribute("aria-label") ?? el.textContent
    );
  expect(cells()[0]).toContain("File modified · app.ts");
  expect(cells()[0]).toContain("feat/test");
  await act(() =>
    container
      .querySelector('th[data-column="activity"]')
      ?.querySelector("button")
      ?.click()
  );
  expect(cells()[0]).toContain("Git commit · 1234abcd");
  expect(cells()[2]).toBe("—");
  client.clear();
});
