# dsh-verify-runner

[中文](README.zh.md) | English

Purpose: CI-triggered Buckyball PR verification. Verification knowledge and the verification flow are loaded on demand through the `bb-knowledge` and `ci-verification-guide` skills. Runs whitelisted bbdev commands through the bbdev tools, interprets the results, and posts a structured PASS/FAIL report back to the PR via `gh`.

Package: `@dangosys/dsh-verify-runner`

Dependencies: tools, systemPrompt

config.yaml: optional `taskDir` (per-task `<taskId>.log` / `<taskId>.json` registry directory, default `<tmpdir>/dsh-verify-runner`), optional `bbdevRunner` (bbdev executable override, intended for test stubs; otherwise executes `bbdev` on `PATH`). The calling session cwd is the buckyball checkout. A missing executable fails the call; the host must already provide the required environment.

### Tools

1. buckyball_bbdev_submit: `{ command, operation, args? }`. Submit a whitelisted bbdev workflow task detached and return immediately with the taskId and logPath; only one running task is allowed per chip at a time.

2. buckyball_bbdev_status: `{ taskId, tailLines? }`. Poll state (running / success / failed / cancelled), exit code, and log tail — in bbdev script mode the process exit code is the task's terminal state. Missing records/logs and disappeared processes without a terminal record throw.

3. buckyball_bbdev_cancel: `{ taskId }`. SIGTERM the whole process group, escalating to SIGKILL after ~5s if it survives.

4. buckyball_bbdev_plan: `{ stage, phase?, layer?, chip, stems?, models?, probes?, probeBudget?, perf?, compilerTouched? }`. Generate the ordered bbdev command sequence; returns `{ steps, skippedLanes, skippedProbes }`.

5. buckyball_bbdev_junit_read: `{ chip }`. Read the chip's bebop nextest JUnit artifacts (all three layouts probed in practice) — files with mtime, suite stats, and failing test names; returns `files: []` when the round produced none.

6. buckyball_bbdev_probe_logdir: `{ chip, stem, simStartedAt }`. Locate the probe round's single log dir under the calling session checkout's `log/` by the glob `*-<chip>-*-bemu-<stem>`, filtered to mtime later than `simStartedAt`; both zero and multiple candidates throw.

7. buckyball_bbdev_probe_read: `{ logDir }`. Read the round's `bdb.ndjson` tallies (bytes, mtime, lines, itrace, mvin/mvout) plus the verbatim `analysis.txt`.

Only commands in `BBDEV_COMMANDS` are accepted — its single source of truth is that constant in `src/tools/bbdev-common.ts`, and the derived `BBDEV_ALLOWED` summary string is used in rejection messages; everything else is rejected before spawning. The calling session checkout is read-only throughout; PR comments/reviews go only through `gh`.

### Additional configuration required to run CI

First register a self-hosted runner: go to `<owner>/buckyball` → Settings → Actions → Runners → New self-hosted runner (Linux/x64) to get a temporary token (valid for about 1 hour), then run on the machine:

```sh
curl -s https://api.github.com/repos/actions/runner/releases/latest \
  | grep -oE 'https://[^"]+actions-runner-linux-x64-[^"]+\.tar\.gz' | head -1  # grab the current release URL
mkdir -p ~/actions-runner && cd ~/actions-runner
curl -o actions-runner.tar.gz -L <URL from previous step> && tar xzf actions-runner.tar.gz
./config.sh --url https://github.com/<owner>/buckyball --token <web token> --labels cpu-server
./run.sh   # foreground smoke test: Ctrl-C once the web Runners shows Idle
```

The label must be exactly `cpu-server` (matching `runs-on` in bb-verify.yml). For persistent startup, use user-level systemd (no sudo):

```sh
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/github-actions-runner.service <<'EOF'
[Unit]
Description=GitHub Actions runner (bb-verify / cpu-server)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=%h/actions-runner
ExecStart=%h/actions-runner/run.sh
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now github-actions-runner.service
loginctl enable-linger $USER
```

Then set up the remaining four items:

```sh
# 1. sync the API key used with config.yml
gh secret set DEEPSEEK_API_KEY --repo <owner>/buckyball
# 2. commit the workflow to the buckyball fork
cp packages/verify-runner/ci/bb-verify.yml <buckyball>/.github/workflows/
# 3. build the persistent CI workspace
./packages/verify-runner/ci/bootstrap-persistent-root.sh
# 4. disable the other workflows on this repo (check.yaml / regression.yml)
```
