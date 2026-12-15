import { expect, test } from "bun:test";

import { createBranchBase } from "./index";

const options = {
  cols: 80,
  id: "local",
  rows: 24,
  target: { repoPath: "/repo" },
} as const;
const fixture = (fail = false) => {
  const frames: { action: string; channel: string; data?: string }[] = [];
  let sessions = 0;
  const api = createBranchBase({
    cacheSession: false,
    transport: (path, init) => {
      if (path === "/api/session") {
        sessions += 1;
        return Promise.resolve(Response.json({ token: "pinned" }));
      }
      expect(path).toBe("/api/remote");
      expect(new Headers(init.headers).get("x-branchbase-token")).toBe(
        "pinned"
      );
      const frame = JSON.parse(String(init.body));
      frames.push(frame);
      if (frame.action === "attach") {
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                init.signal?.addEventListener(
                  "abort",
                  () => controller.close(),
                  {
                    once: true,
                  }
                );
              },
            }),
            {
              headers: {
                "content-type": "application/octet-stream",
                "x-branchbase-terminal": "abcdef123456",
              },
            }
          )
        );
      }
      if (fail && frame.action === "input") {
        return Promise.resolve(
          Response.json({ error: "Channel lost" }, { status: 403 })
        );
      }
      return Promise.resolve(Response.json({ machines: [] }));
    },
  });
  return { api, count: () => sessions, frames };
};
test("an attachment pins its session and orders Unicode input, resize and detach", async () => {
  const { api, frames, count } = fixture();
  const session = await api.terminal(options);
  const first = session.write("🙂".repeat(4097));
  session.resize(101, 32);
  await Promise.all([first, session.write("\r")]);
  await Promise.all([session.close(), session.close()]);
  expect(count()).toBe(1);
  expect(new Set(frames.map((frame) => frame.channel)).size).toBe(1);
  expect(frames.map((frame) => frame.action)).toEqual([
    "attach",
    "input",
    "input",
    "resize",
    "input",
    "detach",
  ]);
  expect(frames[1].data).toBe("🙂".repeat(4096));
  expect(frames[2].data).toBe("🙂");
});
test("a rejected terminal write stops queued input and surfaces once on read", async () => {
  const { api, frames, count } = fixture(true);
  const session = await api.terminal(options);
  await session.write("a".repeat(5000));
  await expect(session.read()).rejects.toThrow("Channel lost");
  await session.close();
  expect(count()).toBe(1);
  expect(frames.map((frame) => frame.action)).toEqual([
    "attach",
    "input",
    "detach",
  ]);
});
test("the SDK rejects malformed query and remote results", async () => {
  const api = createBranchBase({
    transport: (path) =>
      Promise.resolve(
        Response.json(
          path === "/api/session" ? { token: "test" } : { machines: [{}] }
        )
      ),
  });
  await expect(api.query("projects", {})).rejects.toThrow();
  await expect(api.remote({ action: "list" })).rejects.toThrow();
});
