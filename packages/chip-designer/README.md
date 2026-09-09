# dsh-chip-designer

[中文](README.zh.md) | English

A DeepSeek Harness plugin that leads a new Buckyball chip from workload-fit argument to an opened PR: it injects a staged chip-lead playbook (discipline only) and three strictly read-only tools — a chip index, a core/ball index and a chip audit. This is the slim variant: no execution tools. The agent never builds, simulates or polls tasks; its delivery endpoint is `gh pr create`, and verification runs in the CI-triggered verify-runner session, whose results flow back as PR comments. Domain knowledge (capacity formulas, skeleton schema, stem derivation, evidence manifest) lives in the `chip-design-guide` skill; live repository facts come from the `bb-knowledge` skill.

## Install

Installed by the repo-root `tools/scripts/install-all.sh`, which explicitly enumerates the four plugins (workload-integration / chip-designer / ball-designer / verify-runner): each gets `pnpm install && pnpm build` and is registered into the dsh profile. `repoPath` is declared in the profile's `cordis.patch.yml` under this plugin's tool id. Manual install: `cd packages/chip-designer && pnpm install && pnpm build`.

## Configuration

| Key        | Required | Default | Meaning                                                                                         |
| ---------- | -------- | ------- | ----------------------------------------------------------------------------------------------- |
| `repoPath` | yes      | —       | Absolute path of the local Buckyball checkout. All read-only tools are path-confined inside it. |

## Security and side effects

- The three tools are strictly read-only: `node:fs/promises` only, every path resolved and confined inside `repoPath`, traversal rejected; no process is spawned, nothing is written.
- The agent's write set is bounded: the chip tree `examples/chips/<chip>/**`, balldomain registry rows for newly registered balls, and the bind round's bbdev/e2e gitlinks with their companion files. `arch/src/main/scala/framework/` is off-limits.
- No new runtime dependencies (TOML is parsed by a minimal in-repo parser); execution commands (`bbdev` submit/status and friends) belong to the separate verify-runner plugin, and ball implementation work belongs to the ball-designer plugin.
