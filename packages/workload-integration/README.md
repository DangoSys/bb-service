# dsh-workload-integration

[中文](README.zh.md) | English

DeepSeek Harness plugin: given a HuggingFace model link, build the initial model-adaptation workload under Buckyball's ModelTest e2e `models/models/<X>` — a playbook plus three read-only grounding tools; the agent does the work. Builds and simulations run in the separate CI-triggered verify-runner session, never here.

## Install

Collected automatically by the repo-root `tools/scripts/install-all.sh` (bundle install + `dsh plugin add`). `repoPath` is declared in the profile's `cordis.patch.yml` under this plugin's tool id. Manual install: `cd packages/workload-integration && pnpm install && pnpm build`.

> `@deepseek-ai/*` dev dependencies are `link:`ed to the in-repo `thirdparty/deepseek-harness` submodule — build it first (`git submodule update --init thirdparty/deepseek-harness && cd thirdparty/deepseek-harness && pnpm install && pnpm build`).

## Configuration

| Key              | Required | Default | Meaning                                                                                          |
| ---------------- | -------- | ------- | ------------------------------------------------------------------------------------------------ |
| `repoPath`       | yes      | —       | Absolute path of the local Buckyball checkout. The repository tools are path-confined inside it. |
| `fetchTimeoutMs` | no       | `30000` | HuggingFace Hub API timeout for `buckyball_model_info`.                                          |

## Security and side effects

- The repository tools are strictly read-only: `node:fs/promises` only, every path resolved and confined inside `repoPath` (traversal rejected); nothing is written, no process is spawned.
- `buckyball_model_info` is the plugin's only network egress: HTTPS to `HF_ENDPOINT` (default `https://huggingface.co`) through the standard proxy env vars (`HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY`). `HF_TOKEN` is sent only as an `Authorization` header to that endpoint.
- The workload stage writes only `e2e/models/models/<X>/` plus the two CMake registration points. Chip-side binding (`MODEL_LAYOUT`, `archs/buckyball/<chip>/<Layout>/`, `build.py::_MODELS`) and execution commands (`bbdev` build / sim / batch) belong to the other plugins of this family.
