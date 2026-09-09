# dsh-verify-runner

[中文](README.zh.md) | English

A DeepSeek Harness plugin for CI-triggered Buckyball PR verification. A headless dsh session
(`dsh --profile headless`) loads this plugin, runs whitelisted bbdev commands through the
`buckyball_bbdev_submit` / `buckyball_bbdev_status` / `buckyball_bbdev_cancel` trio, interprets the
results, and posts a structured PASS/FAIL report back to the PR via `gh`.

The trio is a thin wrapper over the official bbdev CLI in its default script mode: the process exit
code is the task's terminal state (0 = success, non-zero = failed). Tasks run detached with output
redirected to a per-task log file; `status` polls the state machine and returns the log tail. The
command whitelist is a subset of bbdev's own `WORKFLOW_COMMANDS`; its single source of truth is the
`BBDEV_COMMANDS` constant in `src/tools/bbdev-common.ts` (the derived `BBDEV_ALLOWED` string is that
summary, used in rejection messages). The verification playbook (verdict consumption, tool discipline, report contract) lives in
`src/prompt.ts`; the command-sequence and probe-mechanism background is loaded on demand through the
`ci-verification-guide` skill.

By design the coding-side plugins (chip-designer etc.) carry no execution tools: verification runs in
this separate CI session, so a coding agent's context never holds simulation polling or log reads.

## Install

```sh
cd packages/verify-runner && pnpm install && pnpm build   # produces lib/
```

`repoPath` is declared in the profile's `cordis.patch.yml` under the `tool-verify-runner` id.

## Config

- `repoPath` (required): absolute path of the buckyball checkout (in CI: the persistent root).
- `taskDir` (optional): directory for the per-task `<taskId>.log` / `<taskId>.json` registry;
  defaults to `<tmpdir>/dsh-verify-runner`.
- `bbdevRunner` (optional): bbdev executable override (intended for test stubs). Otherwise the
  resolution order is: `bbdev` on `PATH`; if absent, the call is wrapped as `nix develop -c bbdev ...`
  (cwd = `repoPath`); it throws only when neither `bbdev` nor `nix` is reachable.

## Security surface

- The buckyball checkout (`repoPath`) is read-only throughout: the plugin never writes into it, and
  CI gates the session with a tracked-diff comparison.
- Only the commands in `BBDEV_COMMANDS` are accepted; everything else is rejected before spawning.
  `firesim` / `bebop-p2e` / `ip` / `uvm` / `yosys` / `dc` and the legacy `verilator`/`vcs` front
  doors are deliberately closed.
- The only write path is `gh` PR comments/reviews for the verdict.

## CI material

`ci/bb-verify.yml`, `ci/runner-setup.md` and `ci/bootstrap-persistent-root.sh` are fork/self-hosted
deployment material (not upstream deliverables); `ci/settings.ci.yaml` is the CI-side LLM provider
template. See `ci/runner-setup.md` before wiring this plugin to a runner.
