# dsh-workload-integration

[中文](README.zh.md) | English

A DeepSeek Harness plugin: given a HuggingFace model link, build an initial model-adaptation workload under Buckyball's ModelTest e2e `models/models/<X>` (a playbook plus three grounding tools; the agent does the work).

Deliverables are that model directory and its three registration entries, a local run that matches the reference on CPU (or GPU when a single inference exceeds 10s), `HANDOFF.md`, audit `ACCEPT`, and a PR on the Buckyball repo.
