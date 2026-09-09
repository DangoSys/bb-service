# dsh-ball-designer

[中文](README.zh.md) | English

A DeepSeek Harness plugin for implementing one new Buckyball ball (operator) from a locked contract to an opened PR: it injects a staged ball-implementer playbook as a system-prompt section (`buckyball:ball-designer`, `order: 62`) and registers three strictly read-only tools — a ball index, an ISA funct7 occupancy map, and a ball audit. This is the slim variant: no execution tools. The delivery endpoint is `gh pr create`; builds and simulations run in the separate CI-triggered verify-runner session and come back as PR comments.

The playbook holds process discipline only. Design methodology is a loadable skill (`ball-design-guide`); Buckyball repository facts are fetched live through the `bb-knowledge` skill. Neither is re-narrated in this README.

## Install

The plugin is installed by the repo-root `tools/scripts/install-all.sh`, which explicitly enumerates the four plugins (workload-integration / chip-designer / ball-designer / verify-runner): each gets `pnpm install && pnpm build` and is registered into the dsh profile. `repoPath` is declared in the profile's `cordis.patch.yml` under this plugin's tool id. Manual install: `cd packages/ball-designer && pnpm install && pnpm build`.

## Configuration

| Key        | Required | Default | Meaning                                                                                     |
| ---------- | -------- | ------- | ------------------------------------------------------------------------------------------- |
| `repoPath` | yes      | —       | Absolute path of the local Buckyball checkout. All three tools are path-confined inside it. |

## Tools

All three are strictly read-only (`node:fs/promises`; every path resolved and confined inside `repoPath`, traversal rejected, no process spawned, nothing written):

- `buckyball_ball_index` — no parameters. Lists every ball, its artifact layout, and its registrations.
- `buckyball_isa_occupancy` — no parameters. The funct7 occupancy map (claimed values, conflicts, unclaimed free ranges, unresolved `BB_FUNC7` mnemonics).
- `buckyball_ball_audit` — `{ ball, core, chip? }`. The nine structural static checks, `ACCEPT`/`REQUIRES FIX`.

What each check decides, and the design methodology behind the stages, is in the `ball-design-guide` skill; repository facts (encodings, registries, regression tables, the frozen intrinsic enum) come from `bb-knowledge`.

## Security and side effects

- The three tools touch the repository strictly read-only; all paths are resolved and confined inside `repoPath`.
- No new runtime dependencies. TOML is parsed by the in-repo minimal parser (`src/tools/toml-mini.ts`); the fs helpers and the parser are same-source copies shared across the plugin family.
- Execution commands (`bbdev` build/sim/batch etc.) belong to the verify-runner plugin and are out of scope here.
- Chip skeleton work (`chip.toml`, chip `configs/`, chip scala) belongs to the chip-designer plugin; the ball designer touches only the core integration points its stage 4 lists.
