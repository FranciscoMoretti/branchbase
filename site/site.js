const copy = document.querySelector("#copy");
const notice = document.querySelector("#notice");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(copy.querySelector("code").textContent);
    notice.textContent = "Install command copied.";
  } catch {
    notice.textContent = "Select the command to copy it.";
  }
});
const rows = document.querySelectorAll(".rows button");
const samples = [
  ["main", "This Mac", 3000],
  ["feat/invitations", "Cloud PC", 3010],
  ["fix/sidebar", "This Mac", null],
];
for (const [index, button] of rows.entries()) {
  button.addEventListener("click", () => {
    for (const row of rows) {
      row.setAttribute("aria-pressed", String(row === button));
    }
    const [branch, host, port] = samples[index];
    document.querySelector("#host").textContent = host;
    const log = document.querySelector("#log");
    log.textContent = `$ git branch --show-current\n${branch}\n`;
    log.append(port ? "$ bun run dev\n" : "$ git status --short\n");
    const line = document.createElement("span");
    line.textContent = port ? `✓ Ready on port ${port}` : "Working tree clean";
    log.append(line);
  });
}
