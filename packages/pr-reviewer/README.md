# dsh-pr-reviewer

[中文](README.zh.md) | English

A DeepSeek Harness plugin: the pre-submission code-content reviewer for Buckyball PRs. Mount it in a dsh session, give it a stage (`workload` / `chip` / `ball` / `verify`) and the git diff, and it runs the matching `review-<stage>` skill — read-only checks for syntax errors, schema key names, dangling file/symbol references, write-set boundary violations, missing contract fields, and obvious logic contradictions. It never edits code, never runs builds or simulations, and produces no VERDICT for the CI verification session.

## Install

Once merged into the dsh-plugin repo's `packages/`, the plugin is collected automatically by the repo-root `tools/scripts/install-all.sh`: `pnpm install && pnpm build`, then registration into the dsh profile via `pnpm dsh plugin --profile web add`. `repoPath` is declared in the profile's `cordis.patch.yml` under this plugin's tool id (the parent of `.dsh` is taken as the Buckyball checkout). Manual install: `cd packages/pr-reviewer && pnpm install && pnpm build`.

> The `@deepseek-ai/dsh-*` dev pins follow the `next` dist-tag, whose current release is a
> prerelease (`0.1.2-rc.1`); install without `--frozen-lockfile` resolves the latest of that
> pin, which is fine for this package as long as the four siblings stay on one resolved set.

## Configuration

| Key        | Required | Default | Meaning                                                                                                   |
| ---------- | -------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `repoPath` | yes      | —       | Absolute path of the local Buckyball checkout. Facts outside the diff are verified against it, read-only. |

## Usage

In a dsh session with this plugin mounted (its own session, or one carrying the stage plugin being reviewed), the agent receives the diff and the stage. The playbook has the agent run the matching `review-<stage>` skill, item by item, then report one verdict line plus a findings list (`file:line` + reason). Points the checks cannot settle are marked 「需人工裁决」 (needs human adjudication) instead of guessed at.

The four checklists ship as skills — `review-workload`, `review-chip`, `review-ball`, `review-verify` — plain files (`<name>/SKILL.md`), discovered by the dsh skill provider; this plugin contains no skills-registration code.

## Security and side effects

- Prompt-only plugin: no tools, no network access, no file writes.
- All out-of-diff verification is read-only against `repoPath` (`git show` / `git ls-tree` / `grep` / `sed` / `find`).
