# Harness

This repository is built on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) and developed as plugins. All plugins live under `packages/`.

## Plugins

| Plugin                                                   | Description                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [`env-builder`](packages/env-builder/)                   | Ephemeral environment directories and GitHub component install for Singularity                                    |
| [`env-sidebar`](packages/env-sidebar/)                   | Singularity Mode Environments sidebar replacing Workspaces                                                        |
| [`hook-Zulip`](packages/hook-Zulip/)                     | Zulip outgoing webhook receiver                                                                                   |
| [`hook-github`](packages/hook-github/)                   | Inbound GitHub webhook receiver                                                                                   |
| [`pr-bot-path`](packages/pr-bot-path/)                   | Routing service for delivering messages to a GitHub PR comment or a bot session                                   |
| [`collaboration`](packages/collaboration/)               | Open-source collaboration plugin (submodule)                                                                      |
| [`singularity`](packages/singularity/)                   | Singularity mode plugin (submodule)                                                                               |
| [`workload-integration`](packages/workload-integration/) | Given a HuggingFace model link, builds an initial model-adaptation workload under Buckyball's `models/models/<X>` |
| [`chip-designer`](packages/chip-designer/)               | Buckyball new-chip design playbook bundle (read-only grounding/audit tools, `gh pr create` delivery)              |
| [`ball-designer`](packages/ball-designer/)               | Buckyball new-ball design playbook bundle (read-only grounding/audit tools, `gh pr create` delivery)              |
| [`verify-runner`](packages/verify-runner/)               | Buckyball PR verification runner bundle (bbdev submit/status/cancel + verification playbook)                      |
| [`pr-reviewer`](packages/pr-reviewer/)                   | Buckyball PR pre-submission content-review bundle                                                                 |

### Required environment

Please install these before running the build script.

```
node >=22
pnpm >=11
python3 >=3.8
```

### Quick Build

Clone the repo, copy `.env.example` to `.env` and fill in the required keys, then run `install-all.sh`. That script installs dependencies, builds deepseek-harness and registers our designed dsh plugins on the `web` profile.

```sh
git clone https://github.com/DangoSys/harness.git
cd harness/
cp .env.example .env
# Please enter your variables into this file.

./tools/scripts/install-all.sh
```

`install-all.sh` never overwrites an existing `$DSH_HOME/.env`; merge any missing keys from `.env.example` manually. Set `DSH_HOME` before running the script to deploy into a side profile home (our standard deploy targets the Buckyball repo's `.dsh`).

### Quick Activate

After a successful build, start the web profile through the launcher as below.

```sh
cd harness/
./dsh web
```
