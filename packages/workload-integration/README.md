# dsh-workload-integration

[中文](README.zh.md) | English

Purpose: Given a HuggingFace model link, build an initial model-adaptation workload under the local Buckyball's ModelTest e2e `models/models/<X>` — a playbook plus three read-only grounding tools; the agent does the work. Builds and simulations run in the separate CI-triggered verify-runner session; this plugin does not execute any commands.

Package: `@dangosys/dsh-workload-integration`

Dependencies: tools, envBuilder

config.yaml: `fetchTimeoutMs` (default `30000`; timeout in milliseconds for `buckyball_model_info` fetching the Hub API), optional `hfToken` (HuggingFace read token for gated/private models), optional `hfEndpoint` (HuggingFace API base URL, default `https://huggingface.co`). Repository tools use the calling session's bound env-builder environment. Token and endpoint are read only from config.

### Tools

1. buckyball_model_info: `{ model }`. Fetch a HuggingFace model repo's metadata and file list through the Hub API; accepts a full URL or a bare model id.

2. buckyball_existing_models_index: List the existing local ModelTest e2e model dirs and their literal features (importer / images / checked-in `.mlir` / `specs/`), for picking a comparable reference model. No parameters.

3. buckyball_workload_audit: `{ model, expectedSource, reproduceCommand }`. Read-only final checks on an initial-adaptation workload — the four required files in the model dir, expected values sourced inside that dir, and a `HANDOFF.md` carrying the five required sections plus the reproduce command; delivery requires `ACCEPT`.

`buckyball_model_info` is the plugin's only network egress: HTTPS to `hfEndpoint` (default `https://huggingface.co`) through the proxy env vars (`HTTPS_PROXY` / `ALL_PROXY`), with `hfToken` sent only as an `Authorization` header to that endpoint. Each call releases its connection dispatcher after completion or failure. This stage writes only `e2e/models/models/<X>/` plus the two CMake registration points; chip-side binding (`MODEL_LAYOUT`, `archs/buckyball/<chip>/<Layout>/`, `build.py::_MODELS`) and execution commands (`bbdev` build / sim / batch) belong to the other plugins of this family.
