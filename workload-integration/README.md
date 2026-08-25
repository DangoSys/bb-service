# @dangosys/dsh-workload-integration

Buckyball workload plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): constructs and validates a neural-network workload in Buckyball's ModelTest e2e tree from a HuggingFace model link. The plugin contributes a focused playbook plus three repository-grounding tools; the dsh agent performs the implementation.

[中文](README.zh.md) | English

## Scope and acceptance

This plugin covers the initial, chip-agnostic model-adaptation stage only. The workload write set is limited to `bb-tests/workloads/src/ModelTest/e2e/models/models/<Model>`, the three registration entries (the MODEL reset list in `e2e/models/CMakeLists.txt`, the `MODEL_<X>` branch in `e2e/models/models/CMakeLists.txt`, and the `MODEL_CMAKE` dict in `bbdev/api/steps/workload/01_build_event.step.py`), and `HANDOFF.md`. Existing framework and reference workloads are treated as upstream dependencies. Chip layout binding (`archs/buckyball/<chip>/<Model>`), per-core compilers, rushB, and simulator execution are later stages and are out of scope.

Acceptance requires:

- a file layout and CMake target derived from the current-stage subset of the closest existing e2e workload of the same model class;
- a green configure/build of the `<x>-model-build` target using the generic Buddy compiler build exported by `sourceme.sh`;
- an independent official/reference implementation with a fixed real-weight case;
- a native x86 CPU or local NV GPU full-output result matching that reference, produced through the manual x86 lowering pipeline from byte-identical generated MLIR and parameter artifacts;
- an `ACCEPT` result from `buckyball_workload_audit` (artifact identity, canonical reference artifact, registration entries, HANDOFF.md sections);
- a compact `HANDOFF.md` containing commands, numeric results, tolerances, artifact hashes, build binding, file inventory, and known limitations.

The reference and generated workload must not share the implementation being tested. A local `model.py`, when needed by an importer, is an adapter and needs an explicit parity check against the canonical implementation; it is never a golden source.

## Components

```text
src/index.ts             plugin entry and configuration
src/prompt.ts            e2e workload construction and validation contract
src/tools/model-info.ts  HuggingFace metadata/config lookup
src/tools/catalog.ts     workload survey and registration points
src/tools/workload-audit.ts final artifact, reference, registration, and HANDOFF checks
cordis.patch.yml         bundle composition overlay (installed by `dsh plugin add`)
```

## Install

```sh
git clone https://github.com/DangoSys/dsh-plugin.git
cd dsh-plugin/
./scripts/install-all.sh        # installs every bundle into the `web` profile
```

The plugin needs the absolute path of a local Buckyball checkout. Edit the inserted `tool-workload-integration` row in the profile composition and add `config.repoPath`; the plugin refuses to start without it.

```yaml
config:
  repoPath: /absolute/path/to/buckyball
```

Restart any running `dsh web` process after installing or after changing the plugin source: the plugin module is loaded into the process and file changes do not take effect until a restart.

## Use

Select a preset/profile that mounts the plugin, then send only the model link, for example:

```text
https://huggingface.co/openai-community/gpt2
```

The injected playbook owns environment initialization for every dsh shell call: it sources `sourceme.sh` (which exports the generic Buddy compiler build this stage uses) and disables Xet. Downloads go to `huggingface.co`, or to the single endpoint named by `HF_ENDPOINT` in the dsh service environment; an unreachable endpoint fails loudly instead of being worked around. `HF_TOKEN` is optional for public models and must be present in the dsh service environment for gated/private models.

## Configuration

| Field | Meaning | Default |
|---|---|---|
| `repoPath` | Absolute local Buckyball checkout | (required) |
| `fetchTimeoutMs` | Metadata/config request timeout in milliseconds | `30000` |

The e2e configure hard-requires `-DBUCKYBALL_WORKLOAD_CHIP` and `-DBUCKYBALL_WORKLOAD_CORE`; pass `toy`/`toy` as the placeholder consistent with the generic compiler build. Per-core isolated compiler builds under `compiler/thirdparty/buddy-mlir/build-<core>` belong to the later chip-binding stage.
