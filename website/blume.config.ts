import { defineConfig } from "blume";

export default defineConfig({
  agents: { llmsTxt: true },
  content: { root: "content" },
  description:
    "Run apps across Git worktrees, share local infrastructure, and connect to remote development machines with BranchBase.",
  footer: {
    links: [
      { href: "/reference/cli", label: "CLI reference" },
      { href: "/reference/troubleshooting", label: "Troubleshooting" },
    ],
  },
  github: { dir: "website", owner: "FranciscoMoretti", repo: "BranchBase" },
  logo: { image: "/favicon.svg", text: "BranchBase" },
  navigation: { sidebar: { display: "flat" } },
  theme: {
    accent: { dark: "#ac9aff", light: "#6546da" },
    fonts: { body: "geist", display: "geist", mono: "geist-mono" },
  },
  title: "BranchBase Docs",
});
