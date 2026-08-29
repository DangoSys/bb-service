# dsh-chip-designer

[中文](README.zh.md) | English

A DeepSeek Harness plugin: lead one new Buckyball chip from a workload-fit argument to an opened PR. It contributes a staged chip-lead playbook plus **three strictly read-only tools** — a chip index, a core/ball index, and a chip audit. This is the slim variant of the plugin: **it carries no execution tools**. The agent never runs builds or simulations, never polls tasks, and never reads back simulation logs; its delivery endpoint is `gh pr create`, and verification happens in a separate dsh session (the CI-triggered verify-runner plugin) whose results flow back as PR comments. The context isolation is the architectural point: the coding agent's context stays free of build/simulation noise.

## Install

The plugin is collected automatically by the repo-root `scripts/install-all.sh`: every subdirectory whose `package.json` carries the `"dsh": { "bundle": ... }` field gets `pnpm install && pnpm build`, is registered into the dsh profile via `pnpm dsh plugin --profile <profile> add`, and then has its `scripts/build.sh` hook executed. That hook writes `repoPath` into the profile's `cordis.patch.yml` when `DSH_HOME` is `<buckyball>/.dsh` (the parent of `.dsh` is taken as the Buckyball checkout). Manual install: `cd chip-designer && pnpm install && pnpm build`.

## Configuration

| Key | Required | Default | Meaning |
|---|---|---|---|
| `repoPath` | yes | — | Absolute path of the local Buckyball checkout. All read-only tools are path-confined inside it. |

## Tools

All three tools are strictly read-only (`node:fs/promises` only, every path resolved and confined inside `repoPath`; traversal rejected).

- `buckyball_chip_index` — no parameters. Returns `{ repo, chipCount, chips[] }`; each chip carries `name` / `nameMatchesDir`, `compilerCore` (core dir, manifest `compiler` key, compiler dir existence), `bemu` / `bemuCore` / `bemuTile` runtime paths with existence flags, and the parsed topology (`nTiles`, per-tile resolved `[[cores]]` / `[coreTemplate]` includes). Use it for the stage-0 fit argument and stage-1 topology reference.
- `buckyball_core_ball_index` — no parameters. Returns `{ repo, coreCount, cores[], crossBalldomainFunct7Reuse[] }`; each core carries `kind`, `compilerKey`, and per-balldomain-variant ball registries (`ballId` / `ballName` / `ballClass` / `inBW` / `outBW` + ISA rows with `funct7` / `mnemonic`), plus precomputed `funct7Duplicates` per balldomain (an ISA collision inside one balldomain is a veto for new-ball allocation). Use it for core selection and funct7 conflict pre-checks.
- `buckyball_chip_audit` — `{ chip, strict? }` (`chip` required, single path segment; `strict` defaults to `true`). Read-only acceptance check over `examples/chips/<chip>/`; returns `{ chip, dir?, strict, result: "ACCEPT" | "REQUIRES FIX", checks: [{ id, pass, level?: "warn", detail }] }` (the overall result stays computed from `pass` only — a WARN check passes and does not block ACCEPT). Check ids: `chip-toml` (name equals directory name), `compiler-core`, `bemu-manifest`, `topology-configs` (nTiles == materialized tile count, include chain), `custom-configs-scala`, `sim-target-configs` (Verilator/P2E config classes globally unique across all chips, plus a canonical `Buckyball<Chip>VerilatorConfig` / `P2E<Chip>Config` class), `workloads-cmake` (`chip-workloads-build` target, defined directly or via delegation to another chip's workloads tree), `regression-batch` (the six workloads TOMLs, non-empty tests, stem grammar — unconditional: a new chip ships them per the skeleton list), `emu-multicore` (chip-level emu crate when `bemuTile` is declared). The gate is spec-literal and aimed at NEW chips: the skeleton reference chips `toy`/`pebble` ACCEPT, while reference chips predating the gate report REQUIRES FIX with precise reasons (poly/goban/multi-rocket ship no regression tree; goban/multi-rocket use variant config naming). A missing chip directory yields `REQUIRES FIX`, not an error. `strict=false` applies exactly one downgrade (exploration doc §13 ruling 1): a core whose manifest has no `compiler` key passes `compiler-core` with `level: "warn"` — rocket-kind cores ship no compiler package, so `bbdev compiler --build` cannot target them; everything else fails in both modes.

## Delivery model (no execution tools)

The injected playbook (`buckyball:chip-designer` system-prompt section, `order: 61`) drives six gated stages. The playbook is deliberately a single system-prompt section (~8k chars); per-archetype splitting was considered and rejected — an agent without context cannot pre-select an archetype:

0. Fit argument — why every existing chip fails the workload; single-core sufficiency evidence chain (PMCTRACE / perfetto / PPA); declare failure with evidence instead of overreaching.
1. Topology and naming — prefer one tile; pick cores via `buckyball_core_ball_index`; balldomain-internal funct7 conflicts are a veto; replicas follow relative stage latency.
2. Graph cut (multi-stage/multi-core only) — buddy-mlir `import_model.py` + per-model `partition_strategy.py` + `verify_layer_partition.py` produce `partition_manifest.json`; one locked `contract.toml` per slice; shape mismatch = error.
3. Skeleton — the nine-file single-core tree under `examples/chips/<chip>/` (plus the multi-core additions); gate is a green `buckyball_chip_audit` self-check.
4. Dispatch — one brief per core type (mission, locked contracts pointing at `contract.toml`, DoD, non-goals).
5. Integration, delivery and the verification loop — `buckyball_chip_audit` must return `ACCEPT` first; the plugin itself executes nothing. Delivery = summary + `gh pr create` with a mandatory **evidence list** in the PR description (which balls/workloads/registrations changed, which tests are expected to run — a subset of the CI-aligned command sequence, ordered slice unit tests → pairwise sharedMem → E2E). Builds and simulations then run in the CI-triggered verify-runner session.

### Reading the verification report

Verification results flow back as **PR comments**:

- **PASS** = `gh pr review` approval plus evidence; the task wraps up.
- **FAIL** = a structured failure report (failed command, log tail, suspected attribution, nextest JUnit parsing); the next round locates and fixes the issue from the report, pushes to update the PR, and waits for the next verification — loop until PASS. Attribution entry point: bemu passes / RTL fails → an RTL problem; bemu fails → fix the semantics first.

## Security and side effects

- The three tools touch the Buckyball repository strictly read-only: `node:fs/promises` only, all paths resolved and confined inside `repoPath` (traversal rejected); no process is spawned, nothing is written.
- No new runtime dependencies; the TOML needed by the read-only tools is parsed by a minimal in-repo parser (`src/tools/toml-mini.ts`).
- Execution commands (`bbdev` submit/status/cancel and friends) belong to the separate **verify-runner** plugin and are deliberately out of scope here, as are the ball-designer/core-designer plugins.
