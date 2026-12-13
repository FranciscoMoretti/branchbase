# BranchBase contributor instructions

- Use Bun for dependencies, scripts, tests, and local development.
- For BranchBase development use `bun run dev` or `bun run daemon:start` and manage that checkout with `bun scripts/daemon.ts`. The installed `bbase` and `branchbase` commands control production even inside this repository.
- Keep repository-specific behavior in `.branchbase.json`; do not add project-name or folder-name conventions to the product.
- Keep Git, configuration, port inspection, process ownership, and command rules behind `WorkspaceController` or its internal modules.
- Treat repository commands as untrusted until their command fingerprint is explicitly approved.
- Run `bun lint`, `bun test:types`, `bun test`, and `bun build` before handing off changes.
- BranchBase is macOS-first. Platform-dependent behavior belongs behind the host or process-inspection seams.

## Agent skills

### Issue tracker

Issues and planning artifacts are tracked in GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The repository uses the default five-role triage vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

BranchBase uses a single-context domain model. See `docs/agents/domain.md`.
